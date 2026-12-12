import { defineConfig } from 'vitest/config';
// Backend test files share one local database and job queue, so files run one at a time.
export default defineConfig({ test: { include: ['packages/*/test/**/*.test.ts'], fileParallelism: false } });
