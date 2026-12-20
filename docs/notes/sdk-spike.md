# Agent SDK spike findings (P3-T1)

Run on 2026-12-20 with `@anthropic-ai/claude-agent-sdk@0.3.353` (bundled native binary from `@anthropic-ai/claude-agent-sdk-win32-x64`), Windows, owner's Claude Pro login, all `ANTHROPIC_*` env vars stripped from `env`. Script: `helper/spike.ts` (`npm run spike`; `npm run spike -- --mcp-check` is the second, 2-turn follow-up). Total live cost about 9 small turns.

## Executable and auth
- No `claude` on PATH is needed. The SDK resolves its own binary from the optional platform package (`@anthropic-ai/claude-agent-sdk-<platform>/claude[.exe]`, installed automatically by npm). `pathToClaudeCodeExecutable` is only needed for `bun --compile` bundles (see SDK README). No API key needed; the stored subscription login is found by the SDK itself.

## Findings table

| # | Question | Finding | Exact code/option names | Status |
|---|---|---|---|---|
| 1 | Streaming-input multi-turn in one `query()` | Works. `prompt` is an `AsyncIterable<SDKUserMessage>`; each pushed user message yields its own `result` message. 6 turns ran on one query. | `query({ prompt: asyncIterable, options })`; message `{ type:"user", parent_tool_use_id:null, message:{ role:"user", content:[{type:"text",text}] } }` | ✅ |
| 2 | Base64 JPEG image block in streamed user message | Accepted; 64x64 solid red JPEG, "what color is this image?" answered `"Red"`. | content block `{ type:"image", source:{ type:"base64", media_type:"image/jpeg", data } }` alongside a text block | ✅ |
| 3 | `json_schema` with all built-in tools disabled | Works. `tools: []` removes every built-in tool; the only tool left is the synthetic `StructuredOutput`. The model's answer arrives as `result.structured_output` (parsed object) and `result.result` (same JSON as string); also as a `tool_use` block named `StructuredOutput` in the `assistant` message. CAVEAT: with only `settingSources: []`, from turn 2 onward the account's claude.ai connector MCP tools (`mcp__claude_ai_*`) appear in `init.tools`. Add `strictMcpConfig: true, mcpServers: {}` and the tool list stays `["StructuredOutput"]` on both turns of a 2-turn run (verified over 2 turns only). | `tools: []`, `outputFormat: { type:"json_schema", schema }`, `strictMcpConfig: true`, `mcpServers: {}`; read `msg.structured_output` | ✅ |
| 4 | Partial delta kind carrying JSON | `input_json_delta` (the JSON is streamed as the `StructuredOutput` tool input, not `text_delta`). With `includePartialMessages: true`, messages `type:"stream_event"`, `event.type:"content_block_delta"`, `event.delta.type:"input_json_delta"`, field `partial_json`. Sample: `{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"say\": \"h"}}`, then `"i"`, `"\", \"ops\": [{"`, `"\"kind\":\"rect\",\""`. First delta of a block has `partial_json:""`. Concatenate `partial_json` to rebuild the object. | `includePartialMessages: true` | ✅ |
| 5 | Interrupt mid-turn, then another turn | `await query.interrupt()` returns `{ still_queued: [] }` in ~2 ms. The interrupted turn ends with a `result` of `subtype:"error_during_execution"`, `is_error:true`, no `structured_output`, zeroed `usage`. A following user message on the same query succeeded normally (`subtype:"success"`). | `query.interrupt()` | ✅ |
| 6 | Usage fields; rate-limit events | `result.usage`: `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` (plus `cache_creation.ephemeral_{5m,1h}_input_tokens`, `iterations[]`, `service_tier`). Also `result.total_cost_usd`, `result.modelUsage` (camelCase per model: `inputTokens`, `outputTokens`, `cacheReadInputTokens`, `cacheCreationInputTokens`, `costUSD`). Rate limits arrive as a separate stream message `type:"rate_limit_event"` with `rate_limit_info: { status: "allowed"\|"allowed_warning"\|"rejected", rateLimitType ("five_hour"\|"seven_day"...), resetsAt (unix s), utilization, overageStatus, unifiedWindows:{five_hour:{utilization,resetsAt,status},seven_day:{...}} }`. Observed: five_hour utilization 0.37, seven_day 0.30, status allowed. A hard limit was not triggered (not testable cheaply), so the exact rejected-turn shape is unverified; expect `status:"rejected"` there and/or an `is_error` result. | `msg.usage.*`, `msg.type === "rate_limit_event"` | ✅ (rejected shape ⚠️ unverified) |
| 7 | Auth without API key; detect mode without a model call; list models | Subscription works with `ANTHROPIC_API_KEY` (and every other `ANTHROPIC_*` var) removed from `env` (init `apiKeySource: "none"`). No-model-call calls on the Query object work before any user message is pushed: `await q.accountInfo()` gives `{ email, organization, subscriptionType:"Claude Pro", apiProvider:"firstParty" }` (no `apiKeySource`/`tokenSource` when logged in via OAuth subscription); `await q.supportedModels()` gives `ModelInfo[]` with `value` in `default, opus, sonnet, fable, haiku, claude-fable-5-1, claude-haiku-4-5-20251001, claude-sonnet-5, claude-opus-5, claude-fable-5, claude-opus-4-8, ...`; `await q.initializationResult()` also carries `models` and `account`. Note `claude-sonnet-5-5` works as a model id although it is not in that list. A logged-out state was not tested (would need changing the login). | `q.accountInfo()`, `q.supportedModels()`, `q.initializationResult()`, `env` = copy of `process.env` minus all `ANTHROPIC_*` (note `env` REPLACES the child env, so spread `process.env`) | ✅ |
| 8 | Option names | See list below. | | ✅ |
| 9 | Latency, minimal JSON turn, `claude-sonnet-5-5`, low effort | Warm process (control calls already done): 1412 ms (T1, complex schema, cold cache), 1159 ms, 1285 ms; later runs 1037 ms, 795 ms. Roughly 1 s per turn. | | ✅ |
| 10 | ArtistTurn-like schema accepted | Accepted without rejection: `oneOf` of two object variants (discriminated by `kind` enum), open `params` (`additionalProperties: true`), `maxLength`, `minimum/maximum` on integers, `minItems/maxItems`, `enum`, `required`, `additionalProperties:false`. The model produced a valid object. No keyword needed removing. Enforcement of each keyword was not stress-tested; the Director should still re-validate. | | ✅ |
| 11 | `usage` per turn or cumulative | `result.usage` is PER TURN (turn 2 `cache_read_input_tokens` 2099 equals turn 1's cache creation; each turn only shows its own `input_tokens` 2-4, `output_tokens` ~74-104). But `result.total_cost_usd` and `result.modelUsage` are CUMULATIVE across the query (cost 0.0096 -> 0.0271 -> 0.0288 -> 0.0306 ...; `modelUsage` token counts grow). Adapter: use `usage` as-is per turn; if cost per turn is wanted, subtract the previous `total_cost_usd`. | | ✅ |

## Resume / session behaviour
- `resume: "<unknown uuid>"` with `persistSession:false`: no model call, the `result` has `subtype:"error_during_execution"`, `is_error:true`, `num_turns:0`, zero cost, and the async iterator then throws `Error: Claude Code returned an error result: No conversation found with session ID: <id>` (the "404" equivalent). Real resume of a stored session was not tested (sessions are not persisted with `persistSession:false`); the adapter should catch this error and start a fresh query.

## Exact option names that worked (check 8)
```ts
query({ prompt: asyncIterable, options: {
  model: "claude-sonnet-5-5",
  effort: "low",                      // 'low'|'medium'|'high'|'xhigh'|'max' (or number)
  systemPrompt: "plain string",       // a plain string REPLACES the Claude Code system prompt
  settingSources: [],                 // no user/project/local settings, CLAUDE.md etc.
  persistSession: false,
  tools: [],                          // disables all built-in tools (StructuredOutput remains)
  strictMcpConfig: true, mcpServers: {},  // keeps claude.ai connector tools out
  includePartialMessages: true,
  outputFormat: { type: "json_schema", schema },
  env,                                // process.env minus every ANTHROPIC_* var (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ...)
}})
```
Other facts: init message `system/init` has `model`, `tools`, `apiKeySource`. Each query also made one tiny `claude-haiku-5-5` call (~1.2k input tokens, shown in `modelUsage`; presumably session-title/housekeeping) that is included in `total_cost_usd`.

## Implications for P3-T2/T3
- Spawn needs no `claude` install and no API key; do strip every `ANTHROPIC_*` auth variable (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, ...) from a full copy of `process.env`, e.g. `!k.startsWith("ANTHROPIC_")`.
- Always pass `tools: []` AND `strictMcpConfig: true, mcpServers: {}`, otherwise connector tools leak into the model's context from the second turn onward (extra tokens, possible tool calls).
- Read the structured object from `result.structured_output`; for live streaming, accumulate `input_json_delta.partial_json` from `stream_event` messages (not `text_delta`).
- Treat `result.subtype === "error_during_execution"` after `interrupt()` as expected cancellation, not a failure; the query stays usable.
- Per-turn tokens come from `result.usage`; cost and `modelUsage` are cumulative, so emit deltas for those.
- Handle `rate_limit_event` messages (surface `utilization`/`status`), and catch the "No conversation found" error on `resume`.
- Detect login without a model call using `accountInfo()` / `initializationResult()` right after creating the query; `apiProvider === "firstParty"` and `subscriptionType` present means subscription login.
