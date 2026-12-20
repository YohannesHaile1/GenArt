import type { OperationSpec } from "../../registry";

const SHIFT = 1048576; // 2^20: key quantisation and index both fit in 20 bits

export const pixelSort: OperationSpec<{ angle: string; thresholdLo: number; thresholdHi: number; key: string; reverse: boolean }> = {
  name: "pixel_sort",
  family: "expression",
  summary: "Glitch-sort runs of pixels along an axis by luma, hue or saturation.",
  params: {
    angle: { type: "enum", enum: ["0", "90", "180", "270"], default: "0", desc: "sort direction in degrees (90 = vertical, downward)" },
    thresholdLo: { type: "number", default: 0.25, min: 0, max: 1, desc: "lowest key value included in sorted runs" },
    thresholdHi: { type: "number", default: 0.8, min: 0, max: 1, desc: "highest key value included in sorted runs" },
    key: { type: "enum", enum: ["luma", "hue", "saturation"], default: "luma", desc: "what to sort by" },
    reverse: { type: "bool", default: false, desc: "sort descending instead of ascending" },
  },
  cost: "high",
  mode: "filter",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const src = ctx.buf.data;
    layer.set(src);
    for (let i = 3; i < layer.length; i += 4) layer[i] = 1;

    const ang = Number(p.angle);
    const horizontal = ang === 0 || ang === 180;
    const forward = ang === 0 || ang === 90;
    const lines = horizontal ? h : w;
    const len = horizontal ? w : h;
    const keys = new Float32Array(len);
    const packed = new Float64Array(len);
    const lo = p.thresholdLo, hi = p.thresholdHi;

    for (let line = 0; line < lines; line++) {
      // Pixel index of position t along the line (t = 0 is where the sort starts).
      const base = horizontal ? line * w : line;
      const stride = horizontal ? 1 : w;
      const at = (t: number): number => (base + (forward ? t : len - 1 - t) * stride) * 4;

      for (let t = 0; t < len; t++) {
        const i = at(t);
        const r = src[i] as number, g = src[i + 1] as number, b = src[i + 2] as number;
        let k: number;
        if (p.key === "luma") k = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        else {
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
          if (p.key === "saturation") k = mx > 1e-6 ? d / mx : 0;
          else if (d < 1e-6) k = 0;
          else {
            let hh: number;
            if (mx === r) hh = ((g - b) / d + 6) % 6;
            else if (mx === g) hh = (b - r) / d + 2;
            else hh = (r - g) / d + 4;
            k = hh / 6;
          }
        }
        keys[t] = k;
      }

      let t = 0;
      while (t < len) {
        if ((keys[t] as number) < lo || (keys[t] as number) > hi) { t++; continue; }
        let e = t;
        while (e < len && (keys[e] as number) >= lo && (keys[e] as number) <= hi) e++;
        const n = e - t;
        if (n > 1) {
          for (let j = 0; j < n; j++) {
            const q = Math.min(SHIFT - 1, Math.max(0, Math.round((keys[t + j] as number) * (SHIFT - 1))));
            packed[j] = q * SHIFT + j;
          }
          const view = packed.subarray(0, n);
          view.sort();
          for (let j = 0; j < n; j++) {
            const from = (view[reverse(p.reverse, j, n)] as number) % SHIFT;
            const si = at(t + from), di = at(t + j);
            layer[di] = src[si] as number; layer[di + 1] = src[si + 1] as number; layer[di + 2] = src[si + 2] as number;
          }
        }
        t = e;
      }
    }
  },
};

function reverse(rev: boolean, j: number, n: number): number {
  return rev ? n - 1 - j : j;
}
