import { STAGES } from "../shared/types";
import { MAX_POLY_POINTS } from "../engine/region";
import type {
  ArtistTurn, BlendMode, OpCall, Point, Rect, Region, Stage, TechniqueDef, TechniqueStep, Verdict,
} from "../shared/types";

export interface ValidationCtx { opNames: ReadonlySet<string>; techniques: readonly TechniqueDef[] }
export interface ValidatedTurn { turn: ArtistTurn; skipped: string[] }

export const MAX_OPS = 8;
export const MAX_THOUGHT = 240;
const MAX_REASON = 160;
const MAX_VERDICT_REASON = 240;
export const MAX_STEPS = 8;
export const MAX_DEFINE = 4;
export const MAX_DEPTH = 3;
const COORD_MIN = -10;
const COORD_MAX = 110;
const NAME_RE = /^[a-z][a-z0-9-]{0,31}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const PREFIX = "technique:";
const BLENDS: ReadonlySet<string> = new Set(["normal", "multiply", "screen", "overlay", "soft_light", "add", "lighten", "darken"]);

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** Finite number from a number or numeric string; otherwise undefined. */
function num(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const coord = (n: number): number => clamp(n, COORD_MIN, COORD_MAX);

function text(v: unknown, max: number): string {
  if (v === undefined || v === null) return "";
  const s = typeof v === "string" ? v : typeof v === "object" ? "" : String(v);
  return s.length > max ? s.slice(0, max) : s;
}

function sanitizeRect(raw: unknown): Rect | undefined {
  if (!isRec(raw)) return undefined;
  const x = num(raw.x), y = num(raw.y), w = num(raw.w), h = num(raw.h);
  if (x === undefined || y === undefined || w === undefined || h === undefined) return undefined;
  return { x: coord(x), y: coord(y), w: clamp(w, 0, COORD_MAX - COORD_MIN), h: clamp(h, 0, COORD_MAX - COORD_MIN) };
}

/** Returns a clean Region, or an error string. */
function sanitizeRegion(raw: Rec): Region | string {
  const kind = typeof raw.kind === "string" ? raw.kind.toLowerCase() : "";
  const feather = num(raw.feather);
  const f = feather === undefined ? {} : { feather: clamp(feather, 0, 50) };
  if (kind === "all") return { kind: "all" };
  if (kind === "rect" || kind === "ellipse") {
    const rect = sanitizeRect(raw.rect);
    if (!rect) return `bad ${kind} region`;
    return { kind, rect, ...f };
  }
  if (kind === "polygon") {
    if (!Array.isArray(raw.points)) return "polygon region has no points";
    const n = raw.points.length;
    if (n < 3 || n > MAX_POLY_POINTS) return `polygon has ${n} points (need 3-${MAX_POLY_POINTS})`;
    const points: Point[] = [];
    for (const p of raw.points) {
      const x = isRec(p) ? num(p.x) : undefined;
      const y = isRec(p) ? num(p.y) : undefined;
      if (x === undefined || y === undefined) return "bad polygon point";
      points.push({ x: coord(x), y: coord(y) });
    }
    return { kind: "polygon", points, ...f };
  }
  return "bad region kind";
}

function sanitizeParams(raw: unknown): Rec | undefined {
  if (raw === undefined || raw === null) return {};
  return isRec(raw) ? raw : undefined;
}

function sanitizeOps(raw: unknown, ctx: ValidationCtx, skipped: string[]): OpCall[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) { skipped.push("ops ignored: not an array"); return []; }
  let items = raw;
  if (items.length > MAX_OPS) {
    skipped.push(`${items.length - MAX_OPS} ops dropped (max ${MAX_OPS} per round)`);
    items = items.slice(0, MAX_OPS);
  }
  const known = new Set(ctx.techniques.map((t) => t.name));
  const out: OpCall[] = [];
  items.forEach((item, i) => {
    if (!isRec(item)) { skipped.push(`op ${i + 1}: not an object`); return; }
    const name = typeof item.op === "string" ? item.op.trim() : "";
    const okName = name.startsWith(PREFIX) ? known.has(name.slice(PREFIX.length)) : ctx.opNames.has(name);
    if (!okName) { skipped.push(`unknown op: ${name || text(item.op, 40) || "(missing)"}`); return; }
    const params = sanitizeParams(item.params);
    if (!params) { skipped.push(`${name}: params is not an object`); return; }
    const call: OpCall = { op: name, params };
    if (item.region !== undefined && item.region !== null) {
      if (!isRec(item.region)) { skipped.push(`${name}: bad region`); return; }
      const r = sanitizeRegion(item.region);
      if (typeof r === "string") { skipped.push(`${name}: ${r}`); return; }
      call.region = r;
    }
    const opacity = num(item.opacity);
    if (opacity !== undefined) call.opacity = clamp(opacity, 0, 1);
    if (typeof item.blend === "string" && BLENDS.has(item.blend)) call.blend = item.blend as BlendMode;
    const seed = num(item.seedOffset);
    if (seed !== undefined) call.seedOffset = Math.trunc(seed);
    out.push(call);
  });
  return out;
}

