import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          setupFiles: ['./tests/database-cleanup.ts'],
          include: [
            'tests/**/*.test.ts',
            'packages/**/*.test.ts',
            'apps/api/**/*.test.ts',
            'apps/web/build/**/*.test.ts',
          ],
        },
      },
      './apps/web/vitest.config.ts',
    ],
  },
});
