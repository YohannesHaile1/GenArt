# P6-T1 — App shell, router, styles, settings, helper status

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Also use frontend-design:frontend-design for the visual direction. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 6](../specs/autonomous-pixel-artist-design-phase-6-studio-ui.md) §1, §5.

**Goal:** The frame every screen lives in: a dark, quiet studio theme that lets the art read, hash routing, a settings screen and a helper-status indicator.

**Files:**
- Create: `src/ui/dom.ts`, `src/ui/router.ts`, `src/ui/styles.css`, `src/ui/shell.ts`, `src/ui/helperStatus.ts`, `src/ui/settingsView.ts`, `src/ui/format.ts`
- Modify: `src/ui/main.ts` (mount shell; remove P1/P2 demo code), `index.html` (link stylesheet, title "Pixel Artist")
- Test: `tests/ui/dom.test.ts`, `tests/ui/router.test.ts`, `tests/ui/format.test.ts`, `tests/ui/helperStatus.test.ts` (all `// @vitest-environment jsdom`)

**Interfaces:**
- Consumes: `HealthStatus`, `ArtistBackend` (P1-T5); `GenerationSettings`, `DEFAULT_SETTINGS` (types). Does **not** import `AppServices` (P5-T3 may not exist yet): views take the structural type `SettingsDeps` below; `AppServices` satisfies it.
- Produces:
  ```ts
  // dom.ts
  export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<Record<string, unknown>> & { class?: string; on?: Record<string, EventListener> }, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K];
  export function clear(el: Element): void;
  // router.ts
  export type Route = { name: "studio"; rerun?: string } | { name: "gallery" } | { name: "piece"; id: string } | { name: "memory" } | { name: "settings" };
  export function parseRoute(hash: string): Route;        // "" or unknown → studio; "#/studio?rerun=abc" → {name:"studio", rerun:"abc"}
  export function startRouter(onRoute: (r: Route) => void): () => void;
  export function go(r: Route): void;
  // format.ts
  export function fmtTime(ms: number): string;              // 130000 → "2:10"
  export function fmtPct(p: number): string;                // 31.4 → "31%"
  export function fmtTokens(n: number): string;             // 152340 → "152k"
  export function describeRegion(r: Region | undefined): string;  // "whole canvas" | "lower third" | "upper half" | "left side" | "around (40, 60)" | "outlined shape" | "ellipse around (50, 50)"
  // helperStatus.ts
  export function mountHelperStatus(el: HTMLElement, backend: Pick<ArtistBackend, "health">, opts?: { intervalMs?: number /*15000*/ }): { refresh(): Promise<HealthStatus>; dispose(): void };
  // settingsView.ts
  export interface SettingsDeps { settings: { load(): Promise<GenerationSettings>; save(s: Omit<GenerationSettings, "seed">): Promise<void> }; backend: Pick<ArtistBackend, "health"> }
  export function renderSettings(root: HTMLElement, deps: SettingsDeps): void;
  ```
  `describeRegion` rules for `rect`: y ≥ 60 & h ≤ 40 → "lower third"; y + h ≤ 40 → "upper third"; full width & h ≈ 50 (±5) at top/bottom → "upper half"/"lower half"; x + w ≤ 50 → "left side"; x ≥ 50 → "right side"; else "around (cx, cy)". Polygon → "outlined shape"; ellipse → "ellipse around (cx, cy)".
  Helper status: dot + label — green "Ready" (`ok && loggedIn`), amber "Not logged in" (with the `not_logged_in` message as tooltip), red "Helper not running" (`!ok`).
  Shell: top nav (Studio · Gallery · Memory · Settings) + helper status at right + `<main>`. Theme via CSS variables: near-black background, muted text, one accent; journal monospace; system UI font elsewhere.
  Settings screen: form for default `GenerationSettings` (time 180–300 s slider in 30 s steps shown as minutes, rounds 5–40, usage budget 50k–400k, canvas 256/512, export 512/1024, snapshot interval 2–10, model select from `health().models`, effort low/medium/high), Save; helper details (`/api/health` JSON pretty, login instructions); storage estimate from `navigator.storage.estimate()` shown as "Using 12 MB of 2 GB".

- [ ] **Step 1: Write failing tests** — `h` sets attributes, class, listeners, children (skipping falsy); `parseRoute` for every route incl. `#/piece/abc`; `format` functions table-driven per rules above; helper status renders the three states from stubbed `health()` results.
- [ ] **Step 2: Run** `npx vitest run tests/ui` — Expected: FAIL.
- [ ] **Step 3: Implement** the files; studio/gallery/memory routes render placeholders ("Coming in P6-T2/T4").
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Manual check** `npm run studio` — nav works, settings saves and reloads, helper status green.
- [ ] **Step 6: Commit** `feat(ui): app shell, router, theme, settings and helper status`

**Completion criteria:** tests pass; manual check done.
