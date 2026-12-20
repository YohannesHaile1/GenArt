import { coerceNumber } from "./params";
import type { OpCall, Rect, Region, TechniqueDef, TechniqueStep } from "../shared/types";

export const MAX_HIGH_COST_PER_ROUND = 3;
export const MAX_EXPANDED_OPS = 16;
const PREFIX = "technique:";

export interface Expanded { calls: OpCall[]; error?: string }

export function regionBounds(r: Region | undefined): Rect {
  const all: Rect = { x: 0, y: 0, w: 100, h: 100 };
  if (!r || typeof r !== "object") return all;
  if (r.kind === "rect" || r.kind === "ellipse") return { ...r.rect };
  if (r.kind === "polygon" && Array.isArray(r.points) && r.points.length > 0) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of r.points) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  return all;
}

const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

function subst(v: unknown, args: Record<string, unknown>, names: ReadonlySet<string>): { v: unknown; drop: boolean } {
  if (typeof v === "string" && v.startsWith("$")) {
    const n = v.slice(1);
    if (names.has(n) && Object.prototype.hasOwnProperty.call(args, n) && args[n] !== undefined) return { v: args[n], drop: false };
    return { v: undefined, drop: true };
  }
  if (Array.isArray(v)) return { v: v.map((x) => { const s = subst(x, args, names); return s.drop ? x : s.v; }), drop: false };
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (UNSAFE.has(k)) continue;
      const s = subst(x, args, names);
      if (!s.drop) out[k] = s.v;
    }
    return { v: out, drop: false };
  }
  return { v, drop: false };
}

function resolveStep(step: TechniqueStep, caller: OpCall, def: TechniqueDef, index: number): OpCall {
  const names = new Set(def.params);
  const args = (caller.params && typeof caller.params === "object" ? caller.params : {}) as Record<string, unknown>;
  const params: Record<string, unknown> = {};
  const sp = step.params && typeof step.params === "object" && !Array.isArray(step.params) ? step.params : {};
  for (const [k, x] of Object.entries(sp)) {
    if (UNSAFE.has(k)) continue;
    const s = subst(x, args, names);
    if (!s.drop) params[k] = s.v;
  }
  const out: OpCall = { op: step.op, params };
  const cb = regionBounds(caller.region);
  const sr = step.region;
  if (sr === undefined || sr === "$region") {
    if (caller.region) out.region = caller.region;
  } else if (typeof sr === "object" && sr !== null && "relative" in sr) {
    const r = sr.relative;
    out.region = { kind: "rect", rect: { x: cb.x + (r.x / 100) * cb.w, y: cb.y + (r.y / 100) * cb.h, w: (r.w / 100) * cb.w, h: (r.h / 100) * cb.h } };
  } else {
    out.region = sr;
  }
  let so: number | undefined;
  if (typeof step.opacity === "string") {
    const sv = subst(step.opacity, args, names);
    so = sv.drop ? undefined : coerceNumber(sv.v);
  } else so = coerceNumber(step.opacity);
  const co = coerceNumber(caller.opacity);
  if (so !== undefined || co !== undefined) out.opacity = (so ?? 1) * (co ?? 1);
  const blend = step.blend ?? caller.blend;
  if (blend !== undefined) out.blend = blend;
  const base = coerceNumber(caller.seedOffset) ?? 0;
  out.seedOffset = base * 31 + index;
  return out;
}

export function expandCall(call: OpCall, library: TechniqueDef[], opts?: { maxDepth?: number; maxOps?: number }): Expanded {
  const maxDepth = opts?.maxDepth ?? 3;
  const maxOps = opts?.maxOps ?? MAX_EXPANDED_OPS;
  const lib = Array.isArray(library) ? library : [];
  if (!call || typeof call !== "object" || typeof call.op !== "string" || !call.op.startsWith(PREFIX)) return { calls: [call] };
  const out: OpCall[] = [];
  const walk = (c: OpCall, path: string[]): string | undefined => {
    const name = c.op.slice(PREFIX.length);
    if (path.includes(name)) return `technique cycle: ${[...path, name].join("→")}`;
    if (path.length >= maxDepth) return "technique too deep";
    const def = lib.find((t) => t && t.name === name);
    if (!def) return `unknown technique: ${name}`;
    const steps = Array.isArray(def.steps) ? def.steps : [];
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (!step || typeof step.op !== "string") return `technique ${name}: invalid step`;
      const r = resolveStep(step, c, def, i);
      if (r.op.startsWith(PREFIX)) {
        const err = walk(r, [...path, name]);
        if (err) return err;
      } else {
        out.push(r);
      }
      if (out.length > maxOps) return "technique expands to too many ops";
    }
    return undefined;
  };
  const error = walk(call, []);
  return error ? { calls: [], error } : { calls: out };
}
