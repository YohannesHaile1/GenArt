# Design Phase 5 — Artist Memory & Gallery Data

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: Phase 4

## Goal

Pieces persist; the artist remembers, reflects, condenses, and builds a technique library across pieces; reruns, export, and delete work. (Screens for these live in Phase 6.)

## 1. Piece store (`storage/pieces.ts`)

- `save(record)`, `get(id)`, `list()` (newest first, metadata only — journal excluded for speed via a separate `pieceMeta` projection stored alongside), `delete(id)` (also deletes its blobs).
- Blobs keyed `piece/<id>/final.png`, `piece/<id>/frame/<n>.jpg`. Frames ≤ ~8 kB each; a piece ≈ 30 frames + 1 PNG ≈ 300–500 kB.
- The record is written incrementally: created at start, journal flushed every round (so a crash or closed tab loses ≤ 1 round), finalised at end. On app load, pieces left `endedBy` undefined are marked `error` ("interrupted").

## 2. Memory store (`storage/memory.ts`)

- Single record `memory/current: MemorySnapshot` (overview §4) with `version`.
- `read()`, `reset()` (writes `{version: n+1, notes: "", techniques: [], pieceCount: 0}`), `applyTechniqueChanges(defs, retired)` (during a piece; buffered and committed at piece end, not mid-piece), `commit(next)`.
- Every `PieceRecord` stores the `memorySnapshot` it began with.
- **Reruns** load the snapshot from the original record and **never commit** (spec §10).

## 3. Reflection & condensation (`director/reflect.ts`)

After a finished (not stopped, not rerun) piece, on the same backend session (cheap: cached prefix):

1. **Reflection turn** — user message: "The piece is finished. Write your notes to yourself" + verdict + compact stats (ops used counts, stages visited, fresh starts, techniques used). Response schema:
   ```ts
   { reflection: string /* ≤ 600 chars */, keepTechniques: string[], retireTechniques: string[] }
   ```
2. **Condense** — the AI also returns `notes: string` (≤ 1,500 chars): its updated condensed self-knowledge, written by merging old notes + this reflection. One call does both (schema includes `notes`). Prompt instructs: keep durable preferences, habits to resist, open experiments; drop specifics of individual pieces after 3 pieces unless they changed its direction.
3. Commit new snapshot: `notes`, techniques (buffered changes ∩ keep − retire, cap 24), `pieceCount + 1`, `version + 1`.

If the reflection call fails (usage limit, error), the piece is still saved; memory gets only the technique changes, plus a notice in the journal. No retry loop.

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
