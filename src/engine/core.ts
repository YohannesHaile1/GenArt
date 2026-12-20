import type { CanvasSummary, Color, OpCall, OpResult, TechniqueDef } from "../shared/types";
import { createRng, type Rng } from "../shared/rng";
import { createNoise } from "../shared/noise";
import { hexToLinear, type LinearColor } from "../shared/color";
import { executeCall } from "./execute";
import { clearBuffer, createBuffer, ScratchPool, type PixelBuffer } from "./buffer";

export interface RunOpsRequest { round: number; calls: OpCall[]; palette: Color[]; techniques: TechniqueDef[] }
export interface RunOpsResult { results: OpResult[]; summary: CanvasSummary }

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
    const palette: LinearColor[] = [];
    for (const c of req.palette) {
      try { palette.push(hexToLinear(c)); } catch { /* skip malformed palette entries */ }
    }
    const env = { buf: this.buf, pool: this.pool, noiseFor: (r: Rng) => createNoise(r.fork(0x6e6f)), palette };
    req.calls.forEach((call, index) => {
      const rng = this.root.fork(req.round * 1000 + index + (call.seedOffset ?? 0));
      const result = executeCall(env, call, index, rng);
      results.push(result);
      if (!result.ok) return;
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
