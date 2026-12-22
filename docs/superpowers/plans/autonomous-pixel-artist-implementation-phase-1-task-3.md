# P1-T3 — Pixel buffer & scratch pool

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 1](../specs/autonomous-pixel-artist-design-phase-1-foundation.md) §3.

**Goal:** The Float32 linear RGBA canvas and allocation-free scratch memory.

**Files:**
- Create: `src/engine/buffer.ts`
- Test: `tests/engine/buffer.test.ts`

**Interfaces:**
- Consumes: `LinearColor`, `srgbEncode` (P1-T2).
- Produces: `PixelBuffer`, `createBuffer`, `clearBuffer`, `toRGBA8`, `downsample`, `ScratchPool` (index contracts).

- [ ] **Step 1: Write failing tests** (`buffer.test.ts`)
  - `createBuffer(4,3)` → `data.length === 48`, all zeros.
  - `clearBuffer(b,[1,0,0])` → every pixel `[1,0,0,1]`; with `a=0.5` alpha 0.5.
  - `toRGBA8`: linear 0.5 grey → byte 188 (sRGB-encoded, ±1); alpha 1 → 255; values > 1 clamp to 255, < 0 to 0.
  - `downsample` of 8×8 with left half white/right half black to 2×2 → left pixels 1, right 0 (box filter); output size exactly 2×2; non-divisible size (10→4) works without throwing and averages ≈ 0.5 on a half/half image.
  - `ScratchPool(4,4)`: `layer()` length 64, `mask()` length 16, returns the **same** array instance on repeated calls; `temp(0)` and `temp(1)` are distinct RGBA-sized arrays.
- [ ] **Step 2: Run** `npx vitest run tests/engine/buffer.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement `buffer.ts`** — `toRGBA8` uses a module-level 4096-entry `Uint8Array` LUT over clamped linear values (`Math.round(srgbEncode(i/4095)*255)`); alpha written linearly. `downsample` box-filters by accumulating source pixels into target cells (`tx = floor(x*size/w)`).
- [ ] **Step 4: Run tests** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): float32 pixel buffer and scratch pool`

**Completion criteria:** tests pass; no allocation inside `toRGBA8` (LUT is precomputed).
