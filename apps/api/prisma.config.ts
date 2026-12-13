import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env by itself. Node's built-in loader is enough here,
// so no extra dependency is needed. In CI the variables come from the environment.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // `prisma generate` does not need a database, so an empty URL is accepted here.
    // Commands that do connect (migrate, studio) fail with a clear error when it is missing.
    url: process.env.DATABASE_URL ?? '',
  },
});
