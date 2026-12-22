# P2-T1 — Operation registry, params, regions, blend, execution pipeline

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 2](../specs/autonomous-pixel-artist-design-phase-2-painting-engine.md) §1–3.

**Goal:** The single pipeline every op flows through (validate → mask → paint/filter into layer → composite), plus the op-group skeleton and the shared op test harness that P2-T2..T5 build on in parallel.

**Files:**
- Create: `src/engine/registry.ts`, `src/engine/params.ts`, `src/engine/region.ts`, `src/engine/blend.ts`, `src/engine/execute.ts`, `src/engine/ops/index.ts`, `src/engine/ops/structureA/index.ts`, `src/engine/ops/structureB/index.ts`, `src/engine/ops/expressionA/index.ts`, `src/engine/ops/expressionB/index.ts`, `src/engine/ops/structureA/fill.ts`
- Modify: `src/engine/core.ts` (use registry + `executeCall`; delete temporary `noise_test` map — keep `noise_test` only inside tests if needed)
- Test: `tests/engine/opHarness.ts`, `tests/engine/params.test.ts`, `tests/engine/region.test.ts`, `tests/engine/blend.test.ts`, `tests/engine/execute.test.ts`, `tests/engine/ops.contract.test.ts`, update `tests/engine/core.test.ts` to use `fill`

**Interfaces:**
- Consumes: `PixelBuffer`, `ScratchPool`, `Rng`, `Noise2D`, `LinearColor`, `hexToLinear`, types.
- Produces:
  ```ts
  // registry.ts
  export type ParamType = "number" | "int" | "color" | "point" | "points" | "rect" | "enum" | "bool" | "stops" | "colors";
  export interface ParamDef { type: ParamType; default: unknown; min?: number; max?: number; enum?: readonly string[]; maxItems?: number; minItems?: number; desc: string }
  export type ParamSchema = Record<string, ParamDef>;
  export interface OpContext {
    buf: PixelBuffer; layer: Float32Array; mask: Float32Array; rng: Rng; noise: Noise2D;
    palette: LinearColor[]; w: number; h: number;
    px(units: number): number;            // canvas units (0..100) → pixels along width (w/100*units)
    temp(i: number): Float32Array;         // RGBA scratch from the pool
  }
  export interface OperationSpec<P = Record<string, any>> {
    name: string; family: "structure" | "expression"; summary: string; params: ParamSchema;
    cost: "low" | "medium" | "high"; mode: "paint" | "filter"; defaultBlend?: BlendMode; run(ctx: OpContext, p: P): void;
  }
  export function getOp(name: string): OperationSpec | undefined;
  export function listOps(): OperationSpec[];          // stable order: structure then expression, by name
  // params.ts — colors resolve to LinearColor; "p0".."p7" palette indices; points/rects stay in canvas units
  export function validateParams(schema: ParamSchema, raw: unknown, palette: LinearColor[]): { params: Record<string, unknown>; warnings: string[] };
  // region.ts — writes coverage 0..1 into out (length w*h); temp is a w*h Float32Array for feathering
  export function buildMask(region: Region | undefined, w: number, h: number, out: Float32Array, temp: Float32Array): void;
  // blend.ts — composites straight-alpha layer onto buf: a = layer.a * mask * opacity
  export function composite(buf: PixelBuffer, layer: Float32Array, mask: Float32Array, opacity: number, mode: BlendMode): void;
  // execute.ts
  export function executeCall(env: { buf: PixelBuffer; pool: ScratchPool; noiseFor(rng: Rng): Noise2D; palette: LinearColor[] }, call: OpCall, index: number, rng: Rng): OpResult;
  ```
  Group files export `export const OPS: OperationSpec[]`; `ops/index.ts` concatenates the four groups and registers them. **P2-T2..T5 each edit only their own group index.**
  Test harness (`tests/engine/opHarness.ts`): `runOp(name: string, params: Record<string, unknown>, o?: { size?: number /*64*/; seed?: number /*1*/; region?: Region; opacity?: number; blend?: BlendMode; palette?: Color[]; init?: (b: PixelBuffer) => void }): { buf: PixelBuffer; result: OpResult }`, `hashBuf(b): string` (FNV over `Math.round(v*1e4)`), `meanRegion(b, x0,y0,x1,y1 /*px*/): [r,g,b,a]`.

- [ ] **Step 1: Write failing tests**
  - `params.test.ts`: unknown keys dropped with a warning; number above max clamped to max (warning); missing → default; `"p1"` resolves to `palette[1]`, `"p9"` with 3-color palette → falls back to default with warning; `"#ff0000"` → `[1,0,0]`; bad color string → default + warning; `points` with 50 items and `maxItems: 40` truncated to 40; points coordinates clamped to [-10,110]; enum not in list → default; `int` rounds.
  - `region.test.ts` (100×100): `all` → all 1; `rect {x:25,y:25,w:50,h:50}` no feather → mask sum ≈ 2500 (±2 %), centre 1, corner 0; feather 10 → values between 0 and 1 at the edge and monotonic along a horizontal line from centre outward; ellipse area ≈ π·25² (±2 %); polygon triangle (0,0),(100,0),(0,100) area ≈ 5000 (±1 %) and edge pixels fractional (anti-aliased).
  - `blend.test.ts`: per mode, a single pixel base `[0.5,0.25,0.75,1]` with layer `[0.8,0.6,0.2,1]` mask 1 opacity 1 matches reference formulas (normal→layer; multiply→b*l; screen→1-(1-b)(1-l); add→min(1,b+l); lighten/darken→max/min; overlay & soft_light per W3C compositing spec); opacity 0.5 normal → midpoint; mask 0 → unchanged; layer alpha 0 → unchanged.
  - `execute.test.ts`: `fill {color:"#00ff00"}` region rect left half → left half green, right half untouched; `opacity:0` → buffer unchanged; unknown op → `{ok:false,error:"unknown op: x"}`; op throwing → `{ok:false, error: <message>}` and buffer unchanged; warnings from params do not fail the op (`ok:true`).
  - `ops.contract.test.ts` — for **every** `listOps()` entry: default params run without throwing on 64²; output finite and within [0,1]; same seed → same hash; with region rect covering the left half and no feather, every pixel with x ≥ 34 (px) unchanged vs. init; `opacity: 0` → unchanged; `summary` ≤ 120 chars; every param has `desc`.
- [ ] **Step 2: Run** `npx vitest run tests/engine` — Expected: FAIL.
- [ ] **Step 3: Implement `params.ts`, `region.ts`** (polygon: scanline with 4 vertical sub-samples and exact horizontal span coverage; feather: separable box blur ×2 with radius = `feather` units in px), **`blend.ts`** (switch outside the loop; one tight loop per mode), **`registry.ts`**, **`execute.ts`** (clear layer; `paint` ops draw into layer; `filter` ops read `buf` and write full-alpha output into layer; then `composite`), group skeletons and `fill` (`structure`, `low`, `paint`, param `color` default `"#000000"`).
- [ ] **Step 4: Wire `EngineCore.runOps`** to `executeCall` with palette resolved via `hexToLinear` once per call. `executeCall` uses `call.blend ?? spec.defaultBlend ?? "normal"`. Switch the P1-T4 demo in `main.ts` from `noise_test` to `fill`.
- [ ] **Step 5: Run** `npm test` — Expected: PASS.
- [ ] **Step 6: Commit** `feat(engine): op registry, param validation, masks, blend modes, execution pipeline`

**Completion criteria:** all tests pass; contract test iterates the registry (so later ops are automatically covered).
