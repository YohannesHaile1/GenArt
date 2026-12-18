# P2-T7 — Canvas analysis, encoding, worker wiring

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 2](../specs/autonomous-pixel-artist-design-phase-2-painting-engine.md) §6–7.

**Goal:** The engine describes its canvas cheaply for the AI and produces display bitmaps, look JPEGs, filmstrip thumbnails and PNGs.

**Files:**
- Create: `src/engine/analysis.ts`
- Modify: `src/engine/encode.ts` (full `Encoder`), `src/engine/core.ts` (real `summary()`, previous 64² copy for `changedSinceLast`), `src/engine/worker.ts` (`snapshot`, `exportPng`), `src/director/inProcessEngineClient.ts` (`snapshot` keeps its JSON-blob stub)
- Test: `tests/engine/analysis.test.ts`

**Interfaces:**
- Consumes: `downsample` (P1-T3), OKLab (P1-T2), `CanvasSummary` (types).
- Produces:
  ```ts
  export function summarize(buf: PixelBuffer, prev64: Float32Array | null): { summary: CanvasSummary; cur64: Float32Array };
  export function describe(s: CanvasSummary): string;   // single line, ≤ 480 chars
  ```
  `describe` format (exact): `luma .32 contrast .21 | dom #1a2a6c 41% #ff5fb0 12% #7a2b8f 9% | busy TL .10 TR .02 BL .55 BR .31 | dark-left bright-top | empty 38% | changed .07` where busy quadrants average the 4×4 grid's quadrants, `dark-left`-style hints list up to two strongest luma imbalances (left/right, top/bottom with |Δ| > 0.15), and `changed` is omitted on the first summary.
  Encoder (`createBrowserEncoder()`): `bitmap` (synchronous) via a reused `ImageData` → reused `OffscreenCanvas(w,h)` `putImageData` → `transferToImageBitmap()`; `jpeg(b, size, q)` downsample (if size < width) then `convertToBlob({type:"image/jpeg", quality:q})`; `png(b, size)` draws the canvas-size image onto an OffscreenCanvas of `size` with `imageSmoothingEnabled=true, imageSmoothingQuality="high"` then `convertToBlob({type:"image/png"})`. Worker: `snapshot({size, format, quality})` → encoder; `exportPng({size})` → `png(buf, size)`.

- [ ] **Step 1: Write failing tests** (`analysis.test.ts`)
  - uniform `#808080`: `meanLuma` (defined as mean OKLab L) ≈ 0.60 (±0.02); contrast ≈ 0; `dominant[0].share` ≈ 1; `emptiness` = 1; all grid busy < 0.01.
  - left half black / right half white: `describe` contains `dark-left`; grid busy highest in the middle columns; `dominant` has 2 entries each ≈ 0.5.
  - `changedSinceLast`: summarize(A) then summarize(A, prev) → 0; then a changed image → > 0.
  - `describe` length ≤ 480 and omits `changed` on first call.
  - speed: summarize at 512² < 20 ms.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `analysis.ts` (on a 64² downsample: OKLab L mean/std; 16-bucket quantisation via 2-bit-per-axis OKLab binning → top 5 by share with bucket-mean hex; Sobel magnitude per 4×4 cell; hue = mean color hex per cell; emptiness = share of cells with busy < 0.05).
- [ ] **Step 4: Implement** encoder + worker requests + `EngineCore.summary()`.
- [ ] **Step 5: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 6: Manual check** — temporary demo in `main.ts` (uses `fill`): after the test paint, a "Snapshot" button downloads a 256 px JPEG and an "Export" button downloads a 1024 px PNG; both open and look smooth (no blocky pixels). Note result in commit body.
- [ ] **Step 7: Commit** `feat(engine): canvas analysis, jpeg/png encoding, worker snapshot and export`

**Completion criteria:** tests pass; manual export check done.
