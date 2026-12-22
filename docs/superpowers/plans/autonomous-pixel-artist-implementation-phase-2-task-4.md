# P2-T4 — Expression ops A: color & texture

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 2](../specs/autonomous-pixel-artist-design-phase-2-painting-engine.md) §5 (Expression table).

**Goal:** Ops that change color and surface character without moving pixels.

**Files:**
- Create: `src/engine/ops/expressionA/{colorShift,paletteMap,colorMutate,noiseTexture,pattern,vignette,contrastCurve}.ts`
- Modify: `src/engine/ops/expressionA/index.ts`
- Test: `tests/engine/ops/expressionA.test.ts`

**Interfaces:**
- Consumes: P2-T1 contracts; OKLab/OKLCH conversions and noise (P1-T2).
- Produces:
  - `color_shift` · low · filter · `hue: -180..180` (20 deg), `lightness: -0.5..0.5` (0), `chroma: -0.3..0.3` (0). In OKLCH.
  - `palette_map` · low · filter · `stops: colors` (2–8, default `["p0","p1","p2"]`), `strength` (0.7). Gradient-map by OKLab L.
  - `color_mutate` · medium · filter · `scale: 1..100` (20 units = noise feature size), `amount` (0.3). Noise-driven local hue/chroma drift.
  - `noise_texture` · medium · paint · `kind: enum fbm|ridged|cellular` (fbm), `scale: 0.5..100` (8), `contrast` (0.5), `color` ("#ffffff"), `mono: bool` (true; false → colored noise toward palette). Alpha from noise.
  - `pattern` · low · paint · `kind: enum stripes|dots|waves|hex|moire` (stripes), `scale: 0.5..50` (5), `angle: 0..360` (45), `color` ("#ffffff"), `softness: 0..1` (0.5).
  - `vignette` · low · paint · `strength` (0.5), `color` ("#000000"), `roundness: 0..1` (0.7).
  - `contrast_curve` · low · filter · `contrast: -1..1` (0.3), `pivot: 0..1` (0.5), `gamma: 0.3..3` (1).

- [ ] **Step 1: Write failing tests** (64²)
  - `color_shift hue:180` on pure red base produces a cyan-ish pixel (OKLCH hue moved by 180 ± 5); `lightness:0.2` raises OKLab L of a grey by ≈ 0.2 (±0.03).
  - `palette_map` with palette `["#000000","#ffffff"]`, `stops:["p0","p1"]`, `strength:1` on a horizontal luminance ramp keeps the ramp monotonic and endpoints ≈ black/white.
  - `color_mutate amount:0` → unchanged hash; `amount:0.5` → changed but mean luma within ±0.05 of original.
  - `noise_texture` each kind runs and produces non-uniform alpha (std of luma > 0.01 on black base).
  - `pattern stripes angle:0` → rows vary, columns constant (column std < row std).
  - `vignette` corners darker than centre on white base.
  - `contrast_curve contrast:0.5` increases luma std on a ramp; `contrast:0, gamma:1` → unchanged within 1e-6.
- [ ] **Step 2: Run** `npx vitest run tests/engine/ops/expressionA.test.ts tests/engine/ops.contract.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement the seven ops.**
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): color shift, palette map, mutation, noise, pattern, vignette, contrast ops`

**Completion criteria:** tests pass.
