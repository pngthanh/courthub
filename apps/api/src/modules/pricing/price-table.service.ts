import { Injectable, Logger } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import { formatMinute } from '../../common/time/vietnam-time';
import { Prisma } from '../../generated/prisma/client';
import { DayType } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { uncoveredDayTypes } from '../facility-settings/settings-rules';
import { UsersService } from '../users/users.service';
import type { PriceTableDto, SaveDayTypePricesDto } from './dto/price-table.dto';
import { bandErrors, bandsVersion, coverageGaps, sameBands } from './price-bands';
import type { PriceBand } from './pricing';
import { PricingErrors } from './pricing.errors';

/** The single facility_settings row (M4). */
const SETTINGS_ID = 1;
const DAY_TYPES: readonly DayType[] = [DayType.WEEKDAY, DayType.WEEKEND, DayType.HOLIDAY];

interface TableState {
  openMinute: number;
  closeMinute: number;
  bands: Record<DayType, PriceBand[]>;
}

type Outcome =
  /** `changed` is false when the same bands were saved again, and nothing was written. */
  { kind: 'done'; table: TableState; changed: boolean } | { kind: 'rejected'; error: AppException };

function toDto(state: TableState): PriceTableDto {
  return {
    openMinute: state.openMinute,
    closeMinute: state.closeMinute,
    dayTypes: DAY_TYPES.map((dayType) => ({
      dayType,
      version: bandsVersion(state.bands[dayType]),
      bands: state.bands[dayType].map((band) => ({ ...band })),
    })),
  };
}

/**
 * The price list (price_rules), edited one day type at a time.
 *
 * Saving locks facility_settings (id 1) FOR UPDATE first — the lock the opening-hours change of
 * M4 takes — then re-checks the Admin, reads the current hours and the current bands, and only
 * then decides. A price save and an hours change therefore run one after the other, and each
 * checks coverage (uncoveredDayTypes, shared with M4) against what the other committed: the
 * final state always prices every bookable minute of every day type.
 */
@Injectable()
export class PriceTableService {
  private readonly logger = new Logger(PriceTableService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
  ) {}

  async get(): Promise<PriceTableDto> {
    // One snapshot: hours and bands as of the same moment.
    const state = await runInTransaction(this.prisma, (tx) => this.read(tx), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
    if (state === null) {
      throw toException(PricingErrors.settingsMissing);
    }
    return toDto(state);
  }

  async save(
    actorId: string,
    dayType: DayType,
    input: SaveDayTypePricesDto,
  ): Promise<PriceTableDto> {
    const bands: PriceBand[] = input.bands.map((band) => ({
      startMinute: band.startMinute,
      endMinute: band.endMinute,
      pricePerHour: band.pricePerHour,
    }));
    const problems = bandErrors(bands);
    if (problems.length > 0) {
      throw toException(CommonErrors.validationFailed, problems);
    }

    const outcome = await runInTransaction(this.prisma, async (tx): Promise<Outcome> => {
      await tx.$queryRaw`SELECT 1 FROM facility_settings WHERE id = ${SETTINGS_ID} FOR UPDATE`;
      if (!(await this.users.lockActiveAdmin(tx, actorId))) {
        return { kind: 'rejected', error: toException(PricingErrors.notAdmin) };
      }
      const current = await this.read(tx);
      if (current === null) {
        return { kind: 'rejected', error: toException(PricingErrors.settingsMissing) };
      }
      const currentBands = current.bands[dayType];
      if (bandsVersion(currentBands) !== input.expectedVersion) {
        return {
          kind: 'rejected',
          error: toException(PricingErrors.priceTableChanged, {
            dayType,
            version: bandsVersion(currentBands),
          }),
        };
      }
      if (sameBands(currentBands, bands)) {
        return { kind: 'done', table: current, changed: false };
      }

      const next: TableState = { ...current, bands: { ...current.bands, [dayType]: bands } };
      const uncovered = uncoveredDayTypes(
        DAY_TYPES.flatMap((type) => next.bands[type].map((band) => ({ dayType: type, ...band }))),
        next.openMinute,
        next.closeMinute,
      );
      if (uncovered.length > 0) {
        return {
          kind: 'rejected',
          error: toException(PricingErrors.priceTableIncomplete, {
            dayTypes: uncovered,
            openingHours: `${formatMinute(next.openMinute)}-${formatMinute(next.closeMinute)}`,
            gaps: coverageGaps(bands, next.openMinute, next.closeMinute),
          }),
        };
      }

      const now = await readDecisionTime(tx);
      await tx.priceRule.deleteMany({ where: { dayType } });
      await tx.priceRule.createMany({
        data: bands.map((band) => ({ dayType, ...band, createdAt: now, updatedAt: now })),
      });
      const saved = await this.read(tx);
      if (saved === null) {
        throw new Error('facility_settings row disappeared inside its own transaction');
      }
      return { kind: 'done', table: saved, changed: true };
    });

    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    if (outcome.changed) {
      this.logger.log({ actorId, dayType, bands: bands.length }, 'Price list saved');
    }
    return toDto(outcome.table);
  }

  private async read(tx: TransactionClient): Promise<TableState | null> {
    const settings = await tx.facilitySettings.findUnique({
      where: { id: 1 },
      select: { openMinute: true, closeMinute: true },
    });
    if (settings === null) {
      return null;
    }
    const rules = await tx.priceRule.findMany({
      select: { dayType: true, startMinute: true, endMinute: true, pricePerHour: true },
      orderBy: [{ dayType: 'asc' }, { startMinute: 'asc' }],
    });
    const bands: Record<DayType, PriceBand[]> = { WEEKDAY: [], WEEKEND: [], HOLIDAY: [] };
    for (const rule of rules) {
      bands[rule.dayType].push({
        startMinute: rule.startMinute,
        endMinute: rule.endMinute,
        pricePerHour: rule.pricePerHour,
      });
    }
    return { openMinute: settings.openMinute, closeMinute: settings.closeMinute, bands };
  }
}
