import type { PixelBuffer } from "./buffer";
import type { Rng } from "../shared/rng";
import type { Noise2D } from "../shared/noise";
import type { LinearColor } from "../shared/color";
import type { BlendMode } from "../shared/types";

export type ParamType = "number" | "int" | "color" | "point" | "points" | "rect" | "enum" | "bool" | "stops" | "colors";
export interface ParamDef {
  type: ParamType;
  default: unknown;
  min?: number;
  max?: number;
  enum?: readonly string[];
  maxItems?: number;
  minItems?: number;
  desc: string;
}
export type ParamSchema = Record<string, ParamDef>;

export interface OpContext {
  buf: PixelBuffer;
  layer: Float32Array;
  mask: Float32Array;
  rng: Rng;
  noise: Noise2D;
  palette: LinearColor[];
  w: number;
  h: number;
  /** The blend mode the layer will be composited with (the call's, else the op's default). Optional for hand-built contexts. */
  blend?: BlendMode;
  /** Canvas units (0..100) to pixels along the width. */
  px(units: number): number;
  /** RGBA scratch buffer from the pool (contents unspecified). */
  temp(i: number): Float32Array;
}

export interface OperationSpec<P = Record<string, any>> {
  name: string;
  family: "structure" | "expression";
  summary: string;
  params: ParamSchema;
  cost: "low" | "medium" | "high";
  mode: "paint" | "filter";
  defaultBlend?: BlendMode;
  run(ctx: OpContext, p: P): void;
}

const ops = new Map<string, OperationSpec>();

export function registerOp(spec: OperationSpec): void {
  ops.set(spec.name, spec);
}

export function getOp(name: string): OperationSpec | undefined {
  return ops.get(name);
}

/** Stable order: structure then expression, each by name. */
export function listOps(): OperationSpec[] {
  return [...ops.values()].sort((a, b) => {
    if (a.family !== b.family) return a.family === "structure" ? -1 : 1;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
}
