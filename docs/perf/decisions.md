## Decisions

### Method
- Profile first: every op was benchmarked with default params and (where the schema allows an obviously heavier setting) one heavy set, at 256² and 512², through `EngineCore.runOps`, so mask build and composite are included (~2 ms floor, see `fill`).
- A first run without enough warm-up flagged `sky_gradient`, `contrast_curve`, `smudge` and others; they were cold-JIT artefacts (a direct 40-iteration timing showed 3-4 ms, 2.9 ms and 15 ms). The bench now uses 8 warm-up iterations and 10+ samples, and only ops still over target were touched.
- Baseline ("before") numbers are stored in `docs/perf/baseline-ops.json`, taken from the warmed run before any code change.

### Optimisations applied (256², mean ms, same machine, same bench)
| op | before | after | change |
|---|---|---|---|
| palette_map | 13.9 (p95 15.8) | 1.5 (p95 2.2) | Per-pixel lightness computed inline instead of `linearToOklab()` (which allocated a tuple per pixel); consecutive identical pixels reuse the previous result. Status: within target. |
| color_shift | 17.0 (p95 24.3) | 13.7 (p95 15.5) | Per-pixel OKLab round trip and gamut mapping made allocation-free (inline arithmetic, scratch `Float64Array`), consecutive identical pixels reuse the previous result. Still above the 10 ms low-class target on the noisy bench canvas (about 8.5 ms on smoother content). |

Both changes keep exactly the same arithmetic, including `Math.cbrt` and `Math.pow(x, 3)`, so output is bit-identical to the previous implementation: verified by rendering old and new implementations on the same canvas (several hue, chroma and lightness settings, including out-of-gamut cases) and comparing every float, 0 differences. All `tests/engine` tests pass unchanged, so no determinism hash was touched.

### Ops left as-is
- `color_shift` is 1.4x its target, below the 2x threshold at which a WASM recommendation is required. The remaining time is three `cbrt` and three `pow` calls per pixel plus the ~2 ms pipeline floor; replacing `pow(x, 3)` with `x*x*x` would risk changing output bits. Recommendation: reclassify it as cost `medium` (40 ms) rather than optimise further.
- `scatter` (already bounded and reclassified `medium`): 21.9 ms at count 2000, within target.
- All `high` ops (warp, organic_growth, pixel_sort, glow, reflection, brush_texture) are far below their 150 ms target; none was touched.

### WASM decision
No op exceeds its target by more than 2x, and the worst-case round (8 ops, 3 high) takes about 60 ms at 256² against a 1.2 s bar. Rust/WASM is not justified by the numbers, so none was added. Note the 4x scaling assumption for 512² holds loosely; `smudge` (130-290 ms across runs at 512², about 30-40 ms at 256² so close to its 40 ms target) and `color_mutate` (100-140 ms at 512²) are the slowest and the first candidates if a future change makes them heavier; run-to-run noise on this machine is roughly +-30%.
