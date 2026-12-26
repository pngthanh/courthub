import { Injectable, Logger } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { getPostgresErrorCode, PostgresErrorCode } from '../../common/database/postgres-error';
import { runInTransaction } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import { offsetOf, pageInfo } from '../../common/pagination/pagination';
import { slotStartOf, vietnamDayRange } from '../../common/time/vietnam-time';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { lockCourt, occupyingBookings, overlappingMaintenances } from './court-occupancy';
import {
  endsTooFarAhead,
  maintenanceStateAt,
  MaintenanceState,
  maintenanceWindowErrors,
  MAINTENANCE_MAX_AHEAD_DAYS,
} from './court-rules';
import { CourtErrors } from './courts.errors';
import type { CreateMaintenanceDto } from './dto/create-maintenance.dto';
import type { ListMaintenanceQueryDto } from './dto/list-maintenance-query.dto';
import type { MaintenanceDto, MaintenancePageDto } from './dto/maintenance.dto';

interface MaintenanceRow {
  id: string;
  startAt: Date;
  endAt: Date;
  reason: string;
  cancelledAt: Date | null;
  createdAt: Date;
  court: { id: string; code: string; name: string };
  createdBy: { id: string; fullName: string };
}

const MAINTENANCE_SELECT = {
  id: true,
  startAt: true,
  endAt: true,
  reason: true,
  cancelledAt: true,
  createdAt: true,
  court: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
} as const;

type Outcome =
  /** `changed` is false when the window already was as asked, and nothing was written. */
  | { kind: 'done'; row: MaintenanceRow; now: Date; changed: boolean }
  | { kind: 'rejected'; error: AppException };

function toDto(row: MaintenanceRow, now: Date): MaintenanceDto {
  return {
    id: row.id,
    court: row.court,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    reason: row.reason,
    state: maintenanceStateAt(row, now),
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
  };
}

