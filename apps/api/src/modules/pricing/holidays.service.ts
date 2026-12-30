import { Injectable, Logger } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { getPostgresErrorCode, PostgresErrorCode } from '../../common/database/postgres-error';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { toException } from '../../common/errors/error-definition';
import { vietnamDateOf } from '../../common/time/vietnam-time';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import type { HolidayDto, HolidayYearDto } from './dto/holiday.dto';
import { PricingErrors } from './pricing.errors';

type Outcome<T> = { kind: 'done'; value: T } | { kind: 'rejected'; error: AppException };

/**
 * holidays.date is a PostgreSQL DATE: a calendar day without time or time zone. Prisma reads it
 * as a JavaScript Date at 00:00 UTC of that day, so it is converted with toISOString().slice(0,
 * 10) — never with a local-time method — and written back as `${date}T00:00:00Z`.
 */
function dateColumn(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

function toDto(row: { date: Date; name: string }): HolidayDto {
  return { date: row.date.toISOString().slice(0, 10), name: row.name };
}

/**
 * Holidays priced as HOLIDAY (before WEEKEND and WEEKDAY). Changing them never changes a booking
 * already made: a booking keeps the pricing snapshot of the moment it was made (M6).
 */
@Injectable()
export class HolidaysService {
  private readonly logger = new Logger(HolidaysService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
  ) {}

  /** The holidays of one year; by default the current year in Vietnam (database clock). */
  async list(year?: number): Promise<HolidayYearDto> {
    const shownYear =
      year ?? Number(vietnamDateOf(await readDecisionTime(this.prisma)).slice(0, 4));
    const rows = await this.prisma.holiday.findMany({
      where: {
        date: { gte: dateColumn(`${shownYear}-01-01`), lte: dateColumn(`${shownYear}-12-31`) },
      },
      orderBy: { date: 'asc' },
    });
    return { year: shownYear, items: rows.map(toDto) };
  }

  async create(actorId: string, date: string, name: string): Promise<HolidayDto> {
    const holiday = await this.write(actorId, async (tx) => {
      if ((await tx.holiday.count({ where: { date: dateColumn(date) } })) > 0) {
        return { kind: 'rejected', error: toException(PricingErrors.holidayExists) };
      }
      const row = await tx.holiday.create({ data: { date: dateColumn(date), name } });
      return { kind: 'done', value: toDto(row) };
    });
    this.logger.log({ actorId, date }, 'Holiday added');
    return holiday;
  }

  async rename(actorId: string, date: string, name: string): Promise<HolidayDto> {
    return this.write(actorId, async (tx) => {
      const found = await tx.holiday.findUnique({ where: { date: dateColumn(date) } });
      if (found === null) {
        return { kind: 'rejected', error: toException(PricingErrors.holidayNotFound) };
      }
      if (found.name === name) {
        return { kind: 'done', value: toDto(found) };
      }
      const row = await tx.holiday.update({ where: { date: dateColumn(date) }, data: { name } });
      return { kind: 'done', value: toDto(row) };
    });
  }

  async remove(actorId: string, date: string): Promise<void> {
    await this.write(actorId, async (tx) => {
      const { count } = await tx.holiday.deleteMany({ where: { date: dateColumn(date) } });
      return count === 0
        ? { kind: 'rejected', error: toException(PricingErrors.holidayNotFound) }
        : { kind: 'done', value: undefined };
    });
    this.logger.log({ actorId, date }, 'Holiday removed');
  }

  private async write<T>(
    actorId: string,
    work: (tx: TransactionClient) => Promise<Outcome<T>>,
  ): Promise<T> {
    let outcome: Outcome<T>;
    try {
      outcome = await runInTransaction(this.prisma, async (tx): Promise<Outcome<T>> => {
        // Holidays decide the price of a day, like the bands and the deposit: every writer of
        // pricing data locks the settings row FOR UPDATE, and a booking holds it FOR SHARE while
        // it prices and inserts (M6). A holiday therefore lands entirely before or after a
        // booking, never between the booking's price and its commit. Lock order: settings →
        // actor.
        await tx.$queryRaw`SELECT 1 FROM facility_settings WHERE id = 1 FOR UPDATE`;
        if (!(await this.users.lockActiveAdmin(tx, actorId))) {
          return { kind: 'rejected', error: toException(PricingErrors.notAdmin) };
        }
        return work(tx);
      });
    } catch (error) {
      // Two admins adding the same date at the same moment.
      if (getPostgresErrorCode(error) === PostgresErrorCode.UniqueViolation) {
        throw toException(PricingErrors.holidayExists);
      }
      throw error;
    }
    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    return outcome.value;
  }
}
