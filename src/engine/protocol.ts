import type { Color } from "../shared/types";
import type { RunOpsRequest } from "./core";

export type EngineRequest = { id: number } & (
  | { kind: "init"; size: 256 | 512; seed: number }
  | { kind: "runOps"; req: RunOpsRequest }
  | { kind: "snapshot"; size: number; format: "jpeg" | "png"; quality?: number }
  | { kind: "exportPng"; size: number }
  | { kind: "upscalePng"; png: Blob; size: number }
  | { kind: "summary"; markLook?: boolean }
  | { kind: "fresh"; color: Color }
  | { kind: "dispose" }
);

export type EngineResponse = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string };
export interface EngineFrameMessage { kind: "frame"; bitmap: ImageBitmap }
export type EngineMessage = EngineResponse | EngineFrameMessage;
