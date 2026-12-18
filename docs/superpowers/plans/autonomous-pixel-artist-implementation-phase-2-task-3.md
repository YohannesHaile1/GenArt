# P2-T3 — Structure ops B: freeform, stroke path, organic growth, blob cluster, scatter

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 2](../specs/autonomous-pixel-artist-design-phase-2-painting-engine.md) §5 and the painterly rule; spec §6.3 (freeform shapes for specific subjects).

**Goal:** The ops that let the artist paint specific, recognisable subjects and organic forms with soft edges.

**Files:**
- Create: `src/engine/ops/structureB/{freeform,strokePath,organicGrowth,blobCluster,scatter}.ts`, `src/engine/geom.ts` (shared: `catmullRom(points, samplesPerSeg): Point[]`, `fillPolygonCoverage(points /*px*/, w, h, out: Float32Array): void` — reuse `region.ts` polygon rasteriser by exporting it there instead if cleaner; `distToSegment`)
- Modify: `src/engine/ops/structureB/index.ts`
- Test: `tests/engine/ops/structureB.test.ts`, `tests/engine/geom.test.ts`

**Interfaces:**
- Consumes: P2-T1 contracts; polygon coverage from `region.ts`.
- Produces:
  - `freeform` · medium · paint · `points: points` (3–40, default a small diamond around 50,50), `smooth: bool` (true → Catmull-Rom closed, 6 samples/segment), `color` ("#2b1a3a"), `shadeColor: color|null` (null), `lightAngle: 0..360` (315 = from top-left), `rim: 0..1` (0 → rim light strength along the lit edge), `softness: 0..10` (0.8 units; min AA 0.5 px). Shading: linear gradient color→shadeColor across the shape's bbox along lightAngle.
  - `stroke_path` · medium · paint · `points` (2–40), `width: 0.2..20` (2), `taper: 0..1` (0.6 → width shrinks toward the end), `color`, `softness: 0..5` (0.6), `jitter: 0..1` (0.1 → noise offset along normal). Rendered as distance-to-polyline with smooth falloff.
  - `organic_growth` · high · paint · `origins: points` (1–8, default [(50,100)]), `direction: 0..360` (270 = up), `generations: int 1..7` (5), `branchiness: 0..1` (0.5), `thickness: 0.2..8` (2), `color` ("#3b1f4a"), `tipColor: color|null` (null; tips glow toward this). Recursive branching with rng-driven angle spread; drawn via the stroke rasteriser with tapering per generation. Cap total segments at 2 000.
  - `blob_cluster` · medium · paint · `count: int 1..24` (6), `area: rect` ({x:20,y:40,w:60,h:40}), `sizeMin: 1..40` (4), `sizeMax: 1..60` (12), `colors: colors` (1–6, default ["#ff5fb0"]), `merge: 0..1` (0.6 → metaball threshold softness). Metaball field thresholded with smoothstep.
  - `scatter` · low · paint · `count: int 1..2000` (200), `area: rect` (whole canvas), `sizeMin: 0.1..10` (0.3), `sizeMax: 0.1..20` (1), `colors` (["#ffffff"]), `glow: 0..1` (0.3 → soft halo radius ×3 at low alpha).

- [ ] **Step 1: Write failing tests**
  - `geom.test.ts`: `catmullRom` of a square passes through the original vertices; output count = n·samples.
  - `freeform`: square points (20,20)(80,20)(80,80)(20,80) `smooth:false` → centre = color, outside unchanged, area ≈ 60 % of canvas (±3 %), at least one fractional-alpha edge pixel; `smooth:true` area smaller than the unsmoothed square but > 40 %; with shadeColor, the light side (per lightAngle 315) is closer to `color` than the far side.
  - `stroke_path`: horizontal line (10,50)→(90,50) width 4: pixel on the line ≈ color; pixel 10 units above unchanged; with taper 1 the end is thinner (covered pixel count in last 10 % of length < first 10 %).
  - `organic_growth`: changes pixels above the origin; deterministic hash per seed; different seed → different hash; runs under 150 ms at 256² (`performance.now()` assertion with 3× slack = 450 ms to avoid flakiness).
  - `blob_cluster`: changed pixels lie inside `area` expanded by `sizeMax` units only.
  - `scatter`: `count:50` on black base produces between 10 and 50 distinct bright local maxima (soft dots, overlaps allowed).
- [ ] **Step 2: Run** `npx vitest run tests/engine/geom.test.ts tests/engine/ops/structureB.test.ts tests/engine/ops.contract.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `geom.ts` then the five ops.
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): freeform, stroke, organic growth, blob cluster, scatter ops`

**Completion criteria:** tests pass; no hard (binary) edges — verified by the fractional-alpha assertions.
