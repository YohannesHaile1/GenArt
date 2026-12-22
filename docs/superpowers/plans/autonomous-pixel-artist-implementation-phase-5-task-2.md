# P5-T2 — Reflection & memory merge

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 5](../specs/autonomous-pixel-artist-design-phase-5-memory-gallery.md) §3, and spec §10.

**Goal:** After each eligible piece the artist writes notes to itself and its technique library is merged, so a style can develop across pieces.

**Files:**
- Create: `src/director/reflect.ts`
- Test: `tests/director/reflect.test.ts`

**Interfaces:**
- Consumes: `ReflectFn`, `MemoryStore` (P4-T1/T3); `ArtistBackend` (P1-T5); `PieceRecord`, `TechniqueDef`, `MemorySnapshot` (types).
- Produces:
  ```ts
  export const REFLECTION_SCHEMA: object;   // { reflection: string ≤600, notes: string ≤1500, keepTechniques: string[], retireTechniques: string[] }, all required
  export function pieceStats(r: PieceRecord): string;   // one line: "ops: sky_gradient×2, freeform×3 … | stages: interpret→compose→experiment→refine | fresh starts 0 | direction changes 1 | techniques used: ember-bloom"
  export function mergeTechniques(memory: TechniqueDef[], piece: TechniqueDef[], retiredDuringPiece: string[], retire: string[], keep: string[], usedOrder: string[]): TechniqueDef[];
  export function createReflect(): ReflectFn;   // model/effort read from ctx.record.settings
  export function techniqueHistory(journal: JournalEntry[]): { retiredDuringPiece: string[]; usedOrder: string[] };  // from `technique` entries
  ```
  `createReflect` opens a **new** session with the same `systemPrompt` and `REFLECTION_SCHEMA`, sends:
  ```text
  The piece is finished. Your verdict: <rating>/5 — <reason>   (or "No verdict.")
  What happened: <pieceStats>
  Write your notes to yourself: a short reflection on this piece, and your updated notes (≤1500 chars) merging your previous notes with what you learned. Keep durable preferences, habits to resist, and experiments you want to try; drop details of single pieces unless they changed your direction. Say which techniques to keep and which to retire.
  ```
  then commits `{ version: v+1, notes: truncate(notes,1500), techniques: mergeTechniques(memory.techniques, ctx.pieceTechniques, retiredDuringPiece, retire, keep, usedOrder), pieceCount: n+1 }` (history from `techniqueHistory(record.journal)`), closes the session, returns `{ usage }`. On backend error: commit `{ notes unchanged, techniques merged with retire=[] keep=[], pieceCount+1, version+1 }`, close session, return `{ usage: null, error: message }`.
  `mergeTechniques`: union by name (piece version wins), minus `retiredDuringPiece` and `retire`; if > 24, drop names not in `keep`, least recently used first (`usedOrder` = names in order of last use, oldest first; never-used treated as oldest), then oldest of `keep` if still > 24.

- [ ] **Step 1: Write failing tests** (`FakeBackend`, `InMemoryMemoryStore`)
  - merge: union/override; retire removes; cap 24 with LRU + keep protection (30 techniques, keep 5 oldest → result 24 containing the 5).
  - reflect happy path: backend `calls` show a new `open` with identical systemPrompt and `REFLECTION_SCHEMA`; message contains verdict and stats; memory committed with new notes, `pieceCount+1`, `version+1`; returns usage; session closed.
  - notes 2 000 chars → stored truncated to 1 500.
  - backend error → techniques still merged, notes unchanged, returns `{usage:null, error}`, session closed.
  - `techniqueHistory` on a fixture journal returns retired names and use order.
  - `pieceStats` exact string for a fixture record.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `reflect.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(director): end-of-piece reflection and technique library merge`

**Completion criteria:** tests pass.
