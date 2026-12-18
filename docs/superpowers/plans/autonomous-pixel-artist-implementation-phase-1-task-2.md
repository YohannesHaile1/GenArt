# P1-T2 — Seeded RNG, noise, color

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 1](../specs/autonomous-pixel-artist-design-phase-1-foundation.md) §2.

**Goal:** Deterministic randomness and perceptual color math used by every operation.

**Files:**
- Create: `src/shared/rng.ts`, `src/shared/noise.ts`, `src/shared/color.ts`
- Test: `tests/shared/rng.test.ts`, `tests/shared/noise.test.ts`, `tests/shared/color.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `Rng`, `createRng`, `Noise2D`, `createNoise`, `LinearColor` and the color functions exactly as in the index "Shared contracts".

- [ ] **Step 1: Write failing tests**
  - `rng.test.ts`:
    - `same seed same sequence`: two `createRng(42)` produce identical first 1000 `next()` values.
    - `different seeds differ`: `createRng(1)` vs `createRng(2)` first 10 values not all equal.
    - `next in [0,1)`: 10 000 samples all `>= 0 && < 1`; mean within 0.48–0.52.
    - `int inclusive bounds`: `int(3,5)` over 1000 draws yields exactly the set {3,4,5}.
    - `fork deterministic and distinct`: `createRng(7).fork(3)` sequence equals another `createRng(7).fork(3)`; differs from `.fork(4)` and from parent; forking does not advance the parent (parent's next() same as an unforked rng's).
  - `noise.test.ts`: `noise` and `fbm` values for a 50×50 grid with step 0.37 all within [-1, 1]; same seed → identical grid; different seed → different; neighbouring samples (dx=0.01) differ by < 0.1 (smoothness).
  - `color.test.ts`: `linearToHex(hexToLinear(h)) === h` for `#000000 #ffffff #ff5fb0 #1a2a6c #7a2b8f #9ff2e0`; `srgbDecode(srgbEncode(v))≈v` within 1e-6 for v in 0..1 step 0.05; OKLab of white ≈ [1,0,0] (±1e-3); `oklchToOklab(oklabToOklch(x))≈x`; `mixOklab(a,b,0)=a`, `(…,1)=b`.
- [ ] **Step 2: Run** `npx vitest run tests/shared` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement `createRng(seed: number): Rng`** in `rng.ts` with **sfc32** seeded via splitmix32 of `seed >>> 0`; `fork(offset)` = new rng seeded from `hash32(originalSeed, offset)` (murmur-style mix), not consuming parent state.
- [ ] **Step 4: Implement `createNoise(rng: Rng): Noise2D`** — 2-D simplex with a 512-entry permutation table shuffled by `rng`; `fbm` defaults `octaves=4, lacunarity=2, gain=0.5`, normalised by the amplitude sum so output stays in [-1,1].
- [ ] **Step 5: Implement `color.ts`** — sRGB transfer functions (IEC 61966-2-1), OKLab per Björn Ottosson's published matrices, OKLCH (hue in degrees 0–360), `hexToLinear` accepts `#rrggbb` (case-insensitive) and throws `Error("bad color")` otherwise; `linearToHex` clamps then rounds.
- [ ] **Step 6: Run** `npx vitest run tests/shared` — Expected: PASS.
- [ ] **Step 7: Commit** `feat(shared): seeded rng, simplex noise, oklab color`

**Completion criteria:** all listed tests pass; no `Math.random` anywhere in `src/` (`grep -r "Math.random" src` empty).
