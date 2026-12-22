# P4-T1 — Stores, budgets, turn schema, validation

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [overview](../specs/autonomous-pixel-artist-design-phase-0-overview.md) §4 & §6, and [design phase 4](../specs/autonomous-pixel-artist-design-phase-4-director.md) §1 & §5.

**Goal:** The Director's building blocks that hold rules, not flow: store interfaces, the one usage formula and budget clock, the JSON schema sent to Claude, and turn validation.

**Files:**
- Create: `src/director/stores.ts`, `src/director/budgets.ts`, `src/director/schema.ts`, `src/director/validate.ts`
- Test: `tests/director/budgets.test.ts`, `tests/director/validate.test.ts`, `tests/director/schema.test.ts`, `tests/director/stores.test.ts`

**Interfaces:**
- Consumes: types; `Clock`, `FakeClock` (P1-T5); `listOps` (P2-T1) — only names and param schemas.
- Produces:
  ```ts
  // stores.ts — PieceStore / MemoryStore exactly as design phase 4 §1, plus:
  export const EMPTY_MEMORY: MemorySnapshot;                 // {version:0, notes:"", techniques:[], pieceCount:0}
  export class InMemoryPieceStore implements PieceStore { readonly blobs: Map<string, Blob>; readonly records: Map<string, PieceRecord> }
  export class InMemoryMemoryStore implements MemoryStore { constructor(initial?: MemorySnapshot) }
  // budgets.ts
  export function weightedUsage(u: Usage): number;           // input + output + 0.1*cacheRead + 1.25*cacheWrite
  export function addUsage(a: Usage, b: Partial<Usage>): Usage;
  export const ZERO_USAGE: Usage;
  export class Budgets {
    constructor(s: Pick<GenerationSettings, "timeBudgetSec" | "roundBudget" | "usageBudgetTokens">, clock: Clock);
    start(): void; pause(): void; resume(): void;
    activeMs(): number;                                      // excludes paused spans
    roundsUsed: number; usage: Usage;
    completeRound(): void; add(u: Partial<Usage>): void;
    usagePct(): number;                                      // weighted / budget * 100
    timeLeftMs(): number;                                    // min(timeBudgetSec,300)*1000 - activeMs
    isFinal(): boolean;                                      // timeLeft ≤ 30 000 || roundsLeft ≤ 1 || usagePct ≥ 85
    hardStop(): EndReason | null;                            // "time" if timeLeft ≤ 0; "rounds" if roundsUsed ≥ roundBudget; "usage" if usagePct ≥ 100; else null
  }
  // schema.ts
  export const ARTIST_TURN_SCHEMA: object;                   // JSON Schema draft 2020-12 for ArtistTurn; property order: stage, thought, palette, ops, ...
  // validate.ts
  export interface ValidationCtx { opNames: ReadonlySet<string>; techniques: readonly TechniqueDef[] }
  export interface ValidatedTurn { turn: ArtistTurn; skipped: string[] }
  export function validateTurn(raw: unknown, ctx: ValidationCtx): ValidatedTurn | { error: string };
  ```
  Schema details: `stage` enum of the five stages; `thought` string maxLength 240; `palette` array 2–8 of `^#[0-9a-fA-F]{6}$`; `ops` array maxItems 8 of `{op: string, region?: Region, params: object (additionalProperties true), opacity?: number 0..1, blend?: enum, seedOffset?: integer}`; `defineTechniques` ≤ 4; `retireTechniques` string[]; `requestLook` bool; `changeDirection` / `freshStart` `{reason: string ≤ 160}`; `finish {verdict {rating 1..5 integer, reason ≤ 240}}`. Required: `stage`, `thought`, `ops`.
  Validation (lenient, never throws): non-object → `{error:"not an object"}`; stage lower-cased, unknown → `{error:"bad stage"}`; thought coerced to string and truncated to 240; palette entries failing the hex regex dropped (palette dropped entirely if < 2 remain, skipped note); ops beyond 8 dropped (one skipped note); op name not in `opNames` and not `technique:<known>` → skipped `"unknown op: x"`; region with polygon points count outside 3–40 → skipped; any coordinate outside [-10,110] → clamped; technique defs: name must match `^[a-z][a-z0-9-]{0,31}$`, ≤ 8 steps, steps reference known ops/techniques, no self-reference → else skipped with reason; verdict rating rounded & clamped 1..5.

- [ ] **Step 1: Write failing tests**
  - budgets (FakeClock): `weightedUsage({input:1000,output:500,cacheRead:10000,cacheWrite:2000}) === 1000+500+1000+2500`; active time excludes paused span; `isFinal` true at 30 s left, at 1 round left, at 85 % usage; `hardStop` returns each reason; a 400 s `timeBudgetSec` is capped at 300 s.
  - validate: a valid full turn passes unchanged; each lenient rule above has one test with the expected `skipped` text; `technique:ember-bloom` accepted only when in `ctx.techniques`.
  - schema: `ARTIST_TURN_SCHEMA.properties` key order begins `["stage","thought"]`; `required` = `["stage","thought","ops"]`; serialised size < 4 000 chars.
  - stores: in-memory create → appendJournal → finalize → get returns merged record; memory commit/read round-trip.
- [ ] **Step 2: Run** `npx vitest run tests/director` — Expected: FAIL.
- [ ] **Step 3: Implement** the four files.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(director): stores, budgets, artist turn schema, validation`

**Completion criteria:** tests pass; `weightedUsage` is the only usage formula in `src/` (`grep -rn "cacheRead" src | grep "\*"` matches only `budgets.ts`).
