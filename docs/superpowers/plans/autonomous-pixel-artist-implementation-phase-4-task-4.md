# P4-T4 — Pause, Stop, hard stop, verdict-only turn, reflect hook

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) (Review Focus 2 & 4), [design phase 4](../specs/autonomous-pixel-artist-design-phase-4-director.md) §4 (budgets), §6–7, and spec §6.7–6.8.

**Goal:** The Director survives the real world: usage limits, helper down, lost sessions, slow AI, user Stop — never losing the canvas, never passing 300 s of active time.

**Files:**
- Modify: `src/director/director.ts`
- Test: `tests/director/directorResilience.test.ts`

**Interfaces:**
- Consumes: everything from P4-T3; `BackendError` codes (P1-T5).
- Produces: the `PieceHandle.stop/retry/end` behaviours and `paused` events; `ReflectFn` invocation contract (design phase 4 §6). **No verdict-only turn** (dropped in plan review: the final-round message already requires `finish`; a piece that ends without a verdict keeps `verdict: null`).
  Rules:
  - Backend `BackendError` during a turn (any code except `interrupted`) → `budgets.pause()`, journal `notice {level:"error", text: message}`, emit `paused {code, message, resetsAt}`; await `retry()` or `end()` (finish with `endedBy:"error"`, verdict null). On `retry()`: resume budgets and resend the **same** round message on the same session — unless the error was `aborted` or `helper_down`, or the resend itself fails with `aborted`: then **reopen** a session (same system prompt and schema) and send `buildCatchUpMessage(...)` (P4-T2) followed by the normal round message, with a LOOK image attached, as one user turn. Further failures pause again.
  - Engine rejection (worker crash) → pause with code `internal`.
  - `stop()` at any time: if a turn is in flight → `backend.interrupt()`; finish immediately `endedBy:"user_stop"`, verdict null, final frame + PNG saved; no verdict-only turn; no reflect. Idempotent.
  - Hard time stop: a timer (via `clock`) fires when `timeLeftMs()` reaches 0 during an in-flight turn → `backend.interrupt()`; the interrupted turn's ops are discarded; ends `endedBy:"time"`.
  - After saving: `backend.close(session)`. Then, if `deps.reflect` and not rerun and `endedBy ∈ {"artist","time","rounds"}` → `{usage, error} = await reflect({...})`; usage (if any) added to `record.usage`; `error` (or a thrown exception) → journal `notice {level:"warn", text: "Memory update failed: <error>"}`; then `finalize` again.
  - Large context: if any turn's `usage.inputTokens > 60 000` → journal `notice {level:"warn"}` once per piece.

- [ ] **Step 1: Write failing tests** (`FakeBackend` scripts with errors/delays, `FakeClock`)
  - `usage_limit` at round 3 with `resetsAt` → `paused` event with both; budgets paused (advancing clock 10 min doesn't reduce time left); `retry()` resends identical round-3 text and the piece completes.
  - `end()` during pause → `endedBy:"error"`, canvas PNG saved, verdict null, journal contains the error notice.
  - `helper_down` → pause; retry → pause again (still down) → retry → succeeds.
  - **slow AI** (each turn `delayMs: 20 000`, `timeBudgetSec: 300`, never finishes) → `interrupt` recorded in `backend.calls`; piece ends `endedBy:"time"`; `budgets.activeMs()` ≤ 300 000 + 50 at end; record saved.
  - `stop()` mid-turn → interrupt called, `endedBy:"user_stop"`, no extra turns, no reflect call, final PNG saved; calling `stop()` twice is harmless.
  - `roundBudget:2`, no finish → exactly 2 turns, `endedBy:"rounds"`, verdict null.
  - session lost: round-3 turn fails with `aborted` → pause → `retry()` → backend `calls` show a new `open` with the identical system prompt, then a turn whose text starts `The conversation was restarted.` and carries an image; piece completes.
  - reflect: called once for `artist` end with `{record, pieceTechniques}`; not called for rerun / user_stop / error; returned usage added; reflect returning `{usage:null, error:"x"}` or throwing → warn notice, record still saved.
  - input > 60 000 tokens → one warn notice.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** in `director.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS (including P4-T3 tests).
- [ ] **Step 5: Commit** `feat(director): pausing, stop, hard time stop, verdict-only turn, reflect hook`

**Completion criteria:** tests pass; no code path can run a turn after 300 s active time (asserted by the slow-AI test).
