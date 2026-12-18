# Design Phase 2 — Painting Engine & Operation Library

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: Phase 1

## Goal

The worker can execute any `OpCall` the AI might issue — built-in operations and artist techniques — producing soft, painterly, legible results on the CPU, and can describe the canvas cheaply (`CanvasSummary`) and encode frames/PNGs.

## 1. Operation model

Every operation is a module registered in `registry.ts`:

```ts
interface OperationSpec<P> {
  name: string;                         // snake_case, stable
  family: "structure" | "expression";
  summary: string;                      // one line for the AI catalog
  params: ParamSchema;                  // compact schema: { key: { type, min?, max?, default?, enum?, desc } }
  cost: "low" | "medium" | "high";      // relative CPU, shown in catalog so the AI can budget
  run(ctx: OpContext, params: P): void; // writes into ctx.layer (see below)
}

interface OpContext {
  buf: PixelBuffer;                     // the canvas
  layer: Float32Array;                  // scratch RGBA layer, cleared to transparent before run
  mask: Float32Array;                   // region coverage 0..1 (1 channel), already computed
  rng: Rng;                             // forked per op
  palette: LinearColor[];               // current palette, for ops that take "palette index" colors
  w: number; h: number;
}
```

**Execution pipeline per OpCall** (in `engine/execute.ts`):
1. Resolve: `technique:<name>` → expand (§4); otherwise look up spec. Unknown → `OpResult{ok:false}`.
2. Validate + clamp params against the schema (unknown keys dropped, out-of-range values clamped, missing → default). Colors accept `"#rrggbb"` or `"p0".."p7"` (palette index).
3. Build `mask` from `region` (§2).
4. Clear `layer`; `spec.run(ctx, params)` paints into `layer` (RGBA, straight alpha). **Exception:** *filter-style* expression ops (pixel sort, warp, blur, color shift) read `buf` and write their output into `layer` with alpha 1.
5. Composite `layer` onto `buf` through `mask × opacity` with `blend` mode (§3).
6. Post a display `frame` and an `OpResult` with timing.

This single compositing path means every op automatically supports regions, feathering, opacity, and blend modes, and ops stay small.

## 2. Regions and masks (`region.ts`)

- `all` → mask 1.
- `rect`, `ellipse` → analytic coverage with smoothstep feather.
- `polygon` → scanline fill with 4× vertical supersampling + horizontal exact coverage (anti-aliased), then optional feather via separable box blur ×2 (approximates Gaussian).
- Coordinates are canvas units (0–100), converted to pixels here; polygons accept 3–40 points.

## 3. Blend modes (`blend.ts`)

`normal, multiply, screen, overlay, soft_light, add, lighten, darken` on linear RGB, per-pixel with alpha `a = layer.a × mask × opacity`. Implemented as one switch outside the pixel loop (one tight loop per mode).

## 4. Techniques (`techniques.ts`)

- `TechniqueDef` (overview §4): `steps` are `TechniqueStep`s whose param values may be strings `"$name"` referring to the technique's declared params, and whose region may be `"$region"` (the caller's region) or `{ relative: Rect }` — a rect in 0–100 units of the caller's region bounding box.
- Expansion: substitute params, map relative regions into absolute ones, recurse into nested techniques up to **depth 3**, max **16** expanded ops per call. Cycles or overflow → error result.
- The worker receives the piece-local technique list and current palette with each `runOps` call (small) so it never needs storage access.
- Per round, at most 3 `high`-cost ops (after expansion) execute; the rest return `ok:false, error:"deferred: too many high-cost ops this round"`.

## 5. Operation catalog (first version)

Params listed briefly; all coordinates in canvas units (0–100), all colors hex or palette index, all strengths 0..1.

### Structure (build a readable scene)

| Op | What it paints | Key params |
|---|---|---|
| `fill` | flat color | color |
| `sky_gradient` | vertical/angled multi-stop gradient in OKLab | stops[{color,pos}], angle, dither(tiny, prevents banding) |
| `radial_light` | soft radial light / sun / glow source | center, radius, color, falloff, intensity |
| `terrain_layer` | ridge silhouette from fbm, filled downward with vertical gradient | baseline y, amplitude, roughness, colorTop, colorBottom, edgeSoftness |
| `horizon_haze` | atmospheric band fading upward/downward | y, height, color, density |
| `shape` | soft circle/ellipse/rect/rounded-rect/triangle | kind, rect, color, softness, rotation, gradientTo? |
| `freeform` | **filled outline** from a point list (subject silhouettes: a fox, a lighthouse, a figure) with optional Catmull-Rom smoothing, inner shading (direction-lit gradient), rim light, edge softness | points[3..40], smooth, color, shadeColor, lightAngle, rim, softness |
| `stroke_path` | tapered, soft brush stroke along points (branches, hair, rays, outlines) | points, width, taper, color, softness, jitter |
| `organic_growth` | branching L-system/space-colonisation stalks, coral, tendrils grown from seeds | origin(s), direction, generations, branchiness, thickness, color, tipColor |
| `blob_cluster` | metaball-style soft organic masses | count, area rect, size range, colors, merge |
| `scatter` | many small soft marks (stars, spores, particles, leaves) | count, area, size range, colors, glow |
| `reflection` | mirrors a region below a waterline with ripple distortion & fade | waterline y, ripple, fade |
| `depth_fade` | atmospheric perspective: desaturate/lighten toward a color by vertical position | from y, to y, color, strength |

