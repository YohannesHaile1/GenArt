import { registerOp, type OperationSpec } from "../registry";
import { OPS as structureA } from "./structureA";
import { OPS as structureB } from "./structureB";
import { OPS as expressionA } from "./expressionA";
import { OPS as expressionB } from "./expressionB";

export const ALL_OPS: OperationSpec[] = [...structureA, ...structureB, ...expressionA, ...expressionB];
for (const spec of ALL_OPS) registerOp(spec);
