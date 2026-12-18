# P4-T3 — Director round loop

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [overview](../specs/autonomous-pixel-artist-design-phase-0-overview.md) §5–6, and [design phase 4](../specs/autonomous-pixel-artist-design-phase-4-director.md) §1, §4, §6 (finishing).

**Goal:** A complete autonomous piece from prompt to saved record on the happy path: rounds, stages, palette, ops, looks, frames, techniques, direction changes, fresh starts, finish.

**Files:**
- Create: `src/director/director.ts`, `src/director/journal.ts`, `src/director/ids.ts` (`newId(): string` — time-sortable: `Date.now().toString(36)` + 8 random base36 chars via `crypto.getRandomValues`)
- Test: `tests/director/director.test.ts`, `tests/director/fixtures.ts` (scripted turns)

**Interfaces:**
- Consumes: `EngineClient` + `InProcessEngineClient` (P1-T4/P2-T7), `ArtistBackend`/`FakeBackend`/`Clock` (P1-T5), stores/budgets/schema/validate (P4-T1), prompts (P4-T2), `listOps` (P2-T1).
- Produces: `Director`, `PieceHandle`, `DirectorEvent`, `ReflectFn` as design phase 4 §1 (with the `canvas` event, emitted only for non-null bitmaps), except `ReflectFn` returns `Promise<{ usage: Usage | null; error?: string }>`. The `progress` event also carries `usagePct: number` (from `budgets.usagePct()`) and `elapsedMs` is **active** time. `journal.ts`: `class Journal { constructor(onEntry: (e: JournalEntry) => void, clock: Clock); add(round: number, e: Omit<JournalEntry, "t" | "round">): void; readonly entries: JournalEntry[]; drainUnflushed(): JournalEntry[] }`.
  Behaviour (happy path in this task; pausing/stop/hard-stop/session recovery/reflect in P4-T4):
  - `start()` returns synchronously; work begins on a microtask. Seed: `settings.seed`. Memory: `rerunOf` → that record's `memorySnapshot`, else `memory.read()`.
  - Record created at start (`endedBy:"in_progress"`, `rounds:0`), journal flushed via `appendJournal` after every round.
  - Loop per design §4 pseudo-code. Look image: `engine.snapshot({size:256, format:"jpeg", quality:0.7})` → base64 (FileReader in browser; `Buffer` fallback in Node via `blob.arrayBuffer()`).
  - Fresh start background: `palette[0]` if set, else `summary.dominant[0].color`, else `#000000`.
  - Frames: `engine.snapshot({size:128, format:"jpeg", quality:0.75})` → `putBlob("piece/<id>/frame/<n>.jpg")` (that key is the `frameId`), journal `frame`, `DirectorEvent frame`; reasons per design §4; at most one interval/stage frame per round; on the last round the `final` frame **replaces** any interval/stage frame.
  - Looks: each look round adds a journal `look` entry.
  - Technique library cap: if applying `defineTechniques` would make `pieceTechniques` exceed 24, retire the least-recently-used (never-used first) and add a `notice` "retired <name> to make room" plus a `technique {action:"retired"}` entry.
  - Final: `engine.snapshot({size: settings.canvasSize, format:"png"})` → `piece/<id>/final.png`; `finalImageId` = that key.
  - `progress` event after each round and on every thought delta throttled to ≤ 4/s.
  - Ends with `endedBy:"artist"` when `turn.finish` present, `"rounds"`/`"usage"`/`"time"` when budgets end it (verdict from the final-round turn if given).
  - Technique uses: journal `technique {action:"used"}` once per call of `technique:<name>`.

- [ ] **Step 1: Write failing tests** (`FakeBackend` + `InProcessEngineClient` + in-memory stores + `FakeClock`; fixture scripts in `fixtures.ts`)
  - **happy piece**: 6 scripted turns (interpret with palette + sky_gradient; compose terrain + freeform; experiment with a `defineTechniques` + noise; evolve using the technique; refine; finish rating 4) → `done` resolves record with `endedBy:"artist"`, `verdict.rating 4`, `rounds 6`; journal kinds in order include `thought`, `palette`, `stage`, `op`, `technique defined`, `technique used`, `frame`, `finish`; final PNG blob stored.
  - **round messages**: backend `calls` show round 1 text starts `ROUND 1`; round 2 contains `RESULTS r1:` and `CANVAS:`; rounds where `round % 4 == 1` (5) carry an image; a round after a stage change carries an image; round 1 never.
  - **frames**: with `snapshotEvery:2`, frames at rounds 2, 4 and a single `final` frame at round 6, plus stage-change frames for other rounds where stage changed (excluding round 1); never two frames in one round except `fresh_start`; frame ids are blob keys.
  - **looks** produce `look` journal entries; **technique cap**: 24 existing + 1 defined → 24 with a retirement notice.
  - **techniques**: a technique defined in round 3 and used in round 3 → that op skipped (`unknown op`); used in round 4 → executed.
  - **direction change** turn → `direction_change` journal entry + `direction_change` frame; **fresh start** → engine canvas reset to palette[0] (summary dominant color matches) + `fresh_start` frame.
  - **invalid turn** (`"not json"` as turn) → one repair retry message sent (`"Your last reply could not be used: <error>. Reply again with one valid JSON object."`); second failure → round recorded as `skipped` and loop continues.
  - **rounds budget**: `roundBudget:3`, turns never finish → round 3 message contains `FINAL ROUND`; piece ends `endedBy:"rounds"`.
  - **rerun** uses the original record's `memorySnapshot` (prompt contains its notes) and sets `isRerunOf`.
- [ ] **Step 2: Run** `npx vitest run tests/director/director.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `journal.ts`, `ids.ts`, `director.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(director): autonomous round loop with journal, frames, techniques and finishing`

**Completion criteria:** tests pass; Director contains no pixel math and no DOM access.
