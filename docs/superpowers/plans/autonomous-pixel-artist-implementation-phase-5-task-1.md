# P5-T1 — IndexedDB PieceStore & MemoryStore

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) (Review Focus 3 & 5) and [design phase 5](../specs/autonomous-pixel-artist-design-phase-5-memory-gallery.md) §1–2, §5.

**Goal:** Pieces and the artist's memory survive reloads; interrupted pieces are recovered; storage failures are reported, not fatal.

**Files:**
- Create: `src/storage/pieces.ts`, `src/storage/memory.ts`
- Test: `tests/storage/pieces.test.ts`, `tests/storage/memory.test.ts`

**Interfaces:**
- Consumes: `openDb`, `Db`, `QuotaError` (P1-T6); `PieceStore`, `MemoryStore`, `EMPTY_MEMORY` (P4-T1).
- Produces:
  ```ts
  export interface PieceMeta { id: string; createdAt: number; prompt: string; verdict: Verdict | null; endedBy: EndReason; usage: Usage; durationMs: number; rounds: number; finalImageId: string | null; lastFrameId: string | null; isRerunOf?: string }
  export class IdbPieceStore implements PieceStore {
    constructor(db: Db);
    list(): Promise<PieceMeta[]>;                 // newest first, from pieceMeta only
    delete(id: string): Promise<void>;            // record + meta + blobs "piece/<id>/"
    getBlob(key: string): Promise<Blob | undefined>;
    recoverInterrupted(): Promise<number>;        // marks in_progress → error, appends notice "interrupted"; returns count
  }
  export class IdbMemoryStore implements MemoryStore { constructor(db: Db); reset(): Promise<MemorySnapshot> }
  export function onStorageError(cb: (e: Error) => void): () => void;   // QuotaError and other write failures are reported here and re-thrown
  ```
  `create`/`appendJournal`/`finalize` update `pieceMeta` too (`lastFrameId` = last frame entry id). `appendJournal` appends to the stored record (read-modify-write in one transaction). First successful `create` calls `navigator.storage?.persist?.()` once (ignore absence).
  `IdbMemoryStore.read()` → `EMPTY_MEMORY` when absent; `reset()` writes `{version: current.version + 1, notes: "", techniques: [], pieceCount: 0}`.

- [ ] **Step 1: Write failing tests** (`fake-indexeddb/auto`, unique db names)
  - lifecycle: create → appendJournal ×3 → putBlob frames → finalize → `get` returns all journal entries in order; `list` returns meta (no `journal` property) newest first.
  - delete removes record, meta and every `piece/<id>/` blob, keeps other pieces' blobs.
  - recovery: a record left `in_progress` → after `recoverInterrupted()` it is `error` with a last journal entry `notice` text `"interrupted"`; returns 1; finished pieces untouched.
  - quota: stub the db `put` to throw `QuotaError` → `appendJournal` rejects and the `onStorageError` callback receives the error.
  - 50 pieces with 200-entry journals → `list()` < 300 ms.
  - memory: read empty → `EMPTY_MEMORY`; commit/read round-trip; reset increments version and clears.
- [ ] **Step 2: Run** `npx vitest run tests/storage` — Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(storage): indexeddb piece and memory stores with recovery`

**Completion criteria:** tests pass.
