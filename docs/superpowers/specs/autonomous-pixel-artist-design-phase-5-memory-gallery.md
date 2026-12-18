# Design Phase 5 — Artist Memory & Gallery Data

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: Phase 4

## Goal

Pieces persist; the artist remembers, reflects, condenses, and builds a technique library across pieces; reruns, export, and delete work. (Screens for these live in Phase 6.)

## 1. Piece store (`storage/pieces.ts`)

- `save(record)`, `get(id)`, `list()` (newest first, metadata only — journal excluded for speed via a separate `pieceMeta` projection stored alongside), `delete(id)` (also deletes its blobs).
- Blobs keyed `piece/<id>/final.png`, `piece/<id>/frame/<n>.jpg`. Frames ≤ ~8 kB each; a piece ≈ 30 frames + 1 PNG ≈ 300–500 kB.
- Implements Phase 4's `PieceStore` interface on IndexedDB (plus `list`/`delete` for the gallery). The record is written incrementally: created at start with `endedBy: "in_progress"`, journal flushed every round (so a crash or closed tab loses ≤ 1 round), finalised at end. On app load, pieces still `in_progress` are marked `error` with a notice "interrupted".

## 2. Memory store (`storage/memory.ts`)

- Single record `memory/current: MemorySnapshot` (overview §4) with `version`.
- Implements Phase 4's `MemoryStore`: `read()`, `commit(next)`; plus `reset()` (writes `{version: n+1, notes: "", techniques: [], pieceCount: 0}`). Technique changes during a piece live only in the Director's piece-local library until reflection commits them.
- Every `PieceRecord` stores the `memorySnapshot` it began with.
- **Reruns** load the snapshot from the original record and **never commit** (spec §10).

## 3. Reflection & condensation (`director/reflect.ts`, the Phase 4 `ReflectFn`)

After an eligible piece (Phase 4 §6), in a **separate short backend session** opened with the identical system prompt (so the prefix is a cache hit) and the reflection schema:

1. **Reflection turn** — user message: "The piece is finished. Write your notes to yourself" + verdict + compact stats (ops used counts, stages visited, fresh starts, techniques used). Response schema:
   ```ts
   { reflection: string /* ≤ 600 chars */, keepTechniques: string[], retireTechniques: string[] }
   ```
2. **Condense** — the AI also returns `notes: string` (≤ 1,500 chars): its updated condensed self-knowledge, written by merging old notes + this reflection. One call does both (schema includes `notes`). Prompt instructs: keep durable preferences, habits to resist, open experiments; drop specifics of individual pieces after 3 pieces unless they changed its direction.
3. Commit new snapshot: `notes`; techniques = `(existing memory techniques ∪ piece-local definitions, piece versions win on name clash) − retired-during-piece − retireTechniques`, then cap 24 (drop least-recently-used first); `pieceCount + 1`; `version + 1`. `keepTechniques` is advisory (protects from the LRU cap).
4. Close the reflection session; return its usage.

If the reflection call fails (usage limit, error), the piece is still saved; memory gets only the technique merge (notes unchanged, `pieceCount + 1`), plus a notice in the journal. No retry loop.

Token cost: ~1 turn, output ≤ ~700 tokens.

## 4. Export & rerun

- **Export PNG:** engine (or a short-lived worker if no piece is active) loads the stored canvas-size PNG into an OffscreenCanvas, upscales to `exportSize` with high-quality smoothing, returns Blob → download `artist-<date>-<slug>.png`.
- **Rerun:** Director `start({ prompt, settings (same seed), rerunOf })`, memory from `original.memorySnapshot`.
- **Delete:** removes record + blobs.

## 5. Storage limits

- Request `navigator.storage.persist()` on first save.
- If a write fails with quota error → UI notice suggesting deleting old pieces. No automatic eviction.

## Testing (fake-indexeddb)

- Piece lifecycle: create → incremental journal flush → finalise → list → get → delete removes blobs.
- Interrupted piece recovery marks `error`.
- Memory: reset, commit increments version, technique cap & retire, rerun never commits.
- Reflection with `FakeBackend`: notes length enforcement (truncate), failure path keeps piece.
- Export: upscale produces correct dimensions (jsdom/OffscreenCanvas polyfill or worker test in browser via Phase 7 smoke).
