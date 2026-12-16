import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';
import { PasswordHasher } from '../../modules/auth/password-hasher';
import { seedDatabase, type SeedSummary } from './seed';
import { readSeedEnvironment } from './seed-environment';

/**
 * Entry point of `pnpm db:seed` (runs the compiled file from dist/).
 *
 * Prints what was added or kept, never a password or the connection string.
 */

const CONNECTION_TIMEOUT_MS = 5_000;

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function printSummary(summary: SeedSummary): void {
  const { users, courts, priceRules, holidays, bookings } = summary;
  const list = (items: readonly string[]) => (items.length === 0 ? '-' : items.join(', '));

  print(`Seed finished (database time ${summary.now.toISOString()}).`);
  print(`  facility settings: ${summary.facilitySettings}`);
  print(`  demo accounts:     created ${list(users.created)}; kept ${list(users.kept)}`);
  print(`  courts:            created ${courts.created}, kept ${courts.kept}`);
  print(`  price lists:       created ${list(priceRules.created)}; kept ${list(priceRules.kept)}`);
  print(`  holidays:          created ${holidays.created}, kept ${holidays.kept}`);
  print(`  sample bookings:   created ${list(bookings.created)}; kept ${list(bookings.kept)}`);
  for (const skipped of bookings.skipped) {
    print(`  skipped ${skipped.code}: ${skipped.reason}`);
  }
  if (users.created.length > 0) {
    print('New demo accounts use the password in SEED_DEMO_PASSWORD (apps/api/.env).');
  }
}

async function main(): Promise<void> {
  // Same as prisma.config.ts: Node's own loader, variables already set in the shell win.
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const env = readSeedEnvironment(process.env);

  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: env.databaseUrl,
      connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    }),
  });
  // Same hasher and parameters as the API, so demo accounts sign in without a rehash.
  const hasher = new PasswordHasher();
  try {
    const summary = await seedDatabase(prisma, {
      demoPassword: env.demoPassword,
      hashPassword: (password) => hasher.hash(password),
    });
    printSummary(summary);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(`db:seed failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
