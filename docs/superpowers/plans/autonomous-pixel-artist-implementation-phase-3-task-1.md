# P3-T1 — Agent SDK spike (live, first gate)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 3](../specs/autonomous-pixel-artist-design-phase-3-local-helper.md) §0 and §3.

**Goal:** Verify, against the installed `@anthropic-ai/claude-agent-sdk` and the owner's Claude Code login, every SDK behaviour the helper relies on — before building it. This spends a handful of small turns of the owner's subscription usage; that is expected and approved as part of the design.

**Files:**
- Create: `helper/spike.ts` (throwaway, kept for reference), `docs/notes/sdk-spike.md`
- Modify: `package.json` (add dependency `@anthropic-ai/claude-agent-sdk`, script `spike: "tsx helper/spike.ts"`)

**Interfaces:**
- Produces: `docs/notes/sdk-spike.md` with a findings table, which P3-T2/T3 read. Required rows (each: Question · Finding · Exact code/option names used · Status ✅/⚠️/❌):
  1. Streaming-input multi-turn in one `query()` (two user messages → two `result` messages).
  2. Base64 JPEG image block accepted in a streamed `SDKUserMessage` (send a 64×64 solid red JPEG; ask "what color is this?" → answer mentions red).
  3. `outputFormat: { type: "json_schema", schema }` with **all built-in tools disabled** — which option disables them (`tools: []`? `disallowedTools`?), and where the structured object appears (result field name, or tool_use input).
  4. Partial delta kind carrying the JSON while streaming with `includePartialMessages: true` (`text_delta` vs `input_json_delta`), with a captured sample.
  5. Interrupt mid-turn (method name on the query object), then another turn on the same query succeeds.
  6. Usage fields on `result` (exact names for input, output, cache read, cache creation) and any rate-limit/usage-limit message or event type.
  7. Auth: subscription used with `ANTHROPIC_API_KEY` removed from `env`; how to detect login/auth mode **without a model call**; how to list available models without a model call (or "not possible").
  8. Exact option names for effort, system prompt replacement, `settingSources: []`, `persistSession: false`, model.
  9. Latency: wall time of a minimal JSON turn with `claude-sonnet-5-5` at low effort (3 samples).
  10. Structured output accepts a schema shaped like the real `ArtistTurn` schema: `oneOf` region variants, an open `params` object (`additionalProperties: true`), `maxLength`, `minimum/maximum`, `minItems/maxItems`, enums. Record any keyword rejected and the workaround (e.g. drop the keyword; the Director re-validates anyway).
  11. Whether `result.usage` is per turn or cumulative across the query's turns (compare turn 1 and turn 2 numbers). If cumulative, the adapter must emit per-turn deltas.

- [ ] **Step 1:** `npm install @anthropic-ai/claude-agent-sdk` — Expected: installs; record the version.
- [ ] **Step 2:** Write `helper/spike.ts` running checks 1–11 sequentially with console output; build JPEG bytes for check 2 with a tiny hard-coded base64 string generated once (e.g. via any image tool, or construct from a minimal baseline JPEG).
- [ ] **Step 3: Run** `npm run spike` — Expected: each check prints PASS/FAIL with captured details. If a check fails, try the documented alternatives (e.g. `disallowedTools` list of all built-in tools; image via temp file + `Read` tool restricted to that dir) and record what works.
- [ ] **Step 4:** Write `docs/notes/sdk-spike.md` (table above + "Implications for P3-T2/T3" bullets).
- [ ] **Step 5:** If any finding contradicts [design phase 3](../specs/autonomous-pixel-artist-design-phase-3-local-helper.md) or plans P3-T2..T4, edit those documents to match reality in the same commit.
- [ ] **Step 6: Commit** `chore(helper): agent sdk spike and findings`

**Completion criteria:** all eleven rows filled with evidence; design/plans updated where needed. If checks 1, 3 or 7 are ❌ with no workaround, stop and report to the coordinator (product-level issue).
