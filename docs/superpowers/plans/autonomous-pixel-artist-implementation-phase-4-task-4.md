# P4-T4 — Pause, Stop, hard stop, verdict-only turn, reflect hook

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) (Review Focus 2 & 4), [design phase 4](../specs/autonomous-pixel-artist-design-phase-4-director.md) §4 (budgets), §6–7, and spec §6.7–6.8.

**Goal:** The Director survives the real world: usage limits, helper down, slow AI, user Stop — never losing the canvas, never passing 300 s of active time.

**Files:**
- Modify: `src/director/director.ts`
- Test: `tests/director/directorResilience.test.ts`

**Interfaces:**
- Consumes: everything from P4-T3; `BackendError` codes (P1-T5).
- Produces: the `PieceHandle.stop/retry/end` behaviours and `paused` events; `ReflectFn` invocation contract (design phase 4 §6).
  Rules:
  - Backend `BackendError` during a turn (any code except `interrupted`) → `budgets.pause()`, journal `notice {level:"error", text: message}`, emit `paused {code, message, resetsAt}`; await `retry()` (resume budgets, resend the **same** round message) or `end()` (finish with `endedBy:"error"`, verdict null). `helper_down`/`network` on retry: same pause again.
  - Engine rejection (worker crash) → pause with code `internal`.
  - `stop()` at any time: if a turn is in flight → `backend.interrupt()`; finish immediately `endedBy:"user_stop"`, verdict null, final frame + PNG saved; no verdict-only turn; no reflect. Idempotent.
  - Hard time stop: a timer (via `clock`) fires when `timeLeftMs()` reaches 0 during an in-flight turn → `backend.interrupt()`; the interrupted turn's ops are discarded; ends `endedBy:"time"`.
  - Verdict-only turn: only when `endedBy ∈ {"time","rounds"}`, no verdict yet, `usagePct < 100`, and headroom to the absolute ceiling `300 000 − activeMs ≥ 10 000` (so a piece whose time budget is 300 s never gets one; a 240 s budget does). Sends `VERDICT_ONLY_MESSAGE`; ops in the reply are ignored; the turn is interrupted if it runs past `min(10 s, headroom)`.
  - After saving: `backend.close(session)`. Then, if `deps.reflect` and not rerun and `endedBy ∈ {"artist","time","rounds"}` → `usage = await reflect({...})`; if non-null, `record.usage = addUsage(record.usage, usage)` and `finalize` again. Reflect errors are caught → journal notice, record still final.
  - Large context: if any turn's `usage.inputTokens > 60 000` → journal `notice {level:"warn"}` once per piece.

- [ ] **Step 1: Write failing tests** (`FakeBackend` scripts with errors/delays, `FakeClock`)
  - `usage_limit` at round 3 with `resetsAt` → `paused` event with both; budgets paused (advancing clock 10 min doesn't reduce time left); `retry()` resends identical round-3 text and the piece completes.
  - `end()` during pause → `endedBy:"error"`, canvas PNG saved, verdict null, journal contains the error notice.
  - `helper_down` → pause; retry → pause again (still down) → retry → succeeds.
  - **slow AI** (each turn `delayMs: 20 000`, `timeBudgetSec: 300`, never finishes) → `interrupt` recorded in `backend.calls`; piece ends `endedBy:"time"`; `budgets.activeMs()` ≤ 300 000 + 50 at end; record saved.
  - `stop()` mid-turn → interrupt called, `endedBy:"user_stop"`, no extra turns, no reflect call, final PNG saved; calling `stop()` twice is harmless.
  - verdict-only: `roundBudget:2`, no finish → one extra turn with `VERDICT_ONLY_MESSAGE`, its verdict saved, its ops not executed; with usage ≥ 100 % → no extra turn.
  - reflect: called once for `artist` end with `{record, pieceTechniques}`; not called for rerun / user_stop / error; returned usage added; reflect throwing → notice, record still saved.
  - input > 60 000 tokens → one warn notice.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** in `director.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS (including P4-T3 tests).
- [ ] **Step 5: Commit** `feat(director): pausing, stop, hard time stop, verdict-only turn, reflect hook`

**Completion criteria:** tests pass; no code path can run a turn after 300 s active time (asserted by the slow-AI test).
