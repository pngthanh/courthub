/**
 * Unit tests: fast, no database, no network. They live next to the code as *.spec.ts.
 * End-to-end tests (real HTTP + PostgreSQL) use test/jest-e2e.config.mjs.
 *
 * @type {import('jest').Config}
 */
const config = {
  rootDir: '.',
  // test/ only contributes *.spec.ts unit tests of the e2e safety helpers; *.e2e-spec.ts files do
  // not match testRegex and run with test/jest-e2e.config.mjs.
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testRegex: String.raw`.*\.spec\.ts$`,
  moduleFileExtensions: ['ts', 'js', 'json'],
  // The generated Prisma client imports its own files with a .js suffix (Node ESM style);
  // Jest resolves those imports to the .ts sources.
  moduleNameMapper: { [String.raw`^(\.{1,2}/.*)\.js$`]: '$1' },
  transform: {
    // Type checking is done once by `pnpm typecheck`; tests only transpile (isolatedModules).
    [String.raw`^.+\.ts$`]: ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  testEnvironment: 'node',
  collectCoverageFrom: ['src/**/*.ts', '!src/generated/**', '!src/main.ts', '!src/**/*.module.ts'],
  coverageDirectory: 'coverage',
};

export default config;
