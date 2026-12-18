# Design Phase 3 — Local Helper (Claude via subscription)

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: Phase 1

## Goal

The browser can open a Claude conversation for a piece, send it one round at a time (text + optional image), watch the artist's thought arrive as it's generated, receive a validated-shape `ArtistTurn` plus usage, and close it — all through the owner's Claude Code login, with no API key and nothing listening beyond localhost.

## 1. Hosting

- `helper/plugin.ts` exports a Vite plugin `artistHelper()` using `configureServer(server)` to mount middleware under `/api/`. Runs only in `vite dev` (`npm run studio`), which is how the owner runs the app.
- Vite dev server binds to `127.0.0.1` only (`server.host = "127.0.0.1"`). Middleware rejects requests whose `Origin`/`Host` isn't the dev server origin (blocks other sites from driving the helper).
- No state on disk; one in-memory map `sessionId → SessionHandle`. Idle sessions closed after 10 minutes.

## 2. Endpoints

| Method/Path | Body | Response |
|---|---|---|
| `GET /api/health` | — | `{ ok, sdkVersion, loggedIn: boolean, detail? }` — runs a tiny check once and caches 60 s |
| `POST /api/session` | `{ model, effort, systemPrompt, schema }` | `{ sessionId }` |
| `POST /api/turn` | `{ sessionId, text, imageJpegBase64? }` | **SSE stream**: `thought_delta` events, then one `turn` event `{ turn: unknown, usage: Usage }` or `error` event |
| `POST /api/stop` | `{ sessionId }` | `{ ok }` |

`turn` carries raw parsed JSON (`unknown`); the Director owns semantic validation.

## 3. Agent SDK session (`helper/session.ts`)

One `query()` per piece in **streaming-input mode**: the helper holds an async queue that yields `SDKUserMessage`s; each `/api/turn` pushes one message and reads output messages until the matching `result`.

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
    effort,                                           // default "low" (speed); tunable in settings
    maxTurns: 1 per user message (enforced by reading to result),
    abortController,
    env: { ...process.env },                          // keep PATH etc.; do NOT set ANTHROPIC_API_KEY
  },
});
```

- **Auth:** the SDK runs the bundled Claude Code binary, which uses the machine's Claude Code login. If `ANTHROPIC_API_KEY` is set in the environment the helper **removes it** from the child env so the subscription is used, and `/api/health` reports which auth mode is active.
- **Images:** user message content = `[ {type:"image", source:{type:"base64", media_type:"image/jpeg", data}}, {type:"text", text} ]`. If the SDK rejects image blocks in streaming input, fallback: write the JPEG to a temp file and enable only the `Read` tool restricted to the temp dir — documented as a fallback, not the plan.
- **Thought streaming:** the JSON schema orders `stage`, then `thought` first. The helper watches `stream_event` text deltas, runs an incremental extractor for the `"thought"` string value, and emits `thought_delta` SSE events. If structured-output mode doesn't stream partial JSON, the full thought is emitted once when the turn arrives and the UI's typewriter animation provides the "typing" feel (acceptable degradation).
- **Usage:** from each `result` message (`usage`: input, output, cache read, cache creation). If the result reports a rate-limit / usage-limit error, the SSE `error` event carries `{ code: "usage_limit", resetsAt? }`.
- **Errors mapped to codes:** `not_logged_in`, `usage_limit`, `network`, `model_unavailable`, `bad_output` (non-JSON), `aborted`, `internal`. Each has a human message for the UI.
- **Stop:** `abortController.abort()`, end the input queue, delete handle.

## 4. Browser client (`src/director/backend.ts`)

```ts
interface ArtistBackend {
  health(): Promise<HealthStatus>;
  open(opts: { model: string; effort: Effort; systemPrompt: string; schema: object }): Promise<SessionRef>;
  turn(s: SessionRef, msg: { text: string; image?: string },
       onThought: (delta: string) => void, signal: AbortSignal): Promise<{ turn: unknown; usage: Usage }>;
  close(s: SessionRef): Promise<void>;
}
```

- `HelperBackend` implements it with `fetch` + a small SSE reader over the response body stream.
- `FakeBackend` (tests + UI development) replays scripted turns with delays — the main way Phases 4 and 6 are tested without spending subscription usage.
- A future `ApiKeyBackend` would implement the same interface.

## 5. Prompt caching

The system prompt (artist identity, rules, operation catalog, schema guidance, memory) is identical for every round of a piece and is sent once at session start; the conversation grows by small round messages. The Claude Code harness caches the prefix automatically, so later rounds are mostly cache reads. Verify in Phase 7 by inspecting `cacheReadTokens`.

**Context growth control:** past look images are the largest items. The Director sends at most one image per look round; after ~12 rounds the conversation may be large. If a turn's input exceeds ~60 k tokens, the Director opens a **new session** seeded with a compact recap (concept, palette, techniques used, last summary, last look) — "context refresh". Documented here, implemented in Phase 4.

## Testing

- Unit: SSE writer/reader round-trip; thought extractor on chunked JSON (split at every byte position); error mapping; origin check.
- Integration (manual, opt-in, `npm run test:live`): open session, one text turn, one image turn, verify JSON + usage. Never runs in the default test suite.
- `FakeBackend` conforms to `ArtistBackend` (type test + behaviour test).
