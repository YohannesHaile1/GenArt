import type { CanvasSummary, Color, OpCall, OpResult, TechniqueDef } from "../shared/types";
import { createRng, type Rng } from "../shared/rng";
import { createNoise } from "../shared/noise";
import { hexToLinear } from "../shared/color";
import { clearBuffer, createBuffer, ScratchPool, type PixelBuffer } from "./buffer";

export interface RunOpsRequest { round: number; calls: OpCall[]; palette: Color[]; techniques: TechniqueDef[] }
export interface RunOpsResult { results: OpResult[]; summary: CanvasSummary }

interface OpContext { buf: PixelBuffer; pool: ScratchPool; rng: Rng; call: OpCall }
type OpFn = (ctx: OpContext) => void;

/** Temporary op: fills the canvas with colored fbm noise. Removed in P2-T1. */
const noise_test: OpFn = ({ buf, rng }) => {
  const noise = createNoise(rng.fork(1));
  const ox = rng.range(0, 100);
  const oy = rng.range(0, 100);
  const hue = [rng.next(), rng.next(), rng.next()];
  const { width: w, height: h, data } = buf;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = noise.fbm(ox + (x / w) * 4, oy + (y / h) * 4, 4) * 0.5 + 0.5;
      const i = (y * w + x) * 4;
      data[i] = Math.min(1, v * (0.3 + (hue[0] as number)));
      data[i + 1] = Math.min(1, v * (0.3 + (hue[1] as number)));
      data[i + 2] = Math.min(1, v * (0.3 + (hue[2] as number)));
      data[i + 3] = 1;
    }
  }
};

const OPS: Record<string, OpFn | undefined> = { noise_test };

export class EngineCore {
  readonly buf: PixelBuffer;
  private readonly pool: ScratchPool;
  private readonly root: Rng;
  private readonly onFrame: ((buf: PixelBuffer) => void) | undefined;

  constructor(opts: { size: 256 | 512; seed: number; onFrame?: (buf: PixelBuffer) => void }) {
    this.buf = createBuffer(opts.size, opts.size);
    clearBuffer(this.buf, [0, 0, 0], 1);
    this.pool = new ScratchPool(opts.size, opts.size);
    this.root = createRng(opts.seed);
    this.onFrame = opts.onFrame;
  }

  runOps(req: RunOpsRequest): RunOpsResult {
    const results: OpResult[] = [];
    req.calls.forEach((call, index) => {
      const fn = Object.prototype.hasOwnProperty.call(OPS, call.op) ? OPS[call.op] : undefined;
      if (!fn) {
        results.push({ index, ok: false, error: `unknown op: ${call.op}`, ms: 0 });
        return;
      }
      const t0 = performance.now();
      try {
        const rng = this.root.fork(req.round * 1000 + index + (call.seedOffset ?? 0));
        fn({ buf: this.buf, pool: this.pool, rng, call });
      } catch (e) {
        results.push({ index, ok: false, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 });
        return;
      }
      results.push({ index, ok: true, ms: performance.now() - t0 });
      try {
        this.onFrame?.(this.buf);
      } catch (e) {
        console.warn("onFrame callback failed", e);
      }
    });
    return { results, summary: this.summary() };
  }

  /** Stub summary; the real analysis lands in P2-T7. */
  summary(): CanvasSummary {
    const d = this.buf.data;
    let sum = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      sum += 0.2126 * (d[i] as number) + 0.7152 * (d[i + 1] as number) + 0.0722 * (d[i + 2] as number);
    }
    return { meanLuma: n ? sum / n : 0, contrast: 0, dominant: [], grid: [], emptiness: 0, changedSinceLast: 0 };
  }

  fresh(color: Color): void {
    clearBuffer(this.buf, hexToLinear(color), 1);
  }
}
