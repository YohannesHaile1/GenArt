# P1-T5 — ArtistBackend interface, FakeBackend, Clock

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 1](../specs/autonomous-pixel-artist-design-phase-1-foundation.md) §4b and [design phase 3](../specs/autonomous-pixel-artist-design-phase-3-local-helper.md) §4.

**Goal:** The AI boundary as an interface, plus a scripted fake so the Director and UI are built and tested without spending subscription usage.

**Files:**
- Create: `src/director/backend.ts` (types + `BackendError`), `src/director/fakeBackend.ts`, `src/director/clock.ts`
- Test: `tests/director/fakeBackend.test.ts`, `tests/director/clock.test.ts`

**Interfaces:**
- Consumes: `Usage`, `Effort` (types).
- Produces: `ArtistBackend`, `BackendError`, `BackendErrorCode`, `HealthStatus`, `SessionRef`, `Clock`, `realClock`, `FakeClock` (index contracts) and:
  ```ts
  type FakeStep =
    | { turn: unknown; usage?: Partial<Usage>; delayMs?: number; thoughtChunks?: number }
    | { error: BackendErrorCode; message?: string; resetsAt?: number; delayMs?: number };
  class FakeBackend implements ArtistBackend {
    constructor(script: FakeStep[] | ((msg: { text: string; image?: string }, n: number) => FakeStep), opts?: { clock?: Clock; health?: Partial<HealthStatus> });
    readonly calls: { kind: "open" | "turn" | "interrupt" | "close"; payload?: unknown }[];
  }
  ```

- [ ] **Step 1: Write failing tests**
  - `fakeBackend.test.ts`:
    - scripted turn returns `{turn, usage}`; missing usage fields default to 0, `outputTokens` default 100, `inputTokens` default 1000.
    - `thoughtChunks: 3` with a turn whose `thought` is `"abcdefghi"` calls `onThought` 3 times concatenating to the full thought, before the promise resolves.
    - error step rejects with `BackendError` whose `code` and `resetsAt` match.
    - `delayMs` honoured using `FakeClock` (promise pending until `clock.advance(delayMs)`).
    - `interrupt()` during a pending delayed turn rejects that turn with code `"interrupted"`; the next turn works.
    - script exhausted → rejects `BackendError("internal", "script exhausted")`.
    - `calls` records open/turn/interrupt/close in order; `health()` returns `{ok:true, loggedIn:true, authMode:"subscription", models:["claude-sonnet-5-5"]}` merged with `opts.health`.
  - `clock.test.ts`: `FakeClock.sleep(100)` resolves only after `advance(100)`; `now()` advances.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the three files. `FakeClock` keeps a sorted timer list; `advance` resolves due sleepers in order.
- [ ] **Step 4: Run tests** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(director): artist backend interface, scripted fake backend, clock`

**Completion criteria:** tests pass; `FakeBackend` structurally satisfies `ArtistBackend` (typecheck).