function sanitizeStep(raw: unknown, own: string, known: ReadonlySet<string>, opNames: ReadonlySet<string>): TechniqueStep | string {
  if (!isRec(raw)) return "step is not an object";
  const op = typeof raw.op === "string" ? raw.op.trim() : "";
  if (op.startsWith(PREFIX)) {
    const ref = op.slice(PREFIX.length);
    if (ref === own) return "technique references itself";
    if (!known.has(ref)) return `step uses unknown technique: ${ref}`;
  } else if (!opNames.has(op)) {
    return `step uses unknown op: ${op || "(missing)"}`;
  }
  const params = sanitizeParams(raw.params);
  if (!params) return "step params is not an object";
  const step: TechniqueStep = { op, params };
  const sr = raw.region;
  if (sr === "$region") step.region = "$region";
  else if (isRec(sr) && "relative" in sr) {
    const rel = sanitizeRect(sr.relative);
    if (!rel) return "bad relative region";
    step.region = { relative: rel };
  } else if (isRec(sr)) {
    const r = sanitizeRegion(sr);
    if (typeof r === "string") return r;
    step.region = r;
  } else if (sr !== undefined && sr !== null) return "bad step region";
  if (typeof raw.opacity === "string" && raw.opacity.startsWith("$")) step.opacity = raw.opacity;
  else {
    const o = num(raw.opacity);
    if (o !== undefined) step.opacity = clamp(o, 0, 1);
  }
  if (typeof raw.blend === "string" && BLENDS.has(raw.blend)) step.blend = raw.blend as BlendMode;
  const seed = num(raw.seedOffset);
  if (seed !== undefined) step.seedOffset = Math.trunc(seed);
  return step;
}

function techniqueDepth(def: TechniqueDef, lib: ReadonlyMap<string, TechniqueDef>, seen: ReadonlySet<string>): number {
  let d = 0;
  for (const s of def.steps) {
    if (!s.op.startsWith(PREFIX)) continue;
    const ref = s.op.slice(PREFIX.length);
    const sub = lib.get(ref);
    if (!sub || seen.has(ref)) return Infinity; // cycle or unresolved
    d = Math.max(d, techniqueDepth(sub, lib, new Set([...seen, ref])));
  }
  return d + 1;
}

function sanitizeTechniques(raw: unknown, ctx: ValidationCtx, skipped: string[]): TechniqueDef[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) { skipped.push("defineTechniques ignored: not an array"); return undefined; }
  let items = raw;
  if (items.length > MAX_DEFINE) {
    skipped.push(`${items.length - MAX_DEFINE} technique definitions dropped (max ${MAX_DEFINE} per round)`);
    items = items.slice(0, MAX_DEFINE);
  }
  const lib = new Map<string, TechniqueDef>(ctx.techniques.map((t) => [t.name, t]));
  const out: TechniqueDef[] = [];
  for (const item of items) {
    const label = isRec(item) ? text(item.name, 40) || "(unnamed)" : "(invalid)";
    const fail = (why: string): void => { skipped.push(`technique ${label}: ${why}`); };
    if (!isRec(item)) { fail("not an object"); continue; }
    const name = typeof item.name === "string" ? item.name : "";
    if (!NAME_RE.test(name)) { fail("bad name (kebab-case, max 32 chars)"); continue; }
    if (!Array.isArray(item.steps) || item.steps.length === 0) { fail("no steps"); continue; }
    if (item.steps.length > MAX_STEPS) { fail(`too many steps (${item.steps.length}, max ${MAX_STEPS})`); continue; }
    const known = new Set(lib.keys());
    const steps: TechniqueStep[] = [];
    let bad: string | undefined;
    for (const s of item.steps) {
      const r = sanitizeStep(s, name, known, ctx.opNames);
      if (typeof r === "string") { bad = r; break; }
      steps.push(r);
    }
    if (bad) { fail(bad); continue; }
    const params = Array.isArray(item.params) ? item.params.filter((p): p is string => typeof p === "string") : [];
    const def: TechniqueDef = { name, description: text(item.description, 200), params, steps };
    const depth = techniqueDepth(def, new Map(lib).set(name, def), new Set([name]));
    if (depth > MAX_DEPTH) { fail(`nesting too deep (max ${MAX_DEPTH})`); continue; }
    lib.set(name, def);
    out.push(def);
  }
  return out.length ? out : undefined;
}

