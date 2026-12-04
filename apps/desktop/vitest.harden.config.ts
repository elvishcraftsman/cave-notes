import { defineConfig } from 'vitest/config';
// The hardening runs (see harden/README.md): slow, adversarial, not part of `npm test`.
export default defineConfig({ test: { include: ['harden/**/*.harden.ts'], testTimeout: 120_000, hookTimeout: 30_000, fileParallelism: false } });
