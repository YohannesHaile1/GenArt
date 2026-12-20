import type { BlendMode, OpCall, OpResult } from "../shared/types";
import type { Rng } from "../shared/rng";
import type { Noise2D } from "../shared/noise";
import type { LinearColor } from "../shared/color";
import type { PixelBuffer, ScratchPool } from "./buffer";
import { composite } from "./blend";
import { validateParams } from "./params";
import { buildMask } from "./region";
import { getOp, type OpContext } from "./registry";
import "./ops";

export interface ExecEnv {
  buf: PixelBuffer;
  pool: ScratchPool;
  noiseFor(rng: Rng): Noise2D;
  palette: LinearColor[];
}

const BLENDS: readonly BlendMode[] = ["normal", "multiply", "screen", "overlay", "soft_light", "add", "lighten", "darken"];

/** validate -> mask -> paint/filter into layer -> composite. Never throws; failures become `ok:false` results. */
export function executeCall(env: ExecEnv, call: OpCall, index: number, rng: Rng): OpResult {
  const t0 = performance.now();
  const spec = getOp(call.op);
  if (!spec) return { index, ok: false, error: `unknown op: ${call.op}`, ms: 0 };
  try {
    const { buf, pool } = env;
    const { width: w, height: h } = buf;
    const { params } = validateParams(spec.params, call.params, env.palette);

    const op = typeof call.opacity === "number" && Number.isFinite(call.opacity) ? Math.min(1, Math.max(0, call.opacity)) : 1;
    const blend: BlendMode = call.blend && BLENDS.includes(call.blend) ? call.blend : (spec.defaultBlend ?? "normal");
    if (op === 0) return { index, ok: true, ms: performance.now() - t0 };

    const mask = pool.mask();
    buildMask(call.region, w, h, mask, pool.temp(0));

    const layer = pool.layer();
    layer.fill(0);
    const ctx: OpContext = {
      buf, layer, mask, rng, noise: env.noiseFor(rng), palette: env.palette, w, h,
      px: (u) => (w / 100) * u,
      temp: (i) => pool.temp(i),
    };
    spec.run(ctx, params);
    composite(buf, layer, mask, op, blend);
    return { index, ok: true, ms: performance.now() - t0 };
  } catch (e) {
    return { index, ok: false, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 };
  }
}
