# P3-T2 — Helper pure utilities: SSE, thought extractor, origin check, error mapping

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 3](../specs/autonomous-pixel-artist-design-phase-3-local-helper.md) §2–3, and `docs/notes/sdk-spike.md` if it exists (P3-T1).

**Goal:** All helper logic that doesn't touch the SDK or the network, fully unit-tested.

**Files:**
- Create: `helper/sse.ts`, `helper/thoughtExtractor.ts`, `helper/origin.ts`, `helper/errors.ts`, `src/director/errorMessages.ts`, `src/director/sseClient.ts` (browser-side reader)
- Test: `tests/helper/sse.test.ts`, `tests/helper/thoughtExtractor.test.ts`, `tests/helper/origin.test.ts`, `tests/helper/errors.test.ts`

**Interfaces:**
- Consumes: `BackendErrorCode` (P1-T5).
- Produces:
  ```ts
  // helper/sse.ts (Node ServerResponse-like: { writeHead, write, end, flushHeaders? })
  export function startSse(res: SseRes): void;                 // headers: text/event-stream, no-cache, keep-alive, X-Accel-Buffering: no; flushHeaders
  export function sendEvent(res: SseRes, event: string, data: unknown): void;   // "event: x\ndata: <json>\n\n"
  export function startHeartbeat(res: SseRes, ms?: number /*10000*/): () => void; // ": hb\n\n"
  // src/director/sseClient.ts
  export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: unknown }>;  // ignores comments
  // helper/thoughtExtractor.ts
  export class ThoughtExtractor { push(chunk: string): string /* newly decoded thought chars */; readonly done: boolean }
  // helper/origin.ts
  export function isAllowedRequest(h: { origin?: string; host?: string }, port: number): boolean;
  // helper/errors.ts
  export function mapSdkError(e: unknown): { code: BackendErrorCode; message: string; resetsAt?: number };
  // src/director/errorMessages.ts (imported by helper/errors.ts and by the browser)
  export const ERROR_MESSAGES: Record<BackendErrorCode, string>;
  ```
  `ThoughtExtractor` incrementally scans JSON text for the first top-level `"thought"` key and decodes its string value (handling `\"`, `\\`, `\n`, `\uXXXX` split across chunks), returning only new characters per push; after the closing quote `done` is true and further pushes return `""`.
  `isAllowedRequest`: true iff origin ∈ {`http://127.0.0.1:<port>`, `http://localhost:<port>`}, or origin absent and host ∈ {`127.0.0.1:<port>`, `localhost:<port>`}.
  `ERROR_MESSAGES` (exact copy): not_logged_in "Claude isn't logged in on this computer. Open a terminal, run `claude`, log in, then press Retry."; usage_limit "Your Claude usage limit has been reached."; network "Couldn't reach Claude. Check your connection, then press Retry."; model_unavailable "That model isn't available on your plan. Pick another in settings."; bad_output "The artist's reply couldn't be read."; interrupted "The turn was interrupted."; aborted "The session was closed."; internal "Something went wrong in the helper."; helper_down "The local helper isn't running. Start the studio with `npm run studio`.".
  `mapSdkError`: classify by the error/result shapes recorded in the spike notes; fallback heuristics on message text: /log ?in|auth|credential/i → not_logged_in; /rate|usage limit|quota|429/i → usage_limit (parse a reset time if present: ISO timestamp or "resets at …" → epoch ms); /ECONN|ENOTFOUND|network|fetch failed/i → network; /model/i + /not (found|available)/i → model_unavailable; abort → aborted; else internal.

- [ ] **Step 1: Write failing tests**
  - SSE: `sendEvent` output string exact; `readSse` over a stream made from the concatenation of three events split at **every** byte boundary yields the three events with parsed JSON; heartbeat comments ignored.
  - Extractor: input `{"stage":"compose","thought":"Too smooth. \"Dreams\" aren\u2019t\nsmooth.","ops":[]}` pushed (a) whole, (b) one char at a time, (c) split at every index into two pushes — concatenated output always equals `Too smooth. "Dreams" aren’t\nsmooth.`; a `"thought"` key nested inside `ops` params is ignored if a top-level one came first; no thought key → returns "" and `done` false.
  - Origin: allowed/denied matrix including `http://evil.com`, missing both headers (deny), wrong port (deny).
  - Errors: each regex class maps correctly; `"Usage limit reached. Resets at 2026-12-18T20:40:00Z"` → `usage_limit` with `resetsAt` = that epoch.
- [ ] **Step 2: Run** `npx vitest run tests/helper` — Expected: FAIL.
- [ ] **Step 3: Implement** the five files.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(helper): sse, thought extractor, origin guard, error mapping`

**Completion criteria:** tests pass; no SDK import in these files.
