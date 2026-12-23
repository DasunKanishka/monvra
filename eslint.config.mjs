// @ts-check
// Flat config pattern from typescript-eslint getting started
// Source: https://typescript-eslint.io/getting-started

import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      'resources/**',
      'agent-skills/**',
      '.cursor/**',
      '.pnpm-store/**',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
);
