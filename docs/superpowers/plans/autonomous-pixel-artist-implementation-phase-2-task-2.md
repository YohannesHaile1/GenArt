# P2-T2 — Structure ops A: sky, light, terrain, haze, shape, depth, reflection

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 2](../specs/autonomous-pixel-artist-design-phase-2-painting-engine.md) §5 (Structure table) and the painterly rule.

**Goal:** The scene-building ops that make a landscape readable.

**Files:**
- Create: `src/engine/ops/structureA/{skyGradient,radialLight,terrainLayer,horizonHaze,shape,depthFade,reflection}.ts`
- Modify: `src/engine/ops/structureA/index.ts` (append to `OPS`; keep `fill`)
- Test: `tests/engine/ops/structureA.test.ts`

**Interfaces:**
- Consumes: `OperationSpec`, `OpContext`, harness `runOp`, `meanRegion` (P2-T1); `mixOklab`, `createNoise` fbm (P1-T2).
- Produces (name · cost · mode · params with defaults). All positions/sizes in canvas units 0–100; strengths 0..1.
  - `sky_gradient` · low · paint · `stops: stops` (2–6 `{color, pos 0..100}`, default `[{color:"#0b1030",pos:0},{color:"#7a2b8f",pos:100}]`), `angle: number 0..360` (default 0 = top→bottom), `dither: number 0..1` (0.3; ±0.5/255 noise to prevent banding). Interpolate in OKLab.
  - `radial_light` · low · paint · `center: point` (50,30), `radius: number 1..150` (30), `color` ("#ffd9a0"), `falloff: number 0.2..4` (1.5), `intensity` (0.8). Alpha = intensity·(1−d/r)^falloff, smooth.
  - `terrain_layer` · medium · paint · `baseline: number 0..100` (70), `amplitude: 0..60` (12), `roughness: 0..1` (0.5 → fbm octaves 2–6 & frequency), `colorTop` ("#1a2a6c"), `colorBottom` ("#0b1030"), `edgeSoftness: 0..10` (1.2 units, never 0 → minimum 0.4 px AA). Ridge y(x) from fbm; fills downward with vertical gradient.
  - `horizon_haze` · low · paint · `y` (65), `height: 1..60` (15), `color` ("#c9a7d8"), `density` (0.5). Gaussian-ish band.
  - `shape` · low · paint · `kind: enum circle|ellipse|rect|rounded_rect|triangle` (circle), `rect` ({x:40,y:40,w:20,h:20}), `color` ("#ff5fb0"), `softness: 0..20` (1, min AA 0.5 px), `rotation: 0..360` (0), `gradientTo: color | null` (null; vertical OKLab gradient across the shape).
  - `depth_fade` · medium · filter · `from` (30), `to` (90), `color` ("#8090b0"), `strength` (0.5). Mixes existing pixels toward color & desaturates, weight rising from `from` to `to` vertically.
  - `reflection` · high · filter · `waterline: 0..100` (70), `ripple: 0..1` (0.3), `fade: 0..1` (0.6). Below the waterline pixels sample the mirrored row above with noise x-offset (ripple) and blend toward darker by fade.

- [ ] **Step 1: Write failing property tests** (`structureA.test.ts`, 64² unless noted)
  - `sky_gradient` default: top row mean ≈ linear of `#0b1030` (±0.03), bottom ≈ `#7a2b8f`; `angle:90` makes left/right differ instead; with `dither:0` two adjacent rows differ monotonically.
  - `radial_light`: pixel at center brighter than at radius·0.9 which is brighter than outside radius (base black); outside radius unchanged.
  - `terrain_layer`: mean of rows 90–100 % ≈ colorBottom-ish (dominant) and rows 0–30 % unchanged (base); a column scan from top changes from base to terrain with at least one fractional-alpha pixel (AA).
  - `horizon_haze`: band centre row brighter (toward color) than rows 30 units away.
  - `shape circle` centred: centre = color; corners unchanged; an edge pixel strictly between (AA). `triangle` and `rounded_rect` run and cover ≈ expected area (±10 %).
  - `depth_fade`: on a uniform red base, bottom rows closer to `color` than top rows.
  - `reflection`: on base with top half white/bottom black, after op the area below the waterline becomes non-black (mirrored content).
- [ ] **Step 2: Run** `npx vitest run tests/engine/ops/structureA.test.ts tests/engine/ops.contract.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement the seven ops** (each file < 150 lines, no allocation inside pixel loops; use `ctx.temp(i)` for scratch).
- [ ] **Step 4: Run** the same command — Expected: PASS (contract test now covers these ops too).
- [ ] **Step 5: Commit** `feat(engine): sky, light, terrain, haze, shape, depth fade, reflection ops`

**Completion criteria:** property + contract tests pass; every edge-producing op has a non-zero minimum AA.
