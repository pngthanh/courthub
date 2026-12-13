import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppConfigService } from '../config/app-config.service';
import { PrismaClient } from '../generated/prisma/client';

/** Give up on opening a connection after this long instead of waiting forever. */
const CONNECTION_TIMEOUT_MS = 5_000;

/**
 * The single Prisma client of the application, shared through dependency injection.
 *
 * Prisma 7 talks to PostgreSQL through a driver adapter: `@prisma/adapter-pg` wraps the `pg`
 * connection pool, so no native query engine binary is needed at runtime.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: AppConfigService) {
    super({
      adapter: new PrismaPg({
        connectionString: config.databaseUrl,
        connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
      }),
    });
  }

  /**
   * Connects eagerly so a wrong DATABASE_URL shows up in the logs right after startup.
   * The API still starts when the database is down: the health endpoint then reports 503 and
   * requests recover by themselves once PostgreSQL is reachable again.
   */
  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
    } catch (error) {
      this.logger.warn({ err: error }, 'Database is not reachable at startup');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
