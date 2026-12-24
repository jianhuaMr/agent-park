import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) }
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    restoreMocks: true,
    // it only ends what hangs, no test is judged by it: a cloud machine takes four times as long as a desk computer
    testTimeout: process.env.CI ? 30_000 : 10_000
  }
});
