import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // only the live tests; backups/ holds dated copies of older code
    include: ['tests/**/*.test.ts'],
  },
});