/**
 * Maintenance windows: times when one court is closed. Rows are never deleted; cancelling sets
 * cancelled_at, which also takes the row out of court_maintenances_no_overlap.
 *
 * Creating and cancelling lock the court row FOR UPDATE (after the acting Admin's user row), the
 * same lock the booking module takes before it inserts a booking. The database keeps windows of
 * one court apart by itself, but nothing in the database relates a window to a booking (two
 * tables, two exclusion constraints): that rule holds only because both writers take this lock
 * and check the other table while holding it.
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
  ) {}

  /** Newest first. `date` keeps the windows that share a moment with that Vietnam day. */
  async list(query: ListMaintenanceQueryDto): Promise<MaintenancePageDto> {
    const now = await readDecisionTime(this.prisma);
    const where: Prisma.CourtMaintenanceWhereInput[] = [];
    if (query.courtId !== undefined) {
      where.push({ courtId: query.courtId });
    }
    if (query.date !== undefined) {
      const day = vietnamDayRange(query.date);
      where.push({ startAt: { lt: day.end }, endAt: { gt: day.start } });
    }
    switch (query.state) {
      case MaintenanceState.Cancelled:
        where.push({ cancelledAt: { not: null } });
        break;
      case MaintenanceState.Completed:
        where.push({ cancelledAt: null, endAt: { lte: now } });
        break;
      case MaintenanceState.InProgress:
        where.push({ cancelledAt: null, startAt: { lte: now }, endAt: { gt: now } });
        break;
      case MaintenanceState.Scheduled:
        where.push({ cancelledAt: null, startAt: { gt: now } });
        break;
      case undefined:
        break;
    }
    const filter: Prisma.CourtMaintenanceWhereInput = { AND: where };
    const [rows, total] = await Promise.all([
      this.prisma.courtMaintenance.findMany({
        where: filter,
        select: MAINTENANCE_SELECT,
        orderBy: [{ startAt: 'desc' }, { id: 'desc' }],
        skip: offsetOf(query),
        take: query.pageSize,
      }),
      this.prisma.courtMaintenance.count({ where: filter }),
    ]);
    return {
      items: rows.map((row) => toDto(row, now)),
      pagination: pageInfo(query.page, query.pageSize, total),
    };
  }

  async get(id: string): Promise<MaintenanceDto> {
    const now = await readDecisionTime(this.prisma);
    const row = await this.prisma.courtMaintenance.findUnique({
      where: { id },
      select: MAINTENANCE_SELECT,
    });
    if (row === null) {
      throw toException(CourtErrors.maintenanceNotFound);
    }
    return toDto(row, now);
  }

  /**
   * Policy: on the half-hour grid; may cross midnight; at most 31 days; starts no earlier than
   * the current half hour (an urgent closure "from now" is possible, history cannot be invented);
   * ends within a year. Refused while another window of the court or a booking that holds it
   * overlaps. An INACTIVE court may get maintenance (repairs while it is closed).
   */
  async create(actorId: string, input: CreateMaintenanceDto): Promise<MaintenanceDto> {
    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);
    const problems = maintenanceWindowErrors(startAt, endAt);
    if (problems.length > 0) {
      throw toException(CommonErrors.validationFailed, problems);
    }

    let outcome: Outcome;
    try {
      outcome = await runInTransaction(this.prisma, async (tx): Promise<Outcome> => {
        if (!(await this.users.lockActiveAdmin(tx, actorId))) {
          return { kind: 'rejected', error: toException(CourtErrors.notAdmin) };
        }
        if ((await lockCourt(tx, input.courtId)) === null) {
          return { kind: 'rejected', error: toException(CourtErrors.courtNotFound) };
        }
        const now = await readDecisionTime(tx);
        if (startAt.getTime() < slotStartOf(now).getTime()) {
          return {
            kind: 'rejected',
            error: toException(CourtErrors.maintenanceInPast, {
              earliestStartAt: slotStartOf(now).toISOString(),
            }),
          };
        }
        if (endsTooFarAhead(endAt, now)) {
          return {
            kind: 'rejected',
            error: toException(CommonErrors.validationFailed, [
              {
                field: 'endAt',
                messages: [`endAt must be within ${MAINTENANCE_MAX_AHEAD_DAYS} days from now`],
              },
            ]),
          };
        }
        const windows = await overlappingMaintenances(tx, input.courtId, startAt, endAt);
        if (windows.length > 0) {
          return {
            kind: 'rejected',
            error: toException(CourtErrors.maintenanceOverlap, { maintenances: windows }),
          };
        }
        const bookings = await occupyingBookings(tx, input.courtId, startAt, endAt, now);
        if (bookings.total > 0) {
          return {
            kind: 'rejected',
            error: toException(CourtErrors.maintenanceBookingConflict, bookings),
          };
        }
        const row = await tx.courtMaintenance.create({
          data: {
            courtId: input.courtId,
            startAt,
            endAt,
            reason: input.reason,
            createdById: actorId,
            createdAt: now,
          },
          select: MAINTENANCE_SELECT,
        });
        return { kind: 'done', row, now, changed: true };
      });
    } catch (error) {
      // Last line of defence: a writer that skipped the court lock (court_maintenances_no_overlap).
      if (getPostgresErrorCode(error) === PostgresErrorCode.ExclusionViolation) {
        throw toException(CourtErrors.maintenanceOverlap, { maintenances: [] });
      }
      throw error;
    }
    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    this.logger.log(
      { actorId, maintenanceId: outcome.row.id, courtId: input.courtId },
      'Maintenance scheduled',
    );
    return toDto(outcome.row, outcome.now);
  }

  /**
   * Scheduled or in progress: cancelled now (the court is free again from now on). Already
   * cancelled: 200, nothing changes (the first cancellation time stays). Already ended: 409, the
   * row stays as it happened.
   */
  async cancel(actorId: string, id: string): Promise<MaintenanceDto> {
    const outcome = await runInTransaction(this.prisma, async (tx): Promise<Outcome> => {
      if (!(await this.users.lockActiveAdmin(tx, actorId))) {
        return { kind: 'rejected', error: toException(CourtErrors.notAdmin) };
      }
      const found = await tx.courtMaintenance.findUnique({
        where: { id },
        select: { courtId: true },
      });
      if (found === null) {
        return { kind: 'rejected', error: toException(CourtErrors.maintenanceNotFound) };
      }
      await lockCourt(tx, found.courtId);
      await tx.$queryRaw`SELECT id FROM court_maintenances WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.courtMaintenance.findUniqueOrThrow({
        where: { id },
        select: MAINTENANCE_SELECT,
      });
      const now = await readDecisionTime(tx);
      if (row.cancelledAt !== null) {
        return { kind: 'done', row, now, changed: false };
      }
      if (row.endAt.getTime() <= now.getTime()) {
        return { kind: 'rejected', error: toException(CourtErrors.maintenanceEnded) };
      }
      const cancelled = await tx.courtMaintenance.update({
        where: { id },
        data: { cancelledAt: now },
        select: MAINTENANCE_SELECT,
      });
      return { kind: 'done', row: cancelled, now, changed: true };
    });
    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    if (outcome.changed) {
      this.logger.log({ actorId, maintenanceId: id }, 'Maintenance cancelled');
    }
    return toDto(outcome.row, outcome.now);
  }
}
