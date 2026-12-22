# Design Phase 1 — Foundation

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: nothing

## Goal

A runnable, tested skeleton that every later phase plugs into: the project builds, `npm run studio` opens a page, a worker holds a pixel buffer and streams it to a visible canvas, randomness is seeded and reproducible, and data can be stored in IndexedDB.

## Scope

1. **Project scaffold**
   - `package.json` scripts: `studio` (vite dev, opens browser), `build`, `test`, `test:watch`, `typecheck`, `bench` (Phase 7).
   - Dependencies: `vite`, `typescript`, `vitest`, `jsdom` (dev), `fake-indexeddb` (dev), `@types/node` (dev), `tsx` (dev), `@anthropic-ai/claude-agent-sdk` (added in Phase 3). Nothing else without justification in the phase doc.
   - `tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `ES2022`, `lib: ["ES2022","DOM","DOM.Iterable"]` (worker scope typed locally in `worker.ts`; the WebWorker lib conflicts with DOM).
   - `vite.config.ts` with worker format `es` and a placeholder for the helper plugin.
   - Node ≥ 20 required (owner has 24).

2. **Shared module** (`src/shared/`)
   - `types.ts`: exactly the canonical types from the overview §4.
   - `rng.ts`: `createRng(seed: number)` → `{ next(): number /*[0,1)*/, int(lo,hi), range(lo,hi), pick<T>(arr), fork(offset): Rng }` using **mulberry32** or **sfc32**. `fork` derives a deterministic sub-stream (hash of seed + offset) so each op gets its own stream: `rng.fork(round * 1000 + opIndex + (call.seedOffset ?? 0))`.
   - `noise.ts`: seeded 2-D simplex noise + `fbm(x, y, octaves, lacunarity, gain)` + domain-warp helper. Permutation table built from the RNG.
   - `color.ts`: hex ↔ linear RGB (sRGB transfer), RGB ↔ OKLCH (used for perceptual palette shifts and the "muddy" heuristic), mix in OKLab.

3. **Pixel buffer** (`src/engine/buffer.ts`)
   - `PixelBuffer { width, height, data: Float32Array /*RGBA, linear 0..1*/ }`.
   - Helpers: `create`, `clear(color)`, `get/set` (inline-friendly index math), `toRGBA8(out: Uint8ClampedArray)` with sRGB encode via a 4096-entry LUT, `downsample(buffer, size)` (box filter) for analysis/thumbnails.
   - Engine owns a **scratch pool** of reusable `Float32Array`s (layer, mask) sized to the canvas to avoid per-op allocation.

4. **Engine client interface + worker RPC** (`src/director/engineClient.ts`, `src/engine/worker.ts`)
   - `interface EngineClient { init({size, seed}); runOps({round, calls, palette, techniques}) → {results: OpResult[], summary: CanvasSummary}; snapshot({size, format: "jpeg"|"png", quality?}) → Blob; exportPng({size}) → Blob; summary() → CanvasSummary; fresh({color}); onFrame(cb: (bmp: ImageBitmap) => void); dispose() }`.
   - Two implementations: `WorkerEngineClient` (typed request/response over `postMessage`, numeric request ids, transferables) and `InProcessEngineClient` (calls engine functions directly; used by Node tests in Phases 4–5; its `snapshot`/`onFrame` use an injectable encoder so they work without OffscreenCanvas).
   - Unsolicited worker → main event: `frame` (an `ImageBitmap` after each op). No per-op result events — results come back with `runOps`.
   - Phase 1 implements `init`, a stub `runOps` that runs a single test op (`fill` / `noise_test`), `frame` events, `summary` stub.

4b. **AI backend interface + fake** (`src/director/backend.ts`, `src/director/fakeBackend.ts`)
   - `ArtistBackend` interface exactly as in Phase 3 §4 (defined here so Phases 4 and 6 don't wait on Phase 3).
   - `FakeBackend`: replays a scripted list of turns (or a function `(roundMsg) => turn`) with configurable delays, thought streaming in chunks, scripted errors (`usage_limit`, `network`), and fake usage numbers. This is how the Director and UI are developed and tested without spending subscription usage.

5. **Display** (`src/ui/canvasView.ts`)
   - A `<canvas>` with CSS size fixed (e.g. 640 px) and `image-rendering: auto`, drawing each received `ImageBitmap` scaled with smoothing. Bitmaps are `close()`d after drawing. Coalesce: if multiple frames arrive within one animation frame, draw only the latest.

6. **IndexedDB wrapper** (`src/storage/idb.ts`)
   - Promise wrapper over a single database `pixel-artist` v1 with stores: `pieces` (key `id`, full records), `pieceMeta` (key `id`, list-view projection, index `createdAt`), `blobs` (key string → `Blob`), `memory` (key `"current"` → `MemorySnapshot`), `settings` (key `"defaults"`).
   - API: `get`, `put`, `delete`, `list(store, {index?, direction?})`.

7. **Test harness**
   - Vitest with `environment: node` default; `jsdom` per-file for UI; `fake-indexeddb/auto` for storage tests.
   - Engine code is written so pixel functions take a `PixelBuffer` and are testable without a worker.

## Out of scope

Real operations (Phase 2), AI (Phase 3), the studio layout (Phase 6).

## Acceptance

- `npm run typecheck` and `npm test` pass.
- `npm run studio` opens a page showing a canvas animating a seeded noise fill produced in the worker; the main thread stays responsive (UI button remains clickable during the fill).
- RNG: same seed → identical sequences; `fork` streams are distinct and deterministic (tested).
- Noise: values within [-1, 1], deterministic per seed (tested).
- Color conversions round-trip within 1/255 (tested).
- IndexedDB wrapper put/get/list/delete round-trip (tested with fake-indexeddb).
