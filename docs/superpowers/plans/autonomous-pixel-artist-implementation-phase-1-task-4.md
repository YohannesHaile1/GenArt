# P1-T4 — Engine core, engine clients, worker, canvas view

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 1](../specs/autonomous-pixel-artist-design-phase-1-foundation.md) §4–5.

**Goal:** One engine implementation reachable two ways — in a Web Worker for the browser and in-process for Node tests — plus a canvas that shows it live.

**Files:**
- Create: `src/engine/core.ts`, `src/engine/worker.ts`, `src/engine/protocol.ts`, `src/director/engineClient.ts` (interface only), `src/director/inProcessEngineClient.ts`, `src/director/workerEngineClient.ts`, `src/ui/canvasView.ts`, `src/engine/encode.ts` (minimal: `createBrowserEncoder(): Encoder` with `bitmap` only; `jpeg`/`png` completed in P2-T7)
- Modify: `src/ui/main.ts` (temporary demo: canvas + "Paint test" button + a counter button proving responsiveness)
- Test: `tests/engine/core.test.ts`, `tests/director/inProcessEngineClient.test.ts`

**Interfaces:**
- Consumes: buffer (P1-T3), rng (P1-T2), types.
- Produces: `EngineCore`, `RunOpsRequest`, `RunOpsResult`, `EngineClient`, `Encoder` (index contracts); `InProcessEngineClient` (`constructor(opts?: { encoder?: Partial<Encoder> })`) whose `snapshot` returns `new Blob([JSON.stringify({size, format})])` when no encoder is given and whose `onFrame` callbacks receive `null`; `WorkerEngineClient` (`constructor(worker?: Worker)`, defaults to `new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" })`); `createCanvasView(container: HTMLElement, cssSize: number): { draw(bmp: ImageBitmap): void; element: HTMLCanvasElement }`.
- Protocol (`protocol.ts`): `type EngineRequest = { id: number } & ({ kind: "init"; size; seed } | { kind: "runOps"; req: RunOpsRequest } | { kind: "snapshot"; size; format; quality? } | { kind: "exportPng"; size } | { kind: "summary" } | { kind: "fresh"; color } | { kind: "dispose" })`; responses `{ id, ok: true, value } | { id, ok: false, error: string }`; unsolicited `{ kind: "frame", bitmap }`.

- [ ] **Step 1: Write failing tests**
  - `core.test.ts`: `new EngineCore({size:256, seed:1})` buffer 256×256 cleared to `#000000` opaque; `fresh("#ff0000")` sets all pixels to linear red; **temporary op `noise_test`** (params `{}`): `runOps({round:1, calls:[{op:"noise_test", params:{}}], palette:[], techniques:[]})` returns one `{index:0, ok:true}` result and changes the buffer; same seed → identical buffer hash (sum of data rounded) across two cores; unknown op → `{ok:false, error: "unknown op: nope"}`; `onFrame` called once per executed op.
  - `inProcessEngineClient.test.ts`: `init` then `runOps` resolves `{results, summary}`; `summary()` resolves an object (stub fields allowed in this task: `meanLuma` number); `onFrame` receives `null` per op.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement `EngineCore`** — holds buffer + `ScratchPool` + root rng; op lookup is a temporary local map `{ noise_test }` (replaced by the registry in P2-T1); per-op rng = `root.fork(round * 1000 + index + (call.seedOffset ?? 0))`; `summary()` returns a stub `CanvasSummary` with `meanLuma` computed and other fields zero/empty (real one in P2-T7); errors per op are caught into `OpResult` (`ms` measured with `performance.now()`).
- [ ] **Step 4: Implement `InProcessEngineClient`** over `EngineCore`.
- [ ] **Step 5: Implement `worker.ts` + `WorkerEngineClient`** — worker scope typed locally (`const ctx = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null }`); worker owns one `EngineCore` whose `onFrame` **synchronously** calls `encoder.bitmap(buf)` and posts `{kind:"frame", bitmap}` with the bitmap in the transfer list (so frames go out per op during a synchronous `runOps`); client maps request ids to promises and forwards frames to `onFrame` listeners.
- [ ] **Step 6: Implement `createCanvasView`** — canvas width/height = cssSize × devicePixelRatio, `imageSmoothingQuality = "high"`; `draw` coalesces via `requestAnimationFrame` (only the latest bitmap drawn; superseded bitmaps `close()`d).
- [ ] **Step 7: Demo in `main.ts`** — "Paint test" runs 20 `noise_test` rounds through `WorkerEngineClient`; a counter button increments on click. (P2-T1 removes `noise_test`; it must switch this demo to `fill` with random colors.)
- [ ] **Step 8: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 9: Manual check** `npm run studio` → click Paint test: canvas animates noise; counter button responds during painting. Record result in the commit message body.
- [ ] **Step 10: Commit** `feat(engine): engine core with worker and in-process clients, live canvas`

**Completion criteria:** tests pass; manual check done; main thread never touches pixel arrays.
