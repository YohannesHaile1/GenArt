import type { CanvasSummary } from "../shared/types";
import { linearToHex, linearToOklab } from "../shared/color";
import { downsample, type PixelBuffer } from "./buffer";

const N = 64;
const CELL = N / 4;
const BUSY_GAIN = 4;      // full-contrast edge on every other pixel of a cell saturates busy
const EMPTY_BELOW = 0.05;

/** Cheap canvas analysis on a 64x64 downsample. cur64 (linear RGB) feeds the next call's changedSinceLast. */
export function summarize(buf: PixelBuffer, prev64: Float32Array | null): { summary: CanvasSummary; cur64: Float32Array } {
  const small = downsample(buf, N);
  const d = small.data;
  const cur64 = new Float32Array(N * N * 3);
  const L = new Float32Array(N * N);
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  let sumL = 0;
  const cellRGB = new Float64Array(16 * 3);
  for (let i = 0; i < N * N; i++) {
    const r = d[i * 4] as number;
    const g = d[i * 4 + 1] as number;
    const b = d[i * 4 + 2] as number;
    cur64[i * 3] = r; cur64[i * 3 + 1] = g; cur64[i * 3 + 2] = b;
    const lab = linearToOklab([r, g, b]);
    L[i] = lab[0];
    sumL += lab[0];
    const q = (v: number, lo: number, hi: number): number => Math.min(3, Math.max(0, Math.floor(((v - lo) / (hi - lo)) * 4)));
    const key = q(lab[0], 0, 1) * 16 + q(lab[1], -0.4, 0.4) * 4 + q(lab[2], -0.4, 0.4);
    const e = bins.get(key);
    if (e) { e.n++; e.r += r; e.g += g; e.b += b; } else bins.set(key, { n: 1, r, g, b });
    const cell = (Math.floor((i / N) / CELL)) * 4 + Math.floor((i % N) / CELL);
    cellRGB[cell * 3] = (cellRGB[cell * 3] as number) + r;
    cellRGB[cell * 3 + 1] = (cellRGB[cell * 3 + 1] as number) + g;
    cellRGB[cell * 3 + 2] = (cellRGB[cell * 3 + 2] as number) + b;
  }
  const total = N * N;
  const meanLuma = sumL / total;
  let varL = 0;
  const cellL = new Float64Array(16);
  const cellEdge = new Float64Array(16);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const l = L[y * N + x] as number;
      varL += (l - meanLuma) ** 2;
      const cell = Math.floor(y / CELL) * 4 + Math.floor(x / CELL);
      cellL[cell] = (cellL[cell] as number) + l;
      if (x === 0 || y === 0 || x === N - 1 || y === N - 1) continue;
      const at = (dx: number, dy: number): number => L[(y + dy) * N + x + dx] as number;
      const gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
      const gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
      cellEdge[cell] = (cellEdge[cell] as number) + Math.hypot(gx, gy) / 4;
    }
  }
  const dominant = [...bins.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 5)
    .map((e) => ({ color: linearToHex([e.r / e.n, e.g / e.n, e.b / e.n]), share: e.n / total }));
  const cellPx = CELL * CELL;
  const grid: CanvasSummary["grid"] = [];
  let empty = 0;
  for (let gy = 0; gy < 4; gy++) {
    const row: CanvasSummary["grid"][number] = [];
    for (let gx = 0; gx < 4; gx++) {
      const c = gy * 4 + gx;
      const busy = Math.min(1, ((cellEdge[c] as number) / cellPx) * BUSY_GAIN);
      if (busy < EMPTY_BELOW) empty++;
      row.push({
        busy,
        luma: (cellL[c] as number) / cellPx,
        hue: linearToHex([(cellRGB[c * 3] as number) / cellPx, (cellRGB[c * 3 + 1] as number) / cellPx, (cellRGB[c * 3 + 2] as number) / cellPx]),
      });
    }
    grid.push(row);
  }
  let changed = 0;
  if (prev64 && prev64.length === cur64.length) {
    let s = 0;
    for (let i = 0; i < cur64.length; i++) s += Math.abs((cur64[i] as number) - (prev64[i] as number));
    changed = Math.min(1, s / cur64.length);
  }
  return {
    summary: { meanLuma, contrast: Math.sqrt(varL / total), dominant, grid, emptiness: empty / 16, changedSinceLast: changed },
    cur64,
  };
}

const f2 = (v: number): string => v.toFixed(2).replace(/^0\./, ".").replace(/^-0\./, "-.");

/** Single-line text for the AI, <= 480 chars. `changed` is only meaningful (and shown) after a first summary. */
export function describe(s: CanvasSummary, hasPrev = s.changedSinceLast > 0): string {
  const parts: string[] = [`luma ${f2(s.meanLuma)} contrast ${f2(s.contrast)}`];
  parts.push("dom " + s.dominant.slice(0, 3).map((d) => `${d.color} ${Math.round(d.share * 100)}%`).join(" "));
  const q = (rs: number, cs: number): number => {
    let t = 0;
    for (let y = rs; y < rs + 2; y++) for (let x = cs; x < cs + 2; x++) t += s.grid[y]?.[x]?.busy ?? 0;
    return t / 4;
  };
  parts.push(`busy TL ${f2(q(0, 0))} TR ${f2(q(0, 2))} BL ${f2(q(2, 0))} BR ${f2(q(2, 2))}`);
  const half = (rs: number, re: number, cs: number, ce: number): number => {
    let t = 0;
    for (let y = rs; y < re; y++) for (let x = cs; x < ce; x++) t += s.grid[y]?.[x]?.luma ?? 0;
    return t / ((re - rs) * (ce - cs));
  };
  const hints: { d: number; text: string }[] = [];
  const axis = (a: number, b: number, na: string, nb: string): void => {
    const delta = a - b;
    if (Math.abs(delta) <= 0.15) return;
    const da = a - s.meanLuma;
    const db = b - s.meanLuma;
    // Name the side that deviates most from the mean; on a tie, the dark one.
    const darkSide = delta < 0 ? na : nb;
    const brightSide = delta < 0 ? nb : na;
    const dd = delta < 0 ? da : db;
    const bb = delta < 0 ? db : da;
    hints.push({ d: Math.abs(delta), text: Math.abs(dd) >= Math.abs(bb) - 0.02 ? `dark-${darkSide}` : `bright-${brightSide}` });
  };
  axis(half(0, 4, 0, 2), half(0, 4, 2, 4), "left", "right");
  axis(half(0, 2, 0, 4), half(2, 4, 0, 4), "top", "bottom");
  hints.sort((a, b) => b.d - a.d);
  if (hints.length) parts.push(hints.slice(0, 2).map((h) => h.text).join(" "));
  parts.push(`empty ${Math.round(s.emptiness * 100)}%`);
  if (hasPrev) parts.push(`changed ${f2(s.changedSinceLast)}`);
  return parts.join(" | ").slice(0, 480);
}
