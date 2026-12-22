import type { BlendMode, OpCall, OpResult } from "../shared/types";
import type { Rng } from "../shared/rng";
import type { Noise2D } from "../shared/noise";
import type { LinearColor } from "../shared/color";
import type { PixelBuffer, ScratchPool } from "./buffer";
import { composite } from "./blend";
import { coerceNumber, validateParams } from "./params";
import { buildMask, validateRegion } from "./region";
import { getOp, type OpContext } from "./registry";
import "./ops";

export interface ExecEnv {
  buf: PixelBuffer;
  pool: ScratchPool;
  noiseFor(rng: Rng): Noise2D;
  /** Valid colors, compact (for ops). */
  palette: LinearColor[];
  /** Index-aligned slots (undefined = malformed/missing) used to resolve "p0".."p7" params. Defaults to palette. */
  paletteSlots?: (LinearColor | undefined)[];
}

const BLENDS: readonly BlendMode[] = ["normal", "multiply", "screen", "overlay", "soft_light", "add", "lighten", "darken"];

/** validate -> mask -> paint/filter into layer -> composite. Never throws; failures become `ok:false` results. */
export function executeCall(env: ExecEnv, call: OpCall, index: number, rng: Rng): OpResult {
  const t0 = performance.now();
  if (typeof call !== "object" || call === null) return { index, ok: false, error: "invalid call", ms: 0 };
  const spec = typeof call.op === "string" ? getOp(call.op) : undefined;
  if (!spec) return { index, ok: false, error: `unknown op: ${String(call.op)}`, ms: 0 };
  try {
    const { buf, pool } = env;
    const { width: w, height: h } = buf;
    const { params } = validateParams(spec.params, call.params, env.paletteSlots ?? env.palette);

    const rawOp = call.opacity === undefined ? undefined : typeof call.opacity === "number" && !Number.isNaN(call.opacity) ? call.opacity : coerceNumber(call.opacity);
    const op = rawOp === undefined ? 1 : Math.min(1, Math.max(0, rawOp));
    const blend: BlendMode = typeof call.blend === "string" && BLENDS.includes(call.blend) ? call.blend : (spec.defaultBlend ?? "normal");
    if (op === 0) return { index, ok: true, ms: performance.now() - t0 };

    const vr = validateRegion(call.region);
    if (!vr.region) return { index, ok: false, error: vr.error ?? "invalid region", ms: performance.now() - t0 };
    const mask = pool.mask();
    buildMask(vr.region, w, h, mask, pool.temp(0));

    const layer = pool.layer();
    layer.fill(0);
    const ctx: OpContext = {
      buf, layer, mask, rng, noise: env.noiseFor(rng), palette: env.palette, w, h, blend,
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
