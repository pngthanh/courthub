// Creates the local .env files from their .env.example templates.
//
//   pnpm setup:env                   # PostgreSQL published on port 5432 of this computer
//   pnpm setup:env --db-port 5433    # when 5432 is already used by another PostgreSQL
//
// - Never overwrites a file that already exists.
// - Generates a random local database password and uses the same value in the root .env
//   (read by docker-compose.yml) and in DATABASE_URL / TEST_DATABASE_URL of apps/api/.env.
// - Generates a random password for the demo accounts of `pnpm db:seed` (SEED_DEMO_PASSWORD).
// - Prints file names only, never a password.
// - Plain Node.js: works the same on Windows, macOS and Linux.

import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const files = {
  compose: join(root, '.env'),
  api: join(root, 'apps', 'api', '.env'),
  web: join(root, 'apps', 'web', '.env'),
};

function display(path) {
  return relative(root, path).replaceAll('\\', '/');
}

function fail(message) {
  console.error(`setup:env: ${message}`);
  process.exit(1);
}

/** Reads `--db-port 5433` or `--db-port=5433`; returns undefined when the option is absent. */
function readDbPortOption(args) {
  const index = args.findIndex((arg) => arg === '--db-port' || arg.startsWith('--db-port='));
  if (index === -1) {
    return undefined;
  }
  const raw = args[index].includes('=') ? args[index].split('=')[1] : args[index + 1];
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    fail('--db-port must be a whole number between 1024 and 65535, for example --db-port 5433');
  }
  return String(port);
}

function readTemplate(target) {
  return readFileSync(`${target}.example`, 'utf8');
}

/** Minimal KEY=VALUE parser; comments and blank lines are ignored. */
function parseEnv(content) {
  const values = {};
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match) {
      values[match[1]] = match[2];
    }
  }
  return values;
}

function setValue(content, key, value) {
  return content.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`);
}

function writeIfMissing(target, content) {
  if (existsSync(target)) {
    console.log(`- ${display(target)} already exists, left unchanged`);
    return;
  }
  writeFileSync(target, content);
  console.log(`+ created ${display(target)}`);
}

function postgresUrl(db, database) {
  return (
    `postgresql://${encodeURIComponent(db.POSTGRES_USER)}:${encodeURIComponent(db.POSTGRES_PASSWORD)}` +
    `@localhost:${db.POSTGRES_PORT}/${encodeURIComponent(database)}?schema=public`
  );
}

/** Letters and digits, as the account password rule requires (e.g. Demo-4821-x9Qe2LmA). */
function demoPassword() {
  return `Demo-${randomInt(1000, 10000)}-${randomBytes(6).toString('base64url')}`;
}

const requestedPort = readDbPortOption(process.argv.slice(2));

// 1. Root .env for docker compose, with a fresh random password (and the chosen port).
let composeTemplate = setValue(
  readTemplate(files.compose),
  'POSTGRES_PASSWORD',
  randomBytes(18).toString('base64url'),
);
if (requestedPort !== undefined) {
  composeTemplate = setValue(composeTemplate, 'POSTGRES_PORT', requestedPort);
}
writeIfMissing(files.compose, composeTemplate);

const db = parseEnv(readFileSync(files.compose, 'utf8'));
db.POSTGRES_PORT ||= '5432';
if (requestedPort !== undefined && db.POSTGRES_PORT !== requestedPort) {
  console.warn(
    `! .env already uses POSTGRES_PORT=${db.POSTGRES_PORT}; --db-port ${requestedPort} was ignored. ` +
      'Edit the port in .env and apps/api/.env by hand if you need to change it.',
  );
}

// 2. API .env whose URLs match the database actually configured in the root .env.
let apiContent = setValue(readTemplate(files.api), 'DATABASE_URL', postgresUrl(db, db.POSTGRES_DB));
apiContent = setValue(apiContent, 'TEST_DATABASE_URL', postgresUrl(db, `${db.POSTGRES_DB}_test`));
apiContent = setValue(apiContent, 'SEED_DEMO_PASSWORD', demoPassword());
writeIfMissing(files.api, apiContent);

// 3. Web .env (no secrets).
writeIfMissing(files.web, readTemplate(files.web));

console.log(`\nPostgreSQL will be published on localhost:${db.POSTGRES_PORT}.`);
console.log('Next: `pnpm db:up`, then `pnpm db:setup` (tables and demo data), then `pnpm dev`.');
