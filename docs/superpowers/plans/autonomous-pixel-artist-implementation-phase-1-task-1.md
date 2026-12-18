# P1-T1 — Scaffold & shared types

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) (Global Constraints apply) and [design phase 1](../specs/autonomous-pixel-artist-design-phase-1-foundation.md) §1–2 first.

**Goal:** A buildable, testable Vite + TypeScript project with the canonical shared types.

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `src/ui/main.ts`, `src/shared/types.ts`, `tests/shared/types.test.ts`
- Modify: `README.md` (how to run), `.gitignore` (add `node_modules/`, `dist/`, `coverage/` if absent)

**Interfaces:**
- Produces: every type in overview §4, exported from `src/shared/types.ts`, **verbatim** (including `TechniqueStep`, `Effort`, `direction_change`, `EndReason "in_progress"`). Also `export const DEFAULT_SETTINGS: Omit<GenerationSettings, "seed">` = `{ timeBudgetSec: 240, roundBudget: 20, usageBudgetTokens: 150_000, canvasSize: 256, exportSize: 1024, snapshotEvery: 5, model: "claude-sonnet-5-5", effort: "low" }` and `export const STAGES: readonly Stage[] = ["interpret","compose","experiment","evolve","refine"]`.

- [ ] **Step 1: Create the project files**
  - `package.json`: `"type": "module"`, `"engines": {"node": ">=20"}`, scripts `studio: "vite --open"`, `build: "tsc --noEmit && vite build"`, `typecheck: "tsc --noEmit"`, `test: "vitest run"`, `test:watch: "vitest"`, `test:live: "vitest run --config vitest.live.config.ts"` (config created in P3-T4), `bench: "vitest bench --run"`. devDependencies (latest stable): `typescript`, `vite`, `vitest`, `jsdom`, `fake-indexeddb`, `tsx`, `@types/node`.
  - `tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `target/module ES2022`, `moduleResolution: "bundler"`, `lib: ["ES2022","DOM","DOM.Iterable"]` (no `WebWorker` lib — it conflicts with DOM; `worker.ts` types its scope locally), `types: ["node"]`, `include: ["src","tests","helper","bench","scripts","vite.config.ts"]`; import test APIs from `vitest` explicitly.
  - `vite.config.ts`: `server: { host: "127.0.0.1", port: 5173, strictPort: false }`, `worker: { format: "es" }`, `plugins: []` with comment `// artistHelper() added in P3-T3`.
  - `vitest.config.ts`: `test: { environment: "node", include: ["tests/**/*.test.ts"], exclude: ["tests/live/**"] }`.
  - `index.html`: `<div id="app"></div>` + `<script type="module" src="/src/ui/main.ts">`.
  - `src/ui/main.ts`: renders `<h1>Pixel Artist</h1>` into `#app` (replaced in P6-T1).
- [ ] **Step 2: `npm install`** — Expected: exits 0, `package-lock.json` created.
- [ ] **Step 3: Write `src/shared/types.ts`** — overview §4 verbatim plus the two constants above.
- [ ] **Step 4: Write test `tests/shared/types.test.ts`**
  ```ts
  import { describe, it, expect } from "vitest";
  import { DEFAULT_SETTINGS, STAGES } from "../../src/shared/types";
  describe("shared types", () => {
    it("defaults match spec", () => {
      expect(DEFAULT_SETTINGS).toMatchObject({ timeBudgetSec: 240, roundBudget: 20, usageBudgetTokens: 150_000, canvasSize: 256, exportSize: 1024, snapshotEvery: 5, model: "claude-sonnet-5-5", effort: "low" });
    });
    it("has five stages in order", () => {
      expect(STAGES).toEqual(["interpret", "compose", "experiment", "evolve", "refine"]);
    });
  });
  ```
- [ ] **Step 5: Run** `npm run typecheck && npm test` — Expected: no type errors; 2 tests pass.
- [ ] **Step 6: Run** `npx vite build` — Expected: build succeeds.
- [ ] **Step 7: README** — sections: What it is (one paragraph), Requirements (Node ≥ 20, Claude Code installed and logged in), Run (`npm install`, `npm run studio`), Test (`npm test`).
- [ ] **Step 8: Commit** `feat: scaffold vite + typescript project with shared types`

**Completion criteria:** typecheck, tests and build pass; types file matches overview §4.
