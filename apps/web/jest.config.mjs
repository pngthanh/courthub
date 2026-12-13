import nextJest from 'next/jest.js';

// next/jest wires Jest to the Next.js compiler (SWC), loads .env files, maps CSS imports and the
// `@/` path alias, so tests see the same code as the app.
const createJestConfig = nextJest({ dir: './' });

/** @type {import('jest').Config} */
const config = {
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.test.{ts,tsx}'],
};

export default createJestConfig(config);
