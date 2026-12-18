import type { CanvasSummary, Color } from "../shared/types";
import type { RunOpsRequest, RunOpsResult } from "../engine/core";

export interface EngineClient {
  init(o: { size: 256 | 512; seed: number }): Promise<void>;
  runOps(r: RunOpsRequest): Promise<RunOpsResult>;
  snapshot(o: { size: number; format: "jpeg" | "png"; quality?: number }): Promise<Blob>;
  exportPng(o: { size: number }): Promise<Blob>;
  summary(): Promise<CanvasSummary>;
  fresh(o: { color: Color }): Promise<void>;
  onFrame(cb: (bmp: ImageBitmap | null) => void): void; // null in Node (in-process) clients
  dispose(): void;
}
