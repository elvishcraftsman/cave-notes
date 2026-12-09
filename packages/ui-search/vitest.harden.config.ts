import { defineConfig } from 'vitest/config';
// The hardening runs (see harden/README.md): slow, adversarial, not part of `npm test`.
export default defineConfig({ test: { include: ['harden/**/*.harden.ts'], testTimeout: 300_000, fileParallelism: false } });
