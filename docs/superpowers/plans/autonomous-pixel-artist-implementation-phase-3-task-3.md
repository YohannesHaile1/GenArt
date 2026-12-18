# P3-T3 — Session manager & Vite plugin endpoints

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 3](../specs/autonomous-pixel-artist-design-phase-3-local-helper.md) §1–3, and **`docs/notes/sdk-spike.md`** (authoritative for SDK option names and message shapes).

**Goal:** `npm run studio` serves `/api/health|session|turn|interrupt|stop`, backed by one Agent SDK `query()` per session, using the owner's subscription.

**Files:**
- Create: `helper/session.ts`, `helper/plugin.ts`, `helper/sdkAdapter.ts` (the only file importing the SDK)
- Modify: `vite.config.ts` (add `artistHelper()`)
- Test: `tests/helper/session.test.ts`, `tests/helper/plugin.test.ts`

**Interfaces:**
- Consumes: P3-T2 utilities; spike findings.
- Produces:
  ```ts
  // helper/sdkAdapter.ts — thin seam so session logic is testable with a fake
  export interface SdkQuery { push(msg: UserMsg): void; interrupt(): Promise<void>; close(): void; messages: AsyncIterable<SdkEvent> }
  export type UserMsg = { text: string; imageJpegBase64?: string };
  export type SdkEvent =
    | { kind: "delta"; text: string }                                    // text_delta or input_json_delta payload
    | { kind: "result"; structured: unknown; usage: Usage }
    | { kind: "error"; error: unknown };
  export interface SdkFactory { open(o: { model: string; effort: Effort; systemPrompt: string; schema: object }): SdkQuery;
                                health(): Promise<{ loggedIn: boolean; authMode: HealthStatus["authMode"]; models: string[]; sdkVersion: string; detail?: string }> }
  export function createRealSdkFactory(): SdkFactory;   // strips ANTHROPIC_API_KEY from child env; settingSources []; persistSession false; tools disabled; includePartialMessages true
  // helper/session.ts
  export class SessionManager {
    constructor(factory: SdkFactory, opts?: { idleMs?: number /*6 h = 21600000, so sessions survive a usage-limit pause*/; now?: () => number });
    open(o): string;                                          // sessionId (crypto.randomUUID)
    turn(id: string, msg: UserMsg, onDelta: (thoughtChars: string) => void): Promise<{ turn: unknown; usage: Usage }>;  // rejects { code, message, resetsAt? }
    interrupt(id: string): Promise<void>;
    stop(id: string): void;
    sweepIdle(): void;
  }
  // helper/plugin.ts
  export function artistHelper(opts?: { factory?: SdkFactory }): import("vite").Plugin;
  ```
  Only one turn may be in flight per session (second concurrent `turn` → rejects `internal: "turn already in progress"`). `turn` feeds delta text into a fresh `ThoughtExtractor` and forwards decoded thought chars. Health is cached 60 s and **never sends a prompt**.
  HTTP: JSON bodies ≤ 2 MB (413 otherwise); origin check via `isAllowedRequest` using the port the server **actually bound** (`server.httpServer.address().port`, tests use port 0) (403); unknown session 404; `/api/turn` streams SSE `thought_delta {text}` → `turn {turn, usage}` | `error {code, message, resetsAt?}`, heartbeat every 10 s; client disconnect detected with `res.on("close", () => { if (!res.writableEnded) interrupt() })` — **not** `req.on("close")`, which fires once the body is read. `usage` is per turn (adapter converts cumulative numbers to deltas if the spike found them cumulative).

- [ ] **Step 1: Write failing tests** (fake `SdkFactory` emitting scripted `SdkEvent`s)
  - session: open → turn yields thought deltas (assembled = thought) then resolves structured + usage; error event → rejects mapped code; interrupt rejects in-flight with `interrupted` and the next turn succeeds; concurrent turn rejected; `stop` closes the query; idle sweep closes sessions older than idleMs.
  - plugin (spin up `vite.createServer({ plugins:[artistHelper({factory: fake})], server:{port:0, host:"127.0.0.1"} })`, use `fetch`): health returns fake status; session → turn SSE stream contains `thought_delta` events then `turn`; bad origin → 403; oversize body → 413; aborting the fetch mid-stream triggers fake interrupt; `/api/stop` → 200 and subsequent turn → 404.
- [ ] **Step 2: Run** `npx vitest run tests/helper` — Expected: FAIL.
- [ ] **Step 3: Implement** `sdkAdapter.ts` per spike notes, `session.ts`, `plugin.ts` (`configureServer` middleware on `/api/`; `setInterval(sweepIdle, 60000)` cleared on server close); add plugin to `vite.config.ts`.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Manual check** `npm run studio`, then `curl http://127.0.0.1:5173/api/health` → `loggedIn: true`, `authMode: "subscription"`, no usage spent.
- [ ] **Step 6: Commit** `feat(helper): agent sdk session manager and vite plugin endpoints`

**Completion criteria:** tests pass; manual health check shows subscription auth.
