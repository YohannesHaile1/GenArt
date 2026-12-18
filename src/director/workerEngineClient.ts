import type { CanvasSummary, Color } from "../shared/types";
import type { RunOpsRequest, RunOpsResult } from "../engine/core";
import type { EngineMessage, EngineRequest } from "../engine/protocol";
import type { EngineClient } from "./engineClient";

type Distribute<T> = T extends unknown ? Omit<T, "id"> : never;

export class WorkerEngineClient implements EngineClient {
  private readonly worker: Worker;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private readonly listeners: ((bmp: ImageBitmap | null) => void)[] = [];

  constructor(worker?: Worker) {
    this.worker = worker ?? new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent<EngineMessage>) => {
      const m = e.data;
      if ("kind" in m) {
        for (const cb of this.listeners) cb(m.bitmap);
        return;
      }
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.ok) p.resolve(m.value);
      else p.reject(new Error(m.error));
    };
  }

  private call<T>(msg: Distribute<EngineRequest>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ ...msg, id });
    });
  }

  init(o: { size: 256 | 512; seed: number }): Promise<void> { return this.call({ kind: "init", ...o }); }
  runOps(req: RunOpsRequest): Promise<RunOpsResult> { return this.call({ kind: "runOps", req }); }
  snapshot(o: { size: number; format: "jpeg" | "png"; quality?: number }): Promise<Blob> { return this.call({ kind: "snapshot", ...o }); }
  exportPng(o: { size: number }): Promise<Blob> { return this.call({ kind: "exportPng", ...o }); }
  summary(): Promise<CanvasSummary> { return this.call({ kind: "summary" }); }
  fresh(o: { color: Color }): Promise<void> { return this.call({ kind: "fresh", color: o.color }); }
  onFrame(cb: (bmp: ImageBitmap | null) => void): void { this.listeners.push(cb); }
  dispose(): void {
    void this.call({ kind: "dispose" }).catch(() => undefined);
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error("disposed"));
    this.pending.clear();
    this.listeners.length = 0;
  }
}
