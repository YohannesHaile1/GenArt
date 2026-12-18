# Design Phase 7 — Performance, Usage & Artistic Quality

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: Phases 1–6

## Goal

Measure before optimising; tune defaults so a piece reliably completes in 3–5 minutes within its usage budget on an ordinary CPU; and do a deliberate pass on artistic quality (legibility, variety, painterliness).

## 1. Engine benchmarks (`npm run bench`)

- Vitest `bench` (node) runs each op at 256² and 512² with representative params, reporting mean/p95 ms.
- Results written to `docs/perf/engine-bench.md` (committed) with machine info.
- Rule: optimise only ops exceeding the Phase 2 targets. Allowed techniques, in order: algorithmic fixes (separable filters, running sums, downsample-then-upsample for big blurs/glows), loop hygiene (hoisting, typed-array locality), lower internal resolution for `high` ops. **Rust/WASM only** if an op still exceeds target by > 2× after those, and only for that op — record the decision in the bench doc.

## 2. Live piece profiling

- A debug panel (toggle `?debug`) shows per-round: AI latency, engine ms, input/output/cache tokens, weighted usage.
- Run 5 reference prompts (stored in `docs/perf/reference-prompts.md`, including the spec's surreal-landscape example, a specific subject "a fox reading by lamplight in a forest", a building "a lighthouse in a storm", an interior, a figure) on default settings; record duration, rounds, usage, verdict to `docs/perf/live-runs.md`.
- Tune: default model/effort, round budget, look cadence, usage budget, thought length — so all 5 finish in 3–5 min and within budget, with `cacheReadTokens` dominating input after round 2 (verifies caching).
- Main-thread check: Chrome Performance profile during a piece shows no long tasks > 50 ms on the main thread.

## 3. Artistic quality pass

- Review the 5 reference pieces against the spec's anti-goals: readable subject? templated? thoughts match actions? painterly (no hard edges)?
- Adjust: system-prompt wording, catalog summaries/param defaults, op implementations (e.g. `freeform` shading), and look cadence. Changes recorded with before/after thumbnails in `docs/perf/quality-log.md`.
- Variety check: run the same prompt with 3 seeds; pieces should differ in composition, not just color.

## 4. Robustness

- Helper down mid-piece, usage-limit simulation (FakeBackend error), closing the tab mid-piece (recovery marks interrupted), 512² canvas full piece, gallery with 50 pieces (list load < 300 ms).

## Acceptance

- Bench doc committed; all ops within target or justified.
- 5 reference pieces complete in 3–5 min within usage budget; documented.
- No main-thread long tasks > 50 ms during painting.
- Quality log shows at least one tuning iteration and the outcomes.
