# Design Phase 3 — Local Helper (Claude via subscription)

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: Phase 1

## Goal

The browser can open a Claude conversation for a piece, send it one round at a time (text + optional image), watch the artist's thought arrive as it's generated, receive a validated-shape `ArtistTurn` plus usage, and close it — all through the owner's Claude Code login, with no API key and nothing listening beyond localhost.

## 1. Hosting

- `helper/plugin.ts` exports a Vite plugin `artistHelper()` using `configureServer(server)` to mount middleware under `/api/`. Runs only in `vite dev` (`npm run studio`), which is how the owner runs the app.
- Vite dev server binds to `127.0.0.1` only (`server.host = "127.0.0.1"`). Middleware rejects requests whose `Origin`/`Host` isn't the dev server origin (blocks other sites from driving the helper).
- No state on disk; one in-memory map `sessionId → SessionHandle`. Idle sessions closed after 6 hours (so a usage-limit pause doesn't lose the session). If a session is gone anyway (helper restart), `/api/turn` returns 404 and the Director reopens a session with a catch-up message (Phase 4 §7).

## 2. Endpoints

| Method/Path | Body | Response |
|---|---|---|
| `GET /api/health` | — | `{ ok, sdkVersion, loggedIn: boolean, authMode, models: string[], detail? }` — **never sends a prompt** (no usage spent): login detected via the SDK's account/auth info if it exposes one without a model call, otherwise via the bundled Claude Code binary's auth-status command; models from the SDK's supported-models info if available, else a fixed list (`claude-sonnet-5-5`, `claude-opus-5-5`, `claude-haiku-5-5`). Cached 60 s. |
| `POST /api/session` | `{ model, effort, systemPrompt, schema }` | `{ sessionId }` — schema is fixed for the session's life |
| `POST /api/turn` | `{ sessionId, text, imageJpegBase64? }` | **SSE stream**: `thought_delta` events, heartbeat comments every 10 s, then one `turn` event `{ turn: unknown, usage: Usage }` or `error` event |
| `POST /api/interrupt` | `{ sessionId }` | `{ ok }` — cancels the in-flight turn only; session stays usable |
| `POST /api/stop` | `{ sessionId }` | `{ ok }` — ends the session |

SSE details: `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `X-Accel-Buffering: no`, `res.flushHeaders()`. If the browser drops the `/api/turn` request (`res.on("close")` while `!res.writableEnded`), the helper interrupts that turn.

Origin check: accept when `Origin` equals the dev-server origin, or when `Origin` is absent and `Host` is `127.0.0.1:<port>`/`localhost:<port>`; reject otherwise.

`turn` carries raw parsed JSON (`unknown`); the Director owns semantic validation.

## 3. Agent SDK session (`helper/session.ts`)

One `query()` per session in **streaming-input mode**: the helper holds an async queue that yields `SDKUserMessage`s; each `/api/turn` pushes one message and reads output messages until the matching `result`. A painting uses one session; reflection opens its own short session (same system prompt, reflection schema).

Options (verify exact names against the installed SDK at implementation time; record any deviation in the task notes):

```ts
query({
  prompt: inputQueue,                                 // AsyncIterable<SDKUserMessage>
  options: {
    model,                                            // default "claude-sonnet-5-5"
    systemPrompt,                                     // full custom prompt from Director (replaces Claude Code's)
    tools: [],                                        // no built-in tools; if [] isn't accepted, disallowedTools = all built-ins
    settingSources: [],                               // ignore ~/.claude and project settings, skills, CLAUDE.md
    persistSession: false,
    includePartialMessages: true,                     // to stream the thought
    outputFormat: { type: "json_schema", schema },    // ArtistTurn schema
    effort,                                           // default "low" (speed); tunable in settings — name verified in spike
    abortController,                                  // used ONLY by /api/stop
    // no maxTurns: it is cumulative per query and would end the session early
    env: { ...process.env },                          // keep PATH etc.; do NOT set ANTHROPIC_API_KEY
  },
});
```

- **Auth:** the SDK runs the bundled Claude Code binary, which uses the machine's Claude Code login. If `ANTHROPIC_API_KEY` is set in the environment the helper **removes it** from the child env so the subscription is used, and `/api/health` reports which auth mode is active.
- **Images:** user message content = `[ {type:"image", source:{type:"base64", media_type:"image/jpeg", data}}, {type:"text", text} ]`. If the SDK rejects image blocks in streaming input, fallback: write the JPEG to a temp file and enable only the `Read` tool restricted to the temp dir — documented as a fallback, not the plan.
- **Thought streaming:** the JSON schema orders `stage`, then `thought` first. The helper watches `stream_event`s and feeds **both** `text_delta` and `input_json_delta` payloads (structured output may be delivered as a tool call) to an incremental extractor for the `"thought"` string value, emitting `thought_delta` SSE events. If neither streams partial JSON, the full thought is emitted once when the turn arrives and the UI's typewriter animation provides the "typing" feel (acceptable degradation).
- **Interrupt:** `/api/interrupt` calls the SDK query's interrupt method (verified in spike). The partial assistant message is discarded by the Director (the round is recorded as `skipped: interrupted`); the next user message proceeds normally.
- **Usage:** from each `result` message (`usage`: input, output, cache read, cache creation). If the result reports a rate-limit / usage-limit error, the SSE `error` event carries `{ code: "usage_limit", resetsAt? }`.
- **Errors mapped to codes:** `not_logged_in`, `usage_limit`, `network`, `model_unavailable`, `bad_output` (non-JSON), `interrupted`, `aborted`, `internal`. Each has a human message for the UI.
- **Stop:** `abortController.abort()`, end the input queue, delete handle.

## 4. Browser client (`src/director/backend.ts`)

```ts
interface ArtistBackend {
  health(): Promise<HealthStatus>;
  open(opts: { model: string; effort: Effort; systemPrompt: string; schema: object }): Promise<SessionRef>;
  turn(s: SessionRef, msg: { text: string; image?: string },
       onThought: (delta: string) => void): Promise<{ turn: unknown; usage: Usage }>;
  interrupt(s: SessionRef): Promise<void>;     // cancels in-flight turn; pending turn() rejects with code "interrupted"
  close(s: SessionRef): Promise<void>;
}
```

- `HelperBackend` implements it with `fetch` + a small SSE reader over the response body stream.
- `FakeBackend` (defined in Phase 1) replays scripted turns with delays — the main way Phases 4 and 6 are tested without spending subscription usage.
- A future `ApiKeyBackend` would implement the same interface.

## 5. Prompt caching

The system prompt (artist identity, rules, operation catalog, schema guidance, memory) is identical for every round of a piece and is sent once at session start; the conversation grows by small round messages. The Claude Code harness caches the prefix automatically, so later rounds are mostly cache reads. Verify in Phase 7 by inspecting `cacheReadTokens`. The reflection session reuses the identical system prompt so it also hits the cache.

Context growth is small (look images ≈ 90 tokens; ~20 rounds) — no context-refresh mechanism in v1.

## 0. SDK spike — first gate

Before building the helper, a throwaway script (`helper/spike.ts`, run with `npx tsx`) verifies against the installed `@anthropic-ai/claude-agent-sdk` and the owner's login, and records findings in `docs/notes/sdk-spike.md`:
1. Streaming-input multi-turn: two user messages in one `query()`, two results.
2. Image block (base64 JPEG) accepted in a streamed user message.
3. `outputFormat` json_schema works with all built-in tools disabled; where the structured result appears (result field vs tool call).
4. Which delta kind carries the partial JSON (`text_delta` vs `input_json_delta`).
5. Interrupt mid-turn, then a further turn on the same query succeeds.
6. Usage fields present on results (input/output/cache read/cache creation) and auth mode (subscription, not API key).
7. Exact option names for effort, tools, settingSources; how to check login and list models without a model call.

The spike costs a handful of small turns of usage. Any deviation from this document is fixed in this doc and the Phase 3 plans before continuing.

## Acceptance

- Spike findings recorded; design updated where reality differs.
- `npm run studio` starts page + helper; `/api/health` reports logged-in status and models without spending usage.
- Live test (`npm run test:live`): session → text turn → image turn → interrupt → another turn → stop, with JSON + usage each time.
- Unit tests below pass.

## Testing

- Unit: SSE writer/reader round-trip (including heartbeats); thought extractor on chunked JSON (split at every byte position, both delta kinds); error mapping; origin check (with and without `Origin`); request-close triggers interrupt.
- Integration (manual, opt-in, `npm run test:live`): open session, one text turn, one image turn, verify JSON + usage. Never runs in the default test suite.
- `FakeBackend` conforms to `ArtistBackend` (type test + behaviour test).
