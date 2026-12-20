import type { OperationSpec } from "../../registry";
import { blur3, sampleBilinearData } from "../../filters";

export const glow: OperationSpec<{ threshold: number; radius: number; intensity: number; tint: [number, number, number] }> = {
  name: "glow",
  family: "expression",
  summary: "Bloom: bright areas bleed a soft halo (added over the canvas).",
  params: {
    threshold: { type: "number", default: 0.6, min: 0, max: 1, desc: "luma above which pixels glow" },
    radius: { type: "number", default: 4, min: 0.5, max: 20, desc: "halo radius in canvas units" },
    intensity: { type: "number", default: 0.8, min: 0, max: 2, desc: "halo strength" },
    tint: { type: "color", default: "#ffffff", desc: "halo tint (#rrggbb or p0..p7); white = untinted" },
  },
  cost: "high",
  mode: "paint",
  defaultBlend: "add",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const src = ctx.buf.data;
    const sigma = ctx.px(p.radius) * 0.75;
    const thr = p.threshold;
    const inv = 1 / Math.max(1 - thr, 0.05);
    const bright = (i: number, out: Float32Array, o: number, wt: number): void => {
      const l = 0.2126 * (src[i] as number) + 0.7152 * (src[i + 1] as number) + 0.0722 * (src[i + 2] as number);
      const k = l > thr ? Math.min(1, (l - thr) * inv) : 0;
      out[o] = (out[o] as number) + (src[i] as number) * k * wt;
      out[o + 1] = (out[o + 1] as number) + (src[i + 1] as number) * k * wt;
      out[o + 2] = (out[o + 2] as number) + (src[i + 2] as number) * k * wt;
    };
    const gain = p.intensity;
    const [tr, tg, tb] = p.tint;

    if (ctx.px(p.radius) > 8) {
      const hw = (w + 1) >> 1, hh = (h + 1) >> 1;
      const lo = ctx.temp(3), out = ctx.temp(4);
      lo.fill(0, 0, hw * hh * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) bright((y * w + x) * 4, lo, ((y >> 1) * hw + (x >> 1)) * 4, 0.25);
      }
      blur3(lo, out, hw, hh, sigma / 2, ctx.temp(1), ctx.temp(2), ctx.temp(0));
      const s = new Float32Array(4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          sampleBilinearData(out, hw, hh, (x - 0.5) / 2, (y - 0.5) / 2, s);
          const o = (y * w + x) * 4;
          layer[o] = Math.min(1, (s[0] as number) * gain * tr);
          layer[o + 1] = Math.min(1, (s[1] as number) * gain * tg);
          layer[o + 2] = Math.min(1, (s[2] as number) * gain * tb);
          layer[o + 3] = 1;
        }
      }
      return;
    }
    const br = ctx.temp(3);
    br.fill(0, 0, w * h * 4);
    for (let i = 0; i < w * h * 4; i += 4) bright(i, br, i, 1);
    blur3(br, layer, w, h, sigma, ctx.temp(1), ctx.temp(2), ctx.temp(0));
    for (let i = 0; i < w * h * 4; i += 4) {
      layer[i] = Math.min(1, (layer[i] as number) * gain * tr);
      layer[i + 1] = Math.min(1, (layer[i + 1] as number) * gain * tg);
      layer[i + 2] = Math.min(1, (layer[i + 2] as number) * gain * tb);
      layer[i + 3] = 1;
    }
  },
};
