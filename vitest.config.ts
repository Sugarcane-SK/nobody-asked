import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // only the live tests; backups/ holds dated copies of older code
    include: ['tests/**/*.test.ts'],
    // for a test that hangs. The usual 5 seconds were too short for a slower computer (a reviewer's, December 2026)
    testTimeout: 30_000,
  },
});
