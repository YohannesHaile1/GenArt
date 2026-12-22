import type { OperationSpec } from "../../registry";
import { blobCluster } from "./blobCluster";
import { freeform } from "./freeform";
import { organicGrowth } from "./organicGrowth";
import { scatter } from "./scatter";
import { strokePath } from "./strokePath";

export const OPS: OperationSpec[] = [
  freeform as OperationSpec,
  strokePath as OperationSpec,
  organicGrowth as OperationSpec,
  blobCluster as OperationSpec,
  scatter as OperationSpec,
];
