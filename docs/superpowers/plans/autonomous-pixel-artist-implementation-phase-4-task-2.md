# P4-T2 — Prompts

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 4](../specs/autonomous-pixel-artist-design-phase-4-director.md) §2–3, and the product spec §3 (goals), §5 (anti-goals), §6 (process).

**Goal:** The words that make Claude behave like an independent, legible, painterly artist — stable bytes for caching, small per-round messages.

**Files:**
- Create: `src/director/prompts.ts`
- Test: `tests/director/prompts.test.ts`

**Interfaces:**
- Consumes: `listOps`, `OperationSpec` (P2-T1); `MemorySnapshot`, `TechniqueDef`, `OpResult`, `OpCall`, `Stage` (types).
- Produces:
  ```ts
  export function catalogLine(spec: OperationSpec): string;      // `name (family, cost): summary | key: type min–max =default; …`
  export function buildSystemPrompt(i: { prompt: string; memory: MemorySnapshot; ops: OperationSpec[] }): string;
  export interface RoundInfo { round: number; stage: Stage | null; timeLeftSec: number; roundsLeft: number; usagePct: number;
    lastCalls: OpCall[]; lastResults: OpResult[]; skipped: string[]; summaryText: string | null; look: boolean; isFinal: boolean; notes?: string[] }
  export function buildRoundMessage(r: RoundInfo): string;
  export function buildCatchUpMessage(c: { stages: Stage[]; palette: Color[]; lastThoughts: string[]; techniques: TechniqueDef[] }): string;
  // used by P4-T4 after a session is reopened; exact first line: "The conversation was restarted. Here is where the piece stands." then lines "Stages so far: …", "Palette: …", "Your last thoughts: …", "Techniques you defined: …"
  ```
  System prompt sections in this order with these headings: `# Who you are`, `# How you work`, `# Rules for every reply`, `# Coordinates`, `# Your operations`, `# Your techniques`, `# Notes to yourself from past pieces`, `# The request`. Content requirements (write the prose; these points must be present):
  - Who: independent painter on a pixel canvas through operations; every decision is yours; you may surprise; be honest about failure.
  - Legibility first: "A viewer must be able to understand what the piece depicts. Surreal and strange are welcome; pure abstraction is not." Build a readable scene/subject first, then give it character.
  - Painterly: soft edges, blending, glow, haze; never hard pixel-art edges.
  - The five stages with one line each (from spec §6.2); you may step back or skip; declare `changeDirection` when abandoning a concept; `freshStart` wipes the canvas (costly).
  - Budgets are reported each round; on `FINAL ROUND` you must `finish` with a verdict (rating 1 = failure … 5 = success, honest reason).
  - Reply rules: exactly one JSON object matching the schema; thought ≤ 2 sentences (≤ 240 chars), about what you see and intend; ≤ 8 ops; ≤ 3 high-cost ops; prefer a few strong moves; colors as `#rrggbb` or `p0`–`p7` (your palette).
  - Coordinates: integers 0–100, origin top-left; regions `all|rect|ellipse|polygon` with optional feather; subjects as `freeform` outlines of 8–24 points clockwise.
  - Operations: one `catalogLine` per op from `ops`, grouped "Structure" then "Expression".
  - Techniques: how to define (`defineTechniques`, `$param` placeholders, `"$region"`, `{relative: rect}`), use (`technique:<name>` with params), retire; usable from the next round; then the current library (name — description — params) or "(none yet)".
  - Notes: `memory.notes` or "(This is your first piece.)"; plus `You have painted N pieces.`
  - Request: the prompt verbatim between `<request>` and `</request>`.
  Round message format (exact layout; omit absent parts):
  ```text
  ROUND 7 · stage so far: compose · time left 182s · rounds left 13 · usage 31%
  RESULTS r6: 1 ok sky_gradient 6ms | 2 ok terrain_layer 22ms | 3 ERR freeform: needs ≥3 points
  SKIPPED: unknown op: sparkle
  CANVAS: <summaryText>
  LOOK: the current canvas is attached.
  FINAL ROUND: finish now with your verdict.
  ```
  Round 1 message: `ROUND 1 · time left …s · rounds left … · usage 0%\nThe canvas is empty (black). Interpret the request: choose a palette, state your intent, and start composing.`

- [ ] **Step 1: Write failing tests**
  - same inputs → byte-identical system prompt (call twice); contains every op name from `listOps()`; contains the request verbatim inside `<request>` tags; headings appear in the specified order; with empty memory contains "(This is your first piece.)"; estimated tokens (`length/4`) < 6 000.
  - system prompt contains no digits from `Date.now()` (no timestamps): build with two different fake times via `vi.setSystemTime` → identical.
  - `buildRoundMessage` produces the exact example text for the example inputs; round 1 text exact; `FINAL ROUND` line only when `isFinal`; `LOOK` line only when `look`.
  - `catalogLine(fill)` equals `fill (structure, low): <summary> | color: color =#000000`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `prompts.ts`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(director): system prompt, catalog and round messages`

**Completion criteria:** tests pass; prompt reviewed against spec §3/§5/§6 (each listed point present).
