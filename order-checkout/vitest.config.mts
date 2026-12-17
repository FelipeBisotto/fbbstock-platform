import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * Two projects: fast unit tests, and integration tests against real PostgreSQL and RabbitMQ.
 * SWC compiles the tests because NestJS needs decorator metadata, which esbuild does not emit.
 */
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    globals: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/main.ts', 'src/telemetry.ts', 'src/database/migrations/**'],
      reporter: ['text-summary', 'lcov'],
    },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['test/unit/**/*.spec.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/integration/**/*.spec.ts'],
          testTimeout: 120_000,
          hookTimeout: 180_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
