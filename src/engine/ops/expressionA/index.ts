import type { OperationSpec } from "../../registry";
import { colorMutate } from "./colorMutate";
import { colorShift } from "./colorShift";
import { contrastCurve } from "./contrastCurve";
import { noiseTexture } from "./noiseTexture";
import { paletteMap } from "./paletteMap";
import { pattern } from "./pattern";
import { vignette } from "./vignette";

export const OPS: OperationSpec[] = [
  colorShift as OperationSpec,
  paletteMap as OperationSpec,
  colorMutate as OperationSpec,
  noiseTexture as OperationSpec,
  pattern as OperationSpec,
  vignette as OperationSpec,
  contrastCurve as OperationSpec,
];