### Expression (give it character)

| Op | Effect | Key params |
|---|---|---|
| `color_shift` | rotate hue / shift lightness / chroma in OKLCH | hue deg, lightness, chroma |
| `palette_map` | remap luminance to palette gradient (gradient map) | stops (palette indices), strength |
| `color_mutate` | noise-driven local hue/chroma drift | scale, amount |
| `noise_texture` | fbm / ridged / cellular grain overlay | kind, scale, contrast, color, mono |
| `pattern` | stripes, dots, waves, hex, moiré | kind, scale, angle, color, softness |
| `pixel_sort` | sort runs by luma/hue along an angle, thresholded | angle, threshold lo/hi, key, direction |
| `warp` | domain-warp displacement (noise-driven flow) | scale, strength, octaves |
| `swirl` | rotational distortion around a center | center, radius, angle |
| `ripple` | sinusoidal displacement | wavelength, amplitude, angle |
| `blur` | soft separable box-blur ×3 (≈Gaussian) | radius |
| `glow` | bloom: threshold bright areas, blur, add back | threshold, radius, intensity, tint |
| `smudge` | directional smear following noise flow (painterly) | length, direction/flow, strength |
| `brush_texture` | painterly stroke texture: oriented short strokes sampling underlying color | stroke length, density, angle jitter |
| `vignette` | edge darkening/tinting | strength, color, roundness |
| `contrast_curve` | S-curve / levels | contrast, pivot, gamma |

Each op module: < 150 lines, pure function of `(ctx, params)`, deterministic given `rng`.

**Painterly rule:** every op that creates edges anti-aliases them; `freeform`, `shape`, `stroke_path`, `terrain_layer` have a `softness` param with non-zero default. There is no op that produces hard pixel-art edges.

## 6. Canvas analysis (`analysis.ts`)

`summarize(buf, prev64)` → `CanvasSummary` (overview §4), computed on a 64×64 box-downsample (cheap, ~4 k pixels):
- mean luma, contrast (std dev), dominant colors via 16-bucket OKLab quantisation (top 5 with share), 4×4 grid of {busy = Sobel magnitude mean, luma, mean hue}, emptiness = share of cells with busy < 0.05, `changedSinceLast` = mean abs diff vs previous 64² copy.
- Also `describe(summary)` → a compact text line (~60–120 tokens) for the AI, e.g. `luma .32 contrast .21 | dom #1a2a6c 41% #ff5fb0 12% … | busy: top-left .1 … | empty 38% | changed .07`.

## 7. Encoding (`encode.ts`)

- **Display frame:** `buf → Uint8ClampedArray → ImageData → OffscreenCanvas.transferToImageBitmap()`; transferred to main.
- **Look image:** 256 px (downsample if 512) JPEG q 0.7 via `OffscreenCanvas.convertToBlob` → base64 for the helper.
- **Filmstrip frame:** 128 px JPEG q 0.75 Blob.
- **Final PNG:** canvas-size PNG Blob (stored), plus on export an upscale to export size on an OffscreenCanvas with `imageSmoothingQuality: "high"` (Firefox ignores the quality hint and uses bilinear — still smooth at 4×, acceptable).
- `encode.ts` is the only module touching OffscreenCanvas; everything else is pure typed-array code so it runs in Node tests. Encoding is covered by browser smoke tests (Phase 7), not unit tests.

## Performance targets (256², single worker, mid-range laptop CPU)

- `low` ops < 10 ms, `medium` < 40 ms, `high` (warp, organic_growth, pixel_sort, glow r>8) < 150 ms. At 512² ≈ 4×. Worst-case round (8 ops, ≤ 3 high) ≈ 0.7 s at 256².
- No allocation inside per-pixel loops; scratch buffers reused.
- Benchmarked in Phase 7; targets tighten or ops get optimised there, not here.

## Testing

- Per op: runs on a 64² buffer with fixed seed; deterministic (hash of output equal across runs); output finite & within [0,1]; respects mask (pixels with mask 0 unchanged); respects opacity 0 (no change).
- Determinism via output hashes plus property checks (e.g. `radial_light` brightest near center, `terrain_layer` fills below its ridge) — no golden image files.
- Region coverage: polygon AA area within 1 % of analytic area for simple shapes; feather monotonic.
- Blend modes against reference formulas.
- Technique expansion: substitution, relative regions, depth limit, cycle detection, op cap.
- Param validation: unknown keys dropped, clamping, palette index resolution.
- Analysis: known synthetic images produce expected summary values.
