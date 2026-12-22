# P6-T2 — Studio idle form, header, stage meter, canvas

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md), [design phase 6](../specs/autonomous-pixel-artist-design-phase-6-studio-ui.md) §2, and spec §7 (layout sketch).

**Goal:** The studio layout with its prompt form, the top bar (stage meter · round · time · usage · Stop) and the live canvas, driven by `DirectorEvent`s.

**Files:**
- Create: `src/ui/studio/studioView.ts`, `src/ui/studio/promptForm.ts`, `src/ui/studio/stageMeter.ts`, `src/ui/studio/header.ts`, `tests/ui/fixtures/directorEvents.ts` (a recorded-style sequence of `DirectorEvent`s for a 6-round piece, without bitmaps)
- Modify: `src/ui/shell.ts` (studio route → `studioView`), `src/ui/styles.css`
- Test: `tests/ui/stageMeter.test.ts`, `tests/ui/header.test.ts`, `tests/ui/promptForm.test.ts` (jsdom)

**Interfaces:**
- Consumes: `h`, `fmtTime`, `fmtPct` (P6-T1); `createCanvasView` (P1-T4); `DirectorEvent` (P4-T3); `GenerationSettings`.
- Produces:
  ```ts
  export function createStageMeter(): { el: HTMLElement; set(stage: Stage | null): void; finish(reason: string): void };   // marks backward moves with class "back" + label "↩ back to <stage>" for 3 s
  export function createHeader(onStop: () => void): { el: HTMLElement; update(p: Extract<DirectorEvent, { type: "progress" }>): void; setRunning(running: boolean): void };
  export function createPromptForm(o: { defaults: GenerationSettings; models: string[]; onSubmit(prompt: string, s: GenerationSettings): void }): { el: HTMLElement; setEnabled(b: boolean): void };
  export function mountStudio(root: HTMLElement, services: AppServices, opts?: { rerun?: string }): { dispose(): void };   // rerun → services.rerunSettings(id) then start immediately
  ```
  Header text format: `round 14/20 · 2:10 / 4:00 · usage ▮▮▯▯ 31%` from the progress event: round/`budgets.roundBudget`, `elapsedMs` (active) / `budgets.timeBudgetSec`, `usagePct` (usage bar: 4 cells, filled = ceil(pct/25), capped at 4). Stop button always visible while running; click calls `onStop` immediately (no confirm).
  Prompt form: textarea (placeholder: "Describe what you'd like the artist to paint…"), Paint button (disabled when prompt blank or helper not ready), collapsible "Settings for this piece" with the same controls as the settings screen plus seed field and 🎲 button; Ctrl/⌘+Enter submits.
  Studio layout (CSS grid): header row; canvas column (square, fits viewport height) + journal column (placeholder container `.journal`, filled in P6-T3); filmstrip row (`.filmstrip` placeholder).

- [ ] **Step 1: Write failing tests**
  - stage meter: `set("compose")` after `set("interpret")` → interpret segment `done`, compose `current`; `set("experiment")` then `set("compose")` → element has class `back` and label text `↩ back to compose`; `finish("The piece reads clearly")` → all segments done and reason shown.
  - header: progress event (round 14, budget 20, elapsed 130 000, time 240, usagePct 31) → exact text above; 0 % → `▯▯▯▯ 0%`; 100 % → `▮▮▮▮ 100%`.
  - prompt form: blank prompt → button disabled; typing enables; submit passes trimmed prompt and settings with the chosen seed; 🎲 changes the seed field.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**; `mountStudio` wires: form submit → `services.newDirector().start(...)`; `canvas` events → canvas view; `progress` → header + meter; `stage` journal entries → meter; Stop → `handle.stop()`; on `ended` re-enable the form.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): studio layout with prompt form, stage meter, header and live canvas`

**Completion criteria:** tests pass.
