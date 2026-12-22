# P3-T4 — HelperBackend browser client & live test

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 3](../specs/autonomous-pixel-artist-design-phase-3-local-helper.md) §4 and Acceptance.

**Goal:** The browser talks to the helper through the same `ArtistBackend` interface as the fake.

**Files:**
- Create: `src/director/helperBackend.ts`, `vitest.live.config.ts`, `tests/live/helper.live.test.ts`
- Test: `tests/director/helperBackend.test.ts`

**Interfaces:**
- Consumes: `ArtistBackend`, `BackendError` (P1-T5); `readSse` (P3-T2); endpoints (P3-T3).
- Produces: `class HelperBackend implements ArtistBackend { constructor(opts?: { baseUrl?: string /* "" same origin */; fetch?: typeof fetch }) }`. Fetch failure (TypeError) on any call → `BackendError("helper_down", ERROR_MESSAGES.helper_down)`; SSE `error` event → `BackendError(code, message, resetsAt)`; stream ending without `turn` → `BackendError("network", …)`. HTTP 404 from `/api/turn` (session gone: helper restarted or swept) → `BackendError("aborted", ERROR_MESSAGES.aborted)`. `health()` never throws: on failure returns `{ok:false, loggedIn:false, authMode:"unknown", models:[], detail}`.

- [ ] **Step 1: Write failing tests** (`helperBackend.test.ts` with a stub `fetch` returning `Response` objects whose body is a `ReadableStream` of SSE text)
  - `turn` calls `onThought` per `thought_delta` and resolves `{turn, usage}`.
  - SSE error `usage_limit` with `resetsAt` → `BackendError` with both.
  - fetch rejects → `helper_down`; `/api/turn` 404 → `aborted`; `health()` with fetch rejecting → `{ok:false, …}`.
  - `interrupt`/`close` POST the right paths with `{sessionId}`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `helperBackend.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Live test** — `vitest.live.config.ts` includes only `tests/live/**`; `helper.live.test.ts` starts a Vite server with the real `artistHelper()` on port 0, then via `HelperBackend({baseUrl})`: health (loggedIn) → open with the **real** `ARTIST_TURN_SCHEMA` if P4-T1 has landed (else a tiny schema `{thought: string, color: string}`; P7-T2 re-runs this test with the real schema) → text turn → image turn (64² red JPEG base64; expect `color` mentions red) → start a turn and interrupt it → another turn succeeds → close. Each turn asserts JSON shape and `usage.outputTokens > 0`. Timeout 120 s.
  Run: `npm run test:live` — Expected: PASS (spends a few small turns of usage).
- [ ] **Step 6: Commit** `feat(director): helper backend client and live helper test`

**Completion criteria:** unit tests pass; live test passes once on the owner's machine (record date in commit body).
