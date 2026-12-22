import type { OperationSpec } from "../../registry";
import { fill } from "./fill";
import { skyGradient } from "./skyGradient";
import { radialLight } from "./radialLight";
import { terrainLayer } from "./terrainLayer";
import { horizonHaze } from "./horizonHaze";
import { shape } from "./shape";
import { depthFade } from "./depthFade";
import { reflection } from "./reflection";

export const OPS: OperationSpec[] = [
  fill as OperationSpec,
  skyGradient as OperationSpec,
  radialLight as OperationSpec,
  terrainLayer as OperationSpec,
  horizonHaze as OperationSpec,
  shape as OperationSpec,
  depthFade as OperationSpec,
  reflection as OperationSpec,
];
