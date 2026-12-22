import { defineConfig } from "vitest/config";

// Opt-in live tests (spend real subscription usage). Run with `npm run test:live`.
export default defineConfig({
  test: { environment: "node", include: ["tests/live/**/*.test.ts"], testTimeout: 120_000, hookTimeout: 120_000 },
});
