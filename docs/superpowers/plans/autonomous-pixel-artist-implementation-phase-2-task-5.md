# P2-T5 — Expression ops B: filters & distortions

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 2](../specs/autonomous-pixel-artist-design-phase-2-painting-engine.md) §5 (Expression table) and performance targets.

**Goal:** Ops that move, smear, sort, blur and glow existing pixels — the painterly and experimental character.

**Files:**
- Create: `src/engine/ops/expressionB/{pixelSort,warp,swirl,ripple,blur,glow,smudge,brushTexture}.ts`, `src/engine/filters.ts` (shared: `boxBlurRGBA(src, dst, w, h, radiusPx, tmp)` separable running-sum; `sampleBilinear(buf, x, y, out4)`)
- Modify: `src/engine/ops/expressionB/index.ts`
- Test: `tests/engine/ops/expressionB.test.ts`, `tests/engine/filters.test.ts`

**Interfaces:**
- Consumes: P2-T1 contracts; noise (P1-T2).
- Produces (all `mode: filter` except `glow`/`brush_texture` which are `paint` onto layer from sampled buffer):
  - `pixel_sort` · high · `angle: enum 0|90|180|270` (90 = vertical, down), `thresholdLo: 0..1` (0.25), `thresholdHi: 0..1` (0.8), `key: enum luma|hue|saturation` (luma), `reverse: bool` (false). Sorts contiguous runs whose key lies in [lo,hi] along the axis.
  - `warp` · high · `scale: 1..100` (25 units), `strength: 0..20` (4 units), `octaves: int 1..5` (3). Domain-warp displacement, bilinear sampling.
  - `swirl` · medium · `center: point` (50,50), `radius: 1..100` (30), `angle: -720..720` (120 deg).
  - `ripple` · medium · `wavelength: 1..50` (8), `amplitude: 0..10` (1.5), `angle: 0..360` (0).
  - `blur` · medium · `radius: 0.1..15` (1.5 units). Three box passes (≈Gaussian).
  - `glow` · high · `threshold: 0..1` (0.6 luma), `radius: 0.5..20` (4), `intensity: 0..2` (0.8), `tint: color|null` (null). Bright-pass → blur (downsample ×2 when radiusPx > 8) → additive into layer; op default `blend` treated as `add` when the call leaves blend unset.
  - `smudge` · medium · `length: 0.5..15` (3 units), `flow: enum noise|direction` (noise), `direction: 0..360` (0), `strength` (0.6). Averages samples along a short path following the flow field.
  - `brush_texture` · high · `strokeLength: 0.5..10` (2 units), `density: 0..1` (0.5), `angleJitter: 0..180` (25), `angle: 0..360` (45). Draws short soft strokes whose color samples the underlying buffer.

- [ ] **Step 1: Write failing tests** (64² unless noted)
  - `filters.test.ts`: box blur preserves mean (±1e-4) and reduces std on a checkerboard; radius 0 → identity.
  - `pixel_sort` vertical on random noise base with lo 0, hi 1: every column non-decreasing (or non-increasing with `reverse`) in luma within sorted runs; image histogram unchanged (sorted multiset of luma values equal).
  - `warp strength:0` → identical; `strength:4` → changed; mean color within ±0.05.
  - `swirl angle:0` identical; outside radius unchanged.
  - `ripple amplitude:0` identical.
  - `blur` reduces std of a checkerboard; preserves mean.
  - `glow` on black base with one white 4×4 square: pixels 3 px outside the square become brighter than 0; black far corners stay ≈ 0.
  - `smudge strength:0` identical.
  - `brush_texture` changes pixels on a two-color split image near the split only (far uniform areas keep their color within ±0.05).
  - Performance (256²): `warp`, `pixel_sort`, `glow` (radius 8), `brush_texture` each < 450 ms (3× slack over the 150 ms target).
- [ ] **Step 2: Run** `npx vitest run tests/engine/filters.test.ts tests/engine/ops/expressionB.test.ts tests/engine/ops.contract.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `filters.ts` then the eight ops (filter ops read `ctx.buf`, write into `ctx.layer` with alpha 1; never write `ctx.buf` directly).
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): pixel sort, warp, swirl, ripple, blur, glow, smudge, brush texture ops`

**Completion criteria:** tests pass including performance guards.
