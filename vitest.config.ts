import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const source = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// 테스트는 빌드 산출물이 아니라 소스를 본다.
export default defineConfig({
  resolve: {
    alias: [
      { find: '@alppuri/standards/docs', replacement: source('packages/standards/src/docs.ts') },
      { find: /^@alppuri\/standards$/, replacement: source('packages/standards/src/index.ts') },
      {
        find: /^@alppuri\/attestation-core$/,
        replacement: source('packages/attestation-core/src/index.ts'),
      },
      { find: /^@alppuri\/validator$/, replacement: source('packages/validator/src/index.ts') },
    ],
  },
  test: {
    include: ['packages/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    reporters: ['default', 'json'],
    outputFile: { json: 'coverage/tests.json' },
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary', 'html'],
      include: ['packages/*/src/**/*.ts'],
      exclude: ['packages/*/src/index.ts'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
