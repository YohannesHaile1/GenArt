# P6-T4 — Gallery, piece detail, memory view

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 6](../specs/autonomous-pixel-artist-design-phase-6-studio-ui.md) §3–4, spec §9–10.

**Goal:** Browse past pieces, read how each came together, export/rerun/delete, and read or reset the artist's memory.

**Files:**
- Create: `src/ui/galleryView.ts`, `src/ui/pieceView.ts`, `src/ui/memoryView.ts`
- Modify: `src/ui/shell.ts` (routes), `src/ui/styles.css`
- Test: `tests/ui/galleryView.test.ts`, `tests/ui/pieceView.test.ts`, `tests/ui/memoryView.test.ts` (jsdom + fake-indexeddb)

**Interfaces:**
- Consumes: `AppServices` (P5-T3: `pieces.list/get/getBlob/delete`, `memory.read/reset`, `exportPiece`, `rerunSettings`); `createJournalView({readOnly:true})`, `createFilmstrip`, `showLightbox` (P6-T3); `go` (P6-T1).
- Produces:
  ```ts
  export function renderGallery(root: HTMLElement, s: AppServices): Promise<void>;
  export function renderPiece(root: HTMLElement, s: AppServices, id: string): Promise<void>;
  export function renderMemory(root: HTMLElement, s: AppServices): Promise<void>;
  ```
  Gallery: grid of cards from `pieces.list()` only (never loads journals): thumbnail (`finalImageId` blob, else `lastFrameId`, else placeholder), prompt excerpt (≤ 80 chars + "…"), verdict stars or a "stopped"/"interrupted"/"ended early" badge, date, `fmtTokens` usage; empty state "No pieces yet — paint your first one." linking to studio.
  Piece detail: large final image; prompt; seed + settings summary; verdict + reason; duration & usage; filmstrip; full read-only journal; actions Export PNG (size from settings), Rerun (navigates to studio and starts with `rerunSettings`), Delete (confirm dialog "Delete this piece? This can't be undone.") → back to gallery. Unknown id → "Piece not found".
  Memory view: piece count, version, notes (pre-wrapped text, or "The artist hasn't written any notes yet."), technique library cards (name, description, params, steps as `op` names joined with " → "); **Reset memory** with confirm "The artist will forget everything it has learned. Continue?" → `memory.reset()` → re-render. No editing controls.

- [ ] **Step 1: Write failing tests**
  - gallery with 3 stored pieces (one stopped, one interrupted `error`, one rated 4) → 3 cards newest first with correct badges/stars; spy confirms `pieces.get` is never called; empty store → empty-state text.
  - piece detail renders prompt, seed, verdict, journal entries count equal to record's; Delete with `confirm` stubbed true → piece removed and route changes to gallery; stubbed false → nothing deleted; unknown id → "Piece not found".
  - memory view renders notes and techniques; reset with confirm true → shows empty-notes text and version incremented; no `<textarea>`/`contenteditable` present.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the three views and routes.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): gallery, piece detail and memory view`

**Completion criteria:** tests pass.
