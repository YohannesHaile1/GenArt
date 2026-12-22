import type { Color } from "../shared/types";
import { EngineCore, type RunOpsRequest, type RunOpsResult, type SummaryResult } from "../engine/core";
import type { Encoder } from "../engine/encode";
import type { EngineClient } from "./engineClient";

export class InProcessEngineClient implements EngineClient {
  private core: EngineCore | null = null;
  private readonly listeners: ((bmp: ImageBitmap | null) => void)[] = [];
  private readonly encoder: Partial<Encoder> | undefined;

  constructor(opts?: { encoder?: Partial<Encoder> }) {
    this.encoder = opts?.encoder;
  }

  private need(): EngineCore {
    if (!this.core) throw new Error("engine not initialised");
    return this.core;
  }

  async init(o: { size: 256 | 512; seed: number }): Promise<void> {
    this.core = new EngineCore({
      ...o,
      onFrame: (buf) => {
        const bmp = this.encoder?.bitmap ? this.encoder.bitmap(buf) : null;
        for (const cb of this.listeners) cb(bmp);
      },
    });
  }

  async runOps(r: RunOpsRequest): Promise<RunOpsResult> { return this.need().runOps(r); }

  async snapshot(o: { size: number; format: "jpeg" | "png"; quality?: number }): Promise<Blob> {
    const core = this.need();
    if (o.format === "jpeg" && this.encoder?.jpeg) return this.encoder.jpeg(core.buf, o.size, o.quality ?? 0.8);
    if (o.format === "png" && this.encoder?.png) return this.encoder.png(core.buf, o.size);
    return new Blob([JSON.stringify({ size: o.size, format: o.format })]);
  }

  async exportPng(o: { size: number }): Promise<Blob> { return this.snapshot({ size: o.size, format: "png" }); }
  async summary(opts?: { markLook?: boolean }): Promise<SummaryResult> { return this.need().summaryWithBaseline(opts); }
  async fresh(o: { color: Color }): Promise<void> { this.need().fresh(o.color); }
  onFrame(cb: (bmp: ImageBitmap | null) => void): void { this.listeners.push(cb); }
  dispose(): void { this.core = null; this.listeners.length = 0; }
}
