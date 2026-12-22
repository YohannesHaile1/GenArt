# P7-T1 — Engine benchmarks & targeted optimisation

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 7](../specs/autonomous-pixel-artist-design-phase-7-performance-quality.md) §1; targets in [design phase 2](../specs/autonomous-pixel-artist-design-phase-2-painting-engine.md) "Performance targets".

**Goal:** Measure every op; optimise only those over target; Rust/WASM only if justified by numbers.

**Files:**
- Create: `bench/ops.bench.ts`, `bench/round.bench.ts`, `scripts/benchReport.ts`, `docs/perf/engine-bench.md`
- Modify: op files over target (only those)

**Interfaces:**
- Consumes: `listOps`, `EngineCore` (P2).
- Produces: `docs/perf/engine-bench.md` — machine info (CPU model, cores, Node version), table per op: name · cost class · target ms · mean/p95 at 256² · mean/p95 at 512² · status (✅/⚠️ optimised/❌); a "worst-case round" row (8 ops, 3 high) at 256²; a decisions section (any optimisation applied, before/after; WASM decision with reasoning).

- [ ] **Step 1:** Write `bench/ops.bench.ts` (Vitest `bench`) — each op with default params plus one heavy param set (e.g. `glow radius 12`, `organic_growth generations 7`, `scatter count 2000`) at 256² and 512²; `bench/round.bench.ts` — worst-case round via `EngineCore.runOps`.
- [ ] **Step 2: Run** `npm run bench` — record raw output.
- [ ] **Step 3:** `scripts/benchReport.ts` (run with `npx tsx`) converts the Vitest JSON output (`vitest bench --run --outputJson bench/out.json`) into the markdown table; generate `docs/perf/engine-bench.md`.
- [ ] **Step 4:** For each op over target: apply, in order, algorithmic fixes (separable/running-sum filters, downsample-then-upsample for large radii), loop hygiene, lower internal resolution for `high` ops. Re-run its existing tests (`npx vitest run tests/engine`) after each change — must stay green; determinism hashes may change only if the op's tests are updated with a note.
- [ ] **Step 5:** Re-run bench, regenerate report with before/after. If any op still exceeds target by > 2×, document a WASM recommendation for that op only (do not implement without coordinator approval).
- [ ] **Step 6: Commit** `perf(engine): benchmarks and targeted optimisations`

**Completion criteria:** report committed; every op ✅ or justified; worst-case round < 1.2 s at 256².
