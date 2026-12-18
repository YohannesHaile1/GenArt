# Design Phase 6 — Studio UI

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: Phase 1 for component work (against a recorded `DirectorEvent` fixture); Phase 4 for live studio integration; Phase 5 for gallery/memory data.

## Goal

The owner types a prompt, presses Paint, and watches: canvas evolving, journal typing out, palette swatches, op cards, filmstrip growing, stage meter moving, time and usage counting — with a responsive interface. Plus gallery, memory, and settings screens.

## 1. Structure

Vanilla TS, no framework. `ui/dom.ts` provides `h(tag, props, ...children)` and tiny helpers. A hash router: `#/studio`, `#/gallery`, `#/piece/<id>`, `#/memory`, `#/settings`. One stylesheet, CSS variables for the dark studio theme (deep near-black backgrounds so the art reads), monospace for journal.

## 2. Studio view (`ui/studio/*`)

Layout as approved (spec §7): header bar (stage meter · round · time · usage · Stop), canvas left (square, fits viewport height), journal right (scrolling, auto-follow unless the user scrolled up — then a "jump to latest" pill), filmstrip bottom.

**Idle state:** prompt textarea, Paint button, collapsible "settings for this piece" (time 3–5 min slider, rounds, usage budget, canvas 256/512, export size 512/1024, snapshot interval, seed field with dice, model select populated from `/api/health` models, effort select), helper status dot (green ready / amber not logged in / red helper down with fix-it text).

**Painting state components:**
- `StageMeter` — 5 segments; current highlighted; completed filled; on backward move, the segment animates back and a small "↩ back to experiment" label shows for 3 s; full + reason text on finish.
- `Header` — `round 14/30 · 2:10 / 4:00 · usage ▮▮▯▯ 31%` and Stop (confirm-free, immediate).
- `CanvasView` — from Phase 1; draws the latest bitmap from Director `canvas` events.
- `Journal` — renders `JournalEntry` by kind:
  - thought: italic text; while `thought_delta`s arrive, a live line with a caret; when the full thought lands, the line finalises (if no deltas arrived, a typewriter animation at ~40 chars/s plays the text).
  - palette: row of swatches + "palette chosen/changed".
  - op: compact card `┃ terrain_layer · lower third · 0.8 · 22ms`, with region described in words via `describeRegion()` ("whole canvas", "lower third", "around (0.4, 0.6)"); failed ops styled muted with reason; technique uses show `✦ ember-bloom`.
  - stage: divider "→ Experiment" (or "↩ Experiment").
  - frame: small inline thumbnail marker.
  - direction_change: highlighted divider "⟲ changing direction — <reason>".
  - fresh_start / skipped / notice / look (eye icon) / finish (verdict stars + reason).
  - Virtualisation not needed (≤ ~400 entries); append-only DOM.
- `Filmstrip` — horizontal row of frame thumbnails (object URLs, revoked on unmount); clicking opens a lightbox at frame size with round + reason.
- **Paused overlay** — message, `resetsAt` time when known, Retry and End buttons.
- **Finished state** — verdict panel, buttons: Export PNG, Rerun (sibling), New piece, Open in gallery.

**Responsiveness:** journal/filmstrip updates batched per animation frame; no layout thrash (append only); canvas bitmap draw is O(1) per frame.

## 3. Gallery (`#/gallery`, `#/piece/<id>`)

- Grid of thumbnails (final image or last frame), with prompt excerpt, verdict stars or "stopped", date, usage.
- Piece detail: large final image, prompt, seed/settings, verdict + reason, duration & usage, full journal (read-only, same renderer), filmstrip, actions Export / Rerun / Delete (confirm).

## 4. Memory view (`#/memory`)

Read-only: notes text, technique library (name, description, step summary), piece count, version. **Reset memory** button with confirm ("The artist will forget everything it has learned"). No edit controls.

## 5. Settings (`#/settings`)

Default `GenerationSettings`, helper status details (`/api/health` output, how to log in: "run `claude` in a terminal and log in, then refresh"), storage usage estimate (`navigator.storage.estimate()`).

## Testing

- jsdom tests: Journal renders each entry kind; thought delta → final; auto-follow logic; StageMeter forward/backward/finish; Header formatting; describeRegion wording; router.
- Studio integration with `FakeBackend` + in-process engine: a full scripted piece produces expected DOM milestones.
- Manual smoke checklist (Phase 7) in a real browser.