function reasonObj(raw: unknown): { reason: string } | undefined {
  if (raw === undefined || raw === null || raw === false) return undefined;
  if (typeof raw === "string") return { reason: text(raw, MAX_REASON) };
  if (isRec(raw)) return { reason: text(raw.reason, MAX_REASON) };
  return { reason: "" };
}

function sanitizeFinish(raw: unknown, skipped: string[]): { verdict: Verdict } {
  const v = isRec(raw) && isRec(raw.verdict) ? raw.verdict : undefined;
  const r = v ? num(v.rating) : undefined;
  if (r === undefined) skipped.push("finish: rating missing, defaulted to 3");
  return {
    verdict: {
      rating: (r === undefined ? 3 : clamp(Math.round(r), 1, 5)) as Verdict["rating"],
      reason: v ? text(v.reason, MAX_VERDICT_REASON) : "",
    },
  };
}

/** Lenient validation of one AI turn. Never throws; bad parts become `skipped` notes. */
export function validateTurn(raw: unknown, ctx: ValidationCtx): ValidatedTurn | { error: string } {
  try {
    if (!isRec(raw)) return { error: "not an object" };
    const stage = typeof raw.stage === "string" ? raw.stage.trim().toLowerCase() : "";
    if (!(STAGES as readonly string[]).includes(stage)) return { error: "bad stage" };
    const skipped: string[] = [];
    const turn: ArtistTurn = { stage: stage as Stage, thought: text(raw.thought, MAX_THOUGHT), ops: [] };

    if (raw.palette !== undefined && raw.palette !== null) {
      if (!Array.isArray(raw.palette)) skipped.push("palette ignored: not an array");
      else {
        const colors = raw.palette
          .filter((c): c is string => typeof c === "string" && HEX_RE.test(c.trim()))
          .map((c) => c.trim());
        const dropped = raw.palette.length - colors.length;
        if (dropped > 0) skipped.push(`${dropped} invalid palette color(s) dropped`);
        if (colors.length < 2) skipped.push("palette ignored: fewer than 2 valid colors");
        else {
          if (colors.length > 8) skipped.push(`palette truncated to 8 colors (was ${colors.length})`);
          turn.palette = colors.slice(0, 8);
        }
      }
    }

    turn.ops = sanitizeOps(raw.ops, ctx, skipped);

    const defs = sanitizeTechniques(raw.defineTechniques, ctx, skipped);
    if (defs) turn.defineTechniques = defs;
    if (Array.isArray(raw.retireTechniques)) {
      const names = raw.retireTechniques.filter((n): n is string => typeof n === "string");
      if (names.length) turn.retireTechniques = names;
    }
    if (raw.requestLook === true || raw.requestLook === "true") turn.requestLook = true;
    const cd = reasonObj(raw.changeDirection);
    if (cd) turn.changeDirection = cd;
    const fs = reasonObj(raw.freshStart);
    if (fs) turn.freshStart = fs;
    if (raw.finish !== undefined && raw.finish !== null && raw.finish !== false) {
      turn.finish = sanitizeFinish(raw.finish, skipped);
    }
    return { turn, skipped };
  } catch (e) {
    return { error: `validation failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}
