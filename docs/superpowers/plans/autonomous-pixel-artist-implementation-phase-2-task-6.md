# P2-T6 — Technique expansion & high-cost cap

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 2](../specs/autonomous-pixel-artist-design-phase-2-painting-engine.md) §4.

**Goal:** Artist-invented techniques (`technique:<name>`) expand into concrete op calls, safely bounded; at most 3 high-cost ops run per round.

**Files:**
- Create: `src/engine/techniques.ts`
- Modify: `src/engine/core.ts` (`runOps`: expand calls, then apply the high-cost cap, then execute; map results back so each **original** call index gets one `OpResult` — a technique call is ok if all its expanded steps are ok, otherwise `ok:false` with the first step error prefixed `"<op>: "`)
- Test: `tests/engine/techniques.test.ts`, extend `tests/engine/core.test.ts`

**Interfaces:**
- Consumes: `TechniqueDef`, `TechniqueStep`, `OpCall`, `Region`, `getOp` (P2-T1).
- Produces:
  ```ts
  export interface Expanded { calls: OpCall[]; error?: string }
  export function expandCall(call: OpCall, library: TechniqueDef[], opts?: { maxDepth?: 3; maxOps?: 16 }): Expanded;
  export function regionBounds(r: Region | undefined): Rect;        // canvas units; "all" → {0,0,100,100}
  export const MAX_HIGH_COST_PER_ROUND = 3;
  ```
  Rules: `call.params` supply technique param values by name (missing → step keeps literal default of the step's op); any step param value (or `opacity`) that is a string `"$name"` is substituted (unknown `$name` → removed so the op default applies); step region `"$region"` → caller's region; `{relative: Rect}` → mapped into caller region bounds (`x' = b.x + r.x/100*b.w`, etc.) as a `rect` region; absent step region → caller's region. `seedOffset` of expanded step = `(call.seedOffset ?? 0) * 31 + stepIndex`. Nested `technique:` steps recurse; depth > 3, self/mutual recursion, or > 16 total ops → `{calls: [], error}` with messages `"technique too deep"`, `"technique cycle: a→b→a"`, `"technique expands to too many ops"`. Unknown technique → `"unknown technique: x"`.

- [ ] **Step 1: Write failing tests** (`techniques.test.ts`)
  - substitution: technique `ember-bloom` params `["color","intensity"]`, steps `[{op:"radial_light", region:"$region", params:{color:"$color", intensity:"$intensity"}}, {op:"glow", params:{intensity:"$intensity"}}]`; call `{op:"technique:ember-bloom", region:{kind:"rect",rect:{x:10,y:10,w:20,h:20}}, params:{color:"#ff8800", intensity:0.7}}` → 2 calls with substituted values and the caller's region on both.
  - relative region `{relative:{x:50,y:0,w:50,h:100}}` inside caller rect {x:10,y:10,w:20,h:20} → rect {x:20,y:10,w:10,h:20}.
  - nested depth 3 ok; depth 4 → "technique too deep"; a→b→a → cycle error; 3 nested techniques each with 6 steps → "too many ops".
  - `core.test.ts`: round with 5 `glow` calls (high) → first 3 executed ok, 4th and 5th `ok:false, error:"deferred: too many high-cost ops this round"`; a technique call expanding to 2 high ops counts 2 toward the cap; results length equals original calls length.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `techniques.ts` and the `core.ts` changes.
- [ ] **Step 4: Run** `npx vitest run tests/engine` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): technique expansion and per-round high-cost cap`

**Completion criteria:** tests pass.
