import { Injectable, Logger } from '@nestjs/common';
import { containsPattern } from '../../common/database/like-pattern';
import { readDecisionTime } from '../../common/database/decision-time';
import { getPostgresErrorCode, PostgresErrorCode } from '../../common/database/postgres-error';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { toException } from '../../common/errors/error-definition';
import { offsetOf, pageInfo } from '../../common/pagination/pagination';
import { Prisma } from '../../generated/prisma/client';
import { CourtStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { lockCourt, occupyingBookings } from './court-occupancy';
import { CourtErrors } from './courts.errors';
import { type CourtDto, type CourtPageDto, type CourtRecord, toCourtDto } from './dto/court.dto';
import type { CreateCourtDto } from './dto/create-court.dto';
import type { ListCourtsQueryDto } from './dto/list-courts-query.dto';
import type { UpdateCourtDto } from './dto/update-court.dto';

/** `changed` is false when the court already was as asked, and nothing was written. */
interface Done {
  kind: 'done';
  court: CourtRecord;
  changed: boolean;
}

type Outcome = Done | { kind: 'rejected'; error: AppException };

const COURT_SELECT = {
  id: true,
  code: true,
  name: true,
  description: true,
  status: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} as const;

/**
 * Courts (catalogue and status). Every write runs in one transaction that first re-checks the
 * acting Admin (users row FOR SHARE), then locks the court row FOR UPDATE — the order of the
 * global lock list (user → court) — and reads the decision time only after both locks.
 */
@Injectable()
export class CourtsService {
  private readonly logger = new Logger(CourtsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
  ) {}

  /** Ordered like the schedule grid: sort order, then code, then id (codes are unique). */
  async list(query: ListCourtsQueryDto): Promise<CourtPageDto> {
    const conditions: Prisma.Sql[] = [];
    if (query.q !== undefined) {
      const pattern = containsPattern(query.q);
      conditions.push(Prisma.sql`(code ILIKE ${pattern} OR name ILIKE ${pattern})`);
    }
    if (query.status !== undefined) {
      conditions.push(Prisma.sql`status = ${query.status}::court_status`);
    }
    const where =
      conditions.length === 0
        ? Prisma.empty
        : Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`;
    const [rows, counted] = await Promise.all([
      this.prisma.$queryRaw<
        {
          id: string;
          code: string;
          name: string;
          description: string | null;
          status: CourtStatus;
          sort_order: number;
          created_at: Date;
          updated_at: Date;
        }[]
      >`
        SELECT id, code, name, description, status, sort_order, created_at, updated_at
        FROM courts ${where}
        ORDER BY sort_order, code, id
        OFFSET ${offsetOf(query)} LIMIT ${query.pageSize}`,
      this.prisma.$queryRaw<
        { total: number }[]
      >`SELECT count(*)::int AS total FROM courts ${where}`,
    ]);
    return {
      items: rows.map((row) =>
        toCourtDto({
          id: row.id,
          code: row.code,
          name: row.name,
          description: row.description,
          status: row.status,
          sortOrder: row.sort_order,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }),
      ),
      pagination: pageInfo(query.page, query.pageSize, counted[0]?.total ?? 0),
    };
  }

  async get(id: string): Promise<CourtDto> {
    const court = await this.prisma.court.findUnique({ where: { id }, select: COURT_SELECT });
    if (court === null) {
      throw toException(CourtErrors.courtNotFound);
    }
    return toCourtDto(court);
  }

  async create(actorId: string, input: CreateCourtDto): Promise<CourtDto> {
    const { court } = await this.write(actorId, async (tx): Promise<Outcome> => {
      if ((await tx.court.count({ where: { code: input.code } })) > 0) {
        return { kind: 'rejected', error: toException(CourtErrors.codeTaken) };
      }
      const now = await readDecisionTime(tx);
      const created = await tx.court.create({
        data: {
          code: input.code,
          name: input.name,
          description: input.description ?? null,
          sortOrder: input.sortOrder,
          createdAt: now,
          updatedAt: now,
        },
        select: COURT_SELECT,
      });
      return { kind: 'done', court: created, changed: true };
    });
    this.logger.log({ actorId, courtId: court.id }, 'Court created');
    return toCourtDto(court);
  }

  async update(actorId: string, id: string, input: UpdateCourtDto): Promise<CourtDto> {
    const { court } = await this.write(actorId, async (tx): Promise<Outcome> => {
      const locked = await lockCourt(tx, id);
      if (locked === null) {
        return { kind: 'rejected', error: toException(CourtErrors.courtNotFound) };
      }
      const current = await tx.court.findUniqueOrThrow({ where: { id }, select: COURT_SELECT });
      if (
        input.expectedUpdatedAt !== undefined &&
        new Date(input.expectedUpdatedAt).getTime() !== current.updatedAt.getTime()
      ) {
        return {
          kind: 'rejected',
          error: toException(CourtErrors.changedMeanwhile, {
            updatedAt: current.updatedAt.toISOString(),
          }),
        };
      }
      const next = {
        name: input.name ?? current.name,
        description: input.description === undefined ? current.description : input.description,
        sortOrder: input.sortOrder ?? current.sortOrder,
      };
      if (
        next.name === current.name &&
        next.description === current.description &&
        next.sortOrder === current.sortOrder
      ) {
        return { kind: 'done', court: current, changed: false };
      }
      const now = await readDecisionTime(tx);
      const updated = await tx.court.update({
        where: { id },
        data: { ...next, updatedAt: now },
        select: COURT_SELECT,
      });
      return { kind: 'done', court: updated, changed: true };
    });
    return toCourtDto(court);
  }

  /**
   * ACTIVE ↔ INACTIVE. Deactivating is refused while bookings hold the court now or later (the
   * admin moves or cancels them first; nothing is changed here). Maintenance windows are kept.
   * The same status answers 200 without a write.
   */
  async changeStatus(actorId: string, id: string, status: CourtStatus): Promise<CourtDto> {
    const { court, changed } = await this.write(actorId, async (tx): Promise<Outcome> => {
      const locked = await lockCourt(tx, id);
      if (locked === null) {
        return { kind: 'rejected', error: toException(CourtErrors.courtNotFound) };
      }
      if (locked.status === status) {
        return {
          kind: 'done',
          court: await tx.court.findUniqueOrThrow({ where: { id }, select: COURT_SELECT }),
          changed: false,
        };
      }
      const now = await readDecisionTime(tx);
      if (status === CourtStatus.INACTIVE) {
        const blocking = await occupyingBookings(tx, id, now, null, now);
        if (blocking.total > 0) {
          return { kind: 'rejected', error: toException(CourtErrors.hasBookings, blocking) };
        }
      }
      const updated = await tx.court.update({
        where: { id },
        data: { status, updatedAt: now },
        select: COURT_SELECT,
      });
      return { kind: 'done', court: updated, changed: true };
    });
    if (changed) {
      this.logger.log({ actorId, courtId: id, status }, 'Court status changed');
    }
    return toCourtDto(court);
  }

  /** Re-checks the actor (FOR SHARE on their user row) first, then runs `work`. */
  private async write(
    actorId: string,
    work: (tx: TransactionClient) => Promise<Outcome>,
  ): Promise<Done> {
    let outcome: Outcome;
    try {
      outcome = await runInTransaction(this.prisma, async (tx): Promise<Outcome> => {
        if (!(await this.users.lockActiveAdmin(tx, actorId))) {
          return { kind: 'rejected', error: toException(CourtErrors.notAdmin) };
        }
        return work(tx);
      });
    } catch (error) {
      // Two admins creating the same code at the same moment: the second insert hits the unique
      // index after the first commits.
      if (getPostgresErrorCode(error) === PostgresErrorCode.UniqueViolation) {
        throw toException(CourtErrors.codeTaken);
      }
      throw error;
    }
    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    return outcome;
  }
}
