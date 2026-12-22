# P6-T3 — Journal, filmstrip, overlays, live wiring

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 6](../specs/autonomous-pixel-artist-design-phase-6-studio-ui.md) §2 (Journal, Filmstrip, Paused overlay, Finished state), spec §7.

**Goal:** Watching the artist think: the journal types out live, operations appear as cards under the thought that motivated them, the filmstrip grows, pauses and endings are clear.

**Files:**
- Create: `src/ui/studio/journalView.ts`, `src/ui/studio/filmstrip.ts`, `src/ui/studio/lightbox.ts`, `src/ui/studio/pausedOverlay.ts`, `src/ui/studio/finishedPanel.ts`
- Modify: `src/ui/studio/studioView.ts` (wire), `src/ui/main.ts` (create real `AppServices`, run `pieces.recoverInterrupted()` on load), `src/ui/styles.css`
- Test: `tests/ui/journalView.test.ts`, `tests/ui/filmstrip.test.ts`, `tests/ui/studioFlow.test.ts` (jsdom)

**Interfaces:**
- Consumes: `JournalEntry`, `DirectorEvent`, `PieceHandle` (P4); `describeRegion`, `fmtTime`, `fmtTokens` (P6-T1); `AppServices` (P5-T3).
- Produces:
  ```ts
  export function createJournalView(o?: { typewriterCps?: number /*40*/; readOnly?: boolean }): { el: HTMLElement; add(e: JournalEntry): void; thoughtDelta(round: number, text: string): void; dispose(): void };
  export function createFilmstrip(onOpen: (blob: Blob, label: string) => void): { el: HTMLElement; add(frameId: string, blob: Blob, round: number, reason: FrameReason): void; dispose(): void };   // revokes object URLs on dispose
  export function showLightbox(blob: Blob, label: string): void;
  export function showPaused(root: HTMLElement, e: Extract<DirectorEvent, { type: "paused" }>, actions: { retry(): void; end(): void }): () => void;  // returns remove()
  export function showFinished(root: HTMLElement, r: PieceRecord, actions: { exportPng(): void; rerun(): void; newPiece(): void; openInGallery(): void }): () => void;
  ```
  Entry rendering (classes `j-<kind>`):
  - `thought`: live line `.j-live` with caret while deltas for that round arrive; when the `thought` entry lands it replaces the live line with final text; if no deltas arrived, the text types out at `typewriterCps` (instant when `readOnly`).
  - `palette`: swatch row + "palette chosen" (first) / "palette changed".
  - `op`: card `┃ <op> · <describeRegion(region)> · <opacity ?? 1> · <ms>ms`; `technique:<n>` shown as `✦ <n>`; failed → class `failed` + error text.
  - `stage`: divider `→ Compose`, or `↩ Compose` when moving backward.
  - `direction_change`: highlighted `⟲ changing direction — <reason>`; `fresh_start`: `✕ starting over — <reason>`.
  - `frame`: small inline thumbnail marker `▣ snapshot <n>` (thumbnail from the frame blob passed via filmstrip mapping).
  - `skipped`/`notice`: muted lines (notice level styles); `look`: `👁 looked at the canvas`; `finish`: stars `★★★★☆` + reason, or "stopped" / "ended: time" with no verdict.
  Auto-follow: journal scrolls to bottom on new content unless the user has scrolled up > 40 px; then a "jump to latest" pill appears; clicking it re-enables auto-follow. DOM updates batched per animation frame.
  Paused overlay text: message; `resetsAt` → "Resets at 3:40 pm" (local time); buttons Retry / End piece.
  Finished panel: verdict stars + reason (or "Stopped by you"), duration, usage, buttons Export PNG / Rerun / New piece / Open in gallery.

- [ ] **Step 1: Write failing tests** (jsdom lacks `URL.createObjectURL`/`revokeObjectURL`: stub both with `vi.fn()` in a shared `tests/ui/setup.ts` imported by UI tests)
  - journal: each entry kind renders its class and key text (table-driven from `tests/ui/fixtures/directorEvents.ts`); deltas then final thought → one `.j-thought` with full text and no `.j-live`; op card text for a `lower third` rect region exact; backward stage shows `↩`; auto-follow logic (simulate `scrollTop`) and pill.
  - filmstrip: add 3 frames → 3 thumbnails in order; click calls `onOpen` with the blob and label `"round 10 · interval"`; dispose revokes URLs (spy on `URL.revokeObjectURL`).
  - studio flow: with `services` built from `FakeBackend` + `InProcessEngineClient` (engineFactory) + fake-indexeddb, submitting a prompt runs a scripted 4-round piece to `ended`; DOM shows journal entries, ≥ 1 filmstrip frame and the finished panel; a scripted `usage_limit` shows the paused overlay and Retry continues.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the components and wiring.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Manual check** `npm run studio`, paint the spec's example prompt end-to-end with the real helper; verify live typing, cards, filmstrip, stage meter, Stop. Note observations in the commit body.
- [ ] **Step 6: Commit** `feat(ui): live journal, filmstrip, pause and finish overlays; end-to-end wiring`

**Completion criteria:** tests pass; one real piece painted end-to-end.
