# P5-T3 — Export & rerun services

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 5](../specs/autonomous-pixel-artist-design-phase-5-memory-gallery.md) §4.

**Goal:** Any saved piece can be exported as a smooth PNG at export size and rerun as a sibling.

**Files:**
- Create: `src/app/services.ts` (app-level composition used by the UI), `src/engine/upscale.ts` (browser only)
- Modify: `src/engine/worker.ts` (request `upscalePng { png: Blob; size: number }` → Blob), `src/engine/protocol.ts`
- Test: `tests/app/services.test.ts`

**Interfaces:**
- Consumes: `IdbPieceStore`, `IdbMemoryStore` (P5-T1); `Director` (P4); `createReflect` (P5-T2); `HelperBackend` (P3-T4); `WorkerEngineClient` (P1-T4).
- Produces:
  ```ts
  export interface AppServices {
    pieces: IdbPieceStore; memory: IdbMemoryStore; backend: ArtistBackend;
    newDirector(): Director;                                   // fresh WorkerEngineClient per piece; reflect = createReflect(settings)
    exportPiece(id: string, size: 512 | 1024): Promise<{ blob: Blob; filename: string }>;
    rerunSettings(id: string): Promise<{ prompt: string; settings: GenerationSettings; rerunOf: string }>;
    settings: { load(): Promise<GenerationSettings>; save(s: Omit<GenerationSettings, "seed">): Promise<void> };  // "settings" store key "defaults", falls back to DEFAULT_SETTINGS
  }
  export function createServices(deps?: Partial<{ db: Db; backend: ArtistBackend; engineFactory: () => EngineClient; upscale: (png: Blob, size: number) => Promise<Blob> }>): Promise<AppServices>;
  export function exportFilename(createdAt: number, prompt: string): string;   // "artist-YYYY-MM-DD-<slug>.png", slug = first 5 words, lowercase, [a-z0-9-], ≤ 40 chars
  export function triggerDownload(blob: Blob, filename: string): void;          // object URL + <a download>, revoke after click
  ```
  `upscale` default: a short-lived worker `upscalePng` request (createImageBitmap(png) → OffscreenCanvas(size) high-quality smoothing → PNG). `rerunSettings` returns the original settings including the same seed.

- [ ] **Step 1: Write failing tests** (fake-indexeddb; injected fake `upscale` that returns `new Blob([String(size)])`)
  - `exportFilename(Date.UTC(2026,11,18), "Create a surreal, dreamlike landscape with strange organic structures")` → `"artist-2026-12-18-create-a-surreal-dreamlike-landscape.png"`.
  - `exportPiece` reads `final.png` blob and calls `upscale(blob, 1024)`; missing final image → rejects `Error("This piece has no final image")`.
  - `rerunSettings` returns same prompt/settings/seed and `rerunOf` id.
  - `settings.load()` with nothing stored → `DEFAULT_SETTINGS` + a random uint32 seed; save then load round-trips (seed regenerated each load).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `services.ts`, `upscale.ts`, worker request.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): services composition, export and rerun`

**Completion criteria:** tests pass.
