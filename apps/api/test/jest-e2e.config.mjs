/**
 * End-to-end tests: the real Nest application over HTTP (Supertest) and a real PostgreSQL.
 *
 * They use only TEST_DATABASE_URL (from apps/api/.env locally, from the workflow in CI): a
 * separate database whose name ends with "_test". test/setup-env.ts checks it before any test
 * file runs and points the application's DATABASE_URL at it; the development database is never
 * used. Each run works in its own schema, so two runs at the same time do not interfere.
 * Files run one at a time (--runInBand) to keep the number of database connections small.
 *
 * @type {import('jest').Config}
 */
const config = {
  rootDir: '..',
  roots: ['<rootDir>/test'],
  testRegex: String.raw`.*\.e2e-spec\.ts$`,
  moduleFileExtensions: ['ts', 'js', 'json'],
  // The generated Prisma client imports its own files with a .js suffix (Node ESM style);
  // Jest resolves those imports to the .ts sources.
  moduleNameMapper: { [String.raw`^(\.{1,2}/.*)\.js$`]: '$1' },
  transform: {
    [String.raw`^.+\.ts$`]: ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  setupFiles: ['<rootDir>/test/setup-env.ts'],
  testEnvironment: 'node',
  testTimeout: 30_000,
};

export default config;
