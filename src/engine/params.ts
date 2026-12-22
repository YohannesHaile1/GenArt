import type { LinearColor } from "../shared/color";
import { hexToLinear } from "../shared/color";
import type { ParamDef, ParamSchema } from "./registry";

const COORD_MIN = -10;
const COORD_MAX = 110;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function coerceNumber(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function resolveColor(v: unknown, palette: readonly (LinearColor | undefined)[]): LinearColor | undefined {
  if (typeof v !== "string") return undefined;
  const m = /^p([0-7])$/i.exec(v);
  if (m) return palette[Number(m[1])];
  try {
    return hexToLinear(v);
  } catch {
    return undefined;
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function point(v: unknown, warn: (m: string) => void, key: string): { x: number; y: number } | undefined {
  if (!isObj(v)) return undefined;
  const x = coerceNumber(v.x);
  const y = coerceNumber(v.y);
  if (x === undefined || y === undefined) return undefined;
  const cx = clamp(x, COORD_MIN, COORD_MAX);
  const cy = clamp(y, COORD_MIN, COORD_MAX);
  if (cx !== x || cy !== y) warn(`${key}: coordinate clamped to ${COORD_MIN}..${COORD_MAX}`);
  return { x: cx, y: cy };
}

/** Returns undefined when the value is unusable (caller falls back to the default). */
function coerce(key: string, def: ParamDef, v: unknown, palette: readonly (LinearColor | undefined)[], warn: (m: string) => void): unknown {
  switch (def.type) {
    case "number":
    case "int": {
      const n = coerceNumber(v);
      if (n === undefined) return undefined;
      let r = n;
      if (def.min !== undefined) r = Math.max(def.min, r);
      if (def.max !== undefined) r = Math.min(def.max, r);
      if (r !== n) warn(`${key}: ${n} clamped to ${r}`);
      return def.type === "int" ? Math.round(r) : r;
    }
    case "bool":
      return typeof v === "boolean" ? v : undefined;
    case "enum": {
      const s = typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined;
      return s !== undefined && def.enum?.includes(s) ? s : undefined;
    }
    case "color":
      return resolveColor(v, palette);
    case "point":
      return point(v, warn, key);
    case "rect": {
      if (!isObj(v)) return undefined;
      const x = coerceNumber(v.x), y = coerceNumber(v.y), w = coerceNumber(v.w), h = coerceNumber(v.h);
      if (x === undefined || y === undefined || w === undefined || h === undefined) return undefined;
      const r = { x: clamp(x, COORD_MIN, COORD_MAX), y: clamp(y, COORD_MIN, COORD_MAX), w: clamp(w, 0, 120), h: clamp(h, 0, 120) };
      if (r.x !== x || r.y !== y || r.w !== w || r.h !== h) warn(`${key}: rect clamped`);
      return r;
    }
    case "points": {
      if (!Array.isArray(v)) return undefined;
      let items = v;
      if (def.maxItems !== undefined && items.length > def.maxItems) {
        warn(`${key}: truncated to ${def.maxItems} items`);
        items = items.slice(0, def.maxItems);
      }
      const out: { x: number; y: number }[] = [];
      for (const it of items) {
        const p = point(it, warn, key);
        if (p) out.push(p);
        else warn(`${key}: dropped malformed point`);
      }
      if (def.minItems !== undefined && out.length < def.minItems) return undefined;
      return out;
    }
    case "colors": {
      if (!Array.isArray(v)) return undefined;
      let items = v;
      if (def.maxItems !== undefined && items.length > def.maxItems) {
        warn(`${key}: truncated to ${def.maxItems} items`);
        items = items.slice(0, def.maxItems);
      }
      const out: LinearColor[] = [];
      for (const it of items) {
        const c = resolveColor(it, palette);
        if (c) out.push(c);
        else warn(`${key}: dropped invalid color`);
      }
      if (def.minItems !== undefined && out.length < def.minItems) return undefined;
      return out;
    }
    case "stops": {
      if (!Array.isArray(v)) return undefined;
      let items = v;
      if (def.maxItems !== undefined && items.length > def.maxItems) {
        warn(`${key}: truncated to ${def.maxItems} items`);
        items = items.slice(0, def.maxItems);
      }
      const out: { t: number; color: LinearColor }[] = [];
      for (const it of items) {
        const pos = isObj(it) ? coerceNumber(it.pos) : undefined;
        const c = isObj(it) ? resolveColor(it.color, palette) : undefined;
        if (pos === undefined || !c) {
          warn(`${key}: dropped invalid stop`);
          continue;
        }
        out.push({ t: clamp(pos, 0, 100) / 100, color: c });
      }
      if (def.minItems !== undefined && out.length < def.minItems) return undefined;
      out.sort((a, b) => a.t - b.t);
      return out;
    }
  }
}

function resolveDefault(def: ParamDef, palette: readonly (LinearColor | undefined)[]): unknown {
  if (def.type === "color") return resolveColor(def.default, palette) ?? ([0, 0, 0] as LinearColor);
  if (def.type === "colors" && Array.isArray(def.default)) {
    return def.default.map((c) => resolveColor(c, palette)).filter((c): c is LinearColor => c !== undefined);
  }
  if (def.type === "stops" && Array.isArray(def.default)) {
    return def.default.flatMap((s: unknown) => {
      const c = isObj(s) ? resolveColor(s.color, palette) : undefined;
      const pos = isObj(s) ? coerceNumber(s.pos) : undefined;
      return c && pos !== undefined ? [{ t: clamp(pos, 0, 100) / 100, color: c }] : [];
    });
  }
  return typeof def.default === "object" && def.default !== null ? structuredClone(def.default) : def.default;
}

/** Validates raw AI params against a schema. Never throws. Colors resolve to LinearColor; points/rects stay in canvas units. */
export function validateParams(
  schema: ParamSchema,
  raw: unknown,
  palette: readonly (LinearColor | undefined)[],
): { params: Record<string, unknown>; warnings: string[] } {
  const warnings: string[] = [];
  const warn = (m: string): void => { warnings.push(m); };
  const input = isObj(raw) ? raw : {};
  const params: Record<string, unknown> = {};

  for (const key of Object.keys(input)) {
    if (!Object.prototype.hasOwnProperty.call(schema, key)) warn(`unknown param "${key}" dropped`);
  }
  for (const key of Object.keys(schema)) {
    const def = schema[key] as ParamDef;
    const provided = Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;
    if (provided) {
      const v = coerce(key, def, input[key], palette, warn);
      if (v !== undefined) {
        params[key] = v;
        continue;
      }
      warn(`${key}: invalid value, using default`);
    }
    params[key] = resolveDefault(def, palette);
  }
  return { params, warnings };
}
