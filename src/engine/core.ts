import type { CanvasSummary, Color, OpCall, OpResult, TechniqueDef } from "../shared/types";
import { createRng, type Rng } from "../shared/rng";
import { createNoise } from "../shared/noise";
import { hexToLinear, type LinearColor } from "../shared/color";
import { executeCall } from "./execute";
import { getOp } from "./registry";
import { expandCall, MAX_HIGH_COST_PER_ROUND } from "./techniques";
import { summarize } from "./analysis";
import { coerceNumber } from "./params";
import { clearBuffer, createBuffer, ScratchPool, type PixelBuffer } from "./buffer";

export interface RunOpsRequest { round: number; calls: OpCall[]; palette: Color[]; techniques: TechniqueDef[] }
export interface SummaryResult { summary: CanvasSummary; hasBaseline: boolean }
export interface RunOpsResult { results: OpResult[]; summary: CanvasSummary }

export class EngineCore {
  readonly buf: PixelBuffer;
  private readonly pool: ScratchPool;
  private readonly root: Rng;
  private prev64: Float32Array | null = null;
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
    const slots: (LinearColor | undefined)[] = [];
    for (const c of Array.isArray(req?.palette) ? req.palette : []) {
      try { slots.push(hexToLinear(c)); } catch { slots.push(undefined); }
    }
    const palette = slots.filter((c): c is LinearColor => c !== undefined);
    const env = { buf: this.buf, pool: this.pool, noiseFor: (r: Rng) => createNoise(r.fork(0x6e6f)), palette, paletteSlots: slots };
    const calls: unknown[] = Array.isArray(req?.calls) ? req.calls : [];
    const library = Array.isArray(req?.techniques) ? req.techniques : [];
    // Expand techniques; keep exactly one OpResult per ORIGINAL call index.
    interface Item { origin: number; call: OpCall; off: number; step?: number }
    const items: Item[] = [];
    const early = new Map<number, OpResult>();
    const isTech = new Set<number>();
    calls.forEach((raw, index) => {
      if (typeof raw !== "object" || raw === null) { early.set(index, { index, ok: false, error: "invalid call", ms: 0 }); return; }
      const call = raw as OpCall;
      try {
        if (typeof call.op === "string" && call.op.startsWith("technique:")) {
          isTech.add(index);
          const ex = expandCall(call, library);
          if (ex.error) { early.set(index, { index, ok: false, error: `${call.op}: ${ex.error}`, ms: 0 }); return; }
          ex.calls.forEach((c, step) => items.push({ origin: index, call: c, off: coerceNumber(call.seedOffset) ?? 0, step }));
        } else {
          items.push({ origin: index, call, off: coerceNumber(call.seedOffset) ?? 0 });
        }
      } catch (e) {
        early.set(index, { index, ok: false, error: e instanceof Error ? e.message : String(e), ms: 0 });
      }
    });
    // High-cost cap, in execution order.
    let high = 0;
    const perOrigin = new Map<number, OpResult[]>();
    const push = (origin: number, r: OpResult): void => {
      const l = perOrigin.get(origin);
      if (l) l.push(r); else perOrigin.set(origin, [r]);
    };
    const isHigh = (it: Item): boolean => {
      const spec = typeof it.call.op === "string" ? getOp(it.call.op) : undefined;
      return spec?.cost === "high";
    };
    for (let g = 0; g < items.length;) {
      let end = g;
      while (end < items.length && (items[end] as Item).origin === (items[g] as Item).origin) end++;
      const group = items.slice(g, end);
      g = end;
      const origin = (group[0] as Item).origin;
      const need = group.filter(isHigh).length;
      const defer = high + need > MAX_HIGH_COST_PER_ROUND;
      if (defer) {
        // Atomic: no step of this call paints.
        push(origin, { index: origin, ok: false, error: "deferred: too many high-cost ops this round", ms: 0 });
        continue;
      }
      high += need;
      for (const it of group) {
        let result: OpResult;
        try {
          const base = this.root.fork((Number(req.round) || 0) * 1000 + it.origin + it.off);
          const rng = it.step === undefined ? base : base.fork(it.step);
          result = executeCall(env, it.call, it.origin, rng);
        } catch (e) {
          result = { index: it.origin, ok: false, error: e instanceof Error ? e.message : String(e), ms: 0 };
        }
        push(it.origin, result);
        if (!result.ok) continue;
        try {
          this.onFrame?.(this.buf);
        } catch (e) {
          console.warn("onFrame callback failed", e);
        }
      }
    }
    calls.forEach((raw, index) => {
      const e = early.get(index);
      if (e) { results.push(e); return; }
      const rs = perOrigin.get(index) ?? [];
      const bad = rs.find((r) => !r.ok);
      const ms = rs.reduce((a, r) => a + r.ms, 0);
      if (!bad) results.push({ index, ok: true, ms });
      else results.push({ index, ok: false, error: isTech.has(index) ? `${String((raw as OpCall).op)}: ${bad.error ?? "failed"}` : (bad.error ?? "failed"), ms });
    });
    return { results, summary: this.summary() };
  }

  /**
   * Baseline API (choice a): `changedSinceLast` is measured against the baseline captured at the
   * last summary({ markLook: true }). Plain summary() never moves the baseline, so extra or
   * worker-driven summaries cannot reset "since the last look". Use hasBaseline() to know whether
   * `changed` is meaningful (pass it to describe()).
   */
  summary(opts?: { markLook?: boolean }): CanvasSummary {
    const { summary, cur64 } = summarize(this.buf, this.prev64);
    if (opts?.markLook === true) this.prev64 = cur64;
    return summary;
  }

  /** Client-facing form: hasBaseline reflects the state BEFORE this call's markLook advances it. */
  summaryWithBaseline(opts?: { markLook?: boolean }): SummaryResult {
    const hasBaseline = this.prev64 !== null;
    return { summary: this.summary(opts), hasBaseline };
  }

  hasBaseline(): boolean { return this.prev64 !== null; }

  fresh(color: Color): void {
    clearBuffer(this.buf, hexToLinear(color), 1);
  }
}
