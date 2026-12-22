# P7-T2 — Live tuning, artistic quality pass, robustness

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 7](../specs/autonomous-pixel-artist-design-phase-7-performance-quality.md) §2–4, and spec §3, §5 (anti-goals), §7.

**Goal:** Real pieces finish in 3–5 minutes within budget, look legible and painterly, and the app holds up under failure. This task spends real subscription usage (about 10–15 pieces).

**Files:**
- Create: `src/ui/debugPanel.ts` (shown with `?debug` in the URL), `docs/perf/reference-prompts.md`, `docs/perf/live-runs.md`, `docs/perf/quality-log.md`, `docs/perf/smoke-checklist.md`, `docs/perf/thumbs/` (PNG thumbnails of reference pieces)
- Modify (as tuning requires): `src/shared/types.ts` (`DEFAULT_SETTINGS`), `src/director/prompts.ts`, `src/director/director.ts` (look cadence constant and the `debug` event only), op default params/summaries
- Test: existing tests must stay green; update snapshot-like expectations only where defaults intentionally changed.

**Interfaces:**
- Consumes: everything.
- Produces: `debugPanel` showing per round: AI latency ms, engine ms, input/output/cacheRead/cacheWrite tokens, weighted usage, cumulative active time. `docs/perf/reference-prompts.md` (exact 5 prompts):
  1. "Create a surreal, dreamlike landscape with strange organic structures, deep blues, glowing pinks, and unexpected patterns. Make it feel mysterious and slightly alien."
  2. "A fox reading a book by lamplight in a dark forest."
  3. "A lighthouse on a cliff during a violent storm at night."
  4. "A quiet kitchen at dawn, sunlight through a window onto a table with a bowl of fruit."
  5. "A lone figure in a red coat walking through a snowy city street."

- [ ] **Step 1:** Implement the debug panel (subscribes to Director events; Director emits an extra `debug` event `{round, aiMs, engineMs, usage}` — add it to `DirectorEvent` in `director.ts` and types if needed, covered by a unit test asserting one `debug` event per round).
- [ ] **Step 2: Baseline runs** — paint all 5 prompts with defaults; record per piece in `live-runs.md`: duration, rounds, endedBy, weighted usage, cacheRead share of input after round 2, verdict, avg AI latency, max engine ms; save thumbnails.
- [ ] **Step 3: Tune** (first re-run `npm run test:live` with the real `ARTIST_TURN_SCHEMA`) until all 5 finish in 3–5 min, within the usage budget, with cache share `cacheRead / (input + cacheRead + cacheWrite)` > 70 % for rounds after round 2: adjust default model/effort, round budget, look cadence, usage budget, thought/op guidance in the prompt. One change per run batch; log each change and result in `quality-log.md`.
- [ ] **Step 4: Quality pass** — review pieces against anti-goals: readable subject? templated? thoughts match ops? soft edges? Adjust prompt wording, op summaries/defaults or op implementations (e.g. `freeform` shading). Log before/after thumbnails.
- [ ] **Step 5: Variety** — prompt 1 with 3 seeds; record whether compositions differ (not just colors); adjust if not.
- [ ] **Step 6: Robustness & smoke** (`smoke-checklist.md`, each with result): kill the dev server mid-piece → paused "helper not running", restart, Retry continues; reload tab mid-piece → gallery shows interrupted piece; 512² piece completes in budget; 50 pieces in gallery list < 300 ms; Chrome Performance profile during a piece shows no main-thread task > 50 ms; Firefox: export is smooth.
- [ ] **Step 7: Run** `npm test && npm run typecheck && npm run build` — Expected: PASS.
- [ ] **Step 8: Commit** `perf: live tuning, quality pass and robustness checks`

**Completion criteria:** all 5 reference prompts within 3–5 min and budget (documented); quality log shows ≥ 1 tuning iteration; smoke checklist fully filled.
