import { EngineCore } from "./core";
import { createBrowserEncoder } from "./encode";
import { upscalePng } from "./upscale";
import type { EngineRequest, EngineResponse, EngineFrameMessage } from "./protocol";

const ctx = self as unknown as {
  postMessage(m: unknown, t?: Transferable[]): void;
  onmessage: ((e: MessageEvent) => void) | null;
};

const encoder = createBrowserEncoder();
let core: EngineCore | null = null;

function need(): EngineCore {
  if (!core) throw new Error("engine not initialised");
  return core;
}

async function handle(m: EngineRequest): Promise<unknown> {
  switch (m.kind) {
    case "init":
      core = new EngineCore({
        size: m.size,
        seed: m.seed,
        onFrame: (buf) => {
          const bitmap = encoder.bitmap(buf);
          const msg: EngineFrameMessage = { kind: "frame", bitmap };
          ctx.postMessage(msg, [bitmap]);
        },
      });
      return undefined;
    case "runOps": return need().runOps(m.req);
    case "snapshot": return m.format === "jpeg" ? encoder.jpeg(need().buf, m.size, m.quality ?? 0.8) : encoder.png(need().buf, m.size);
    case "exportPng": return encoder.png(need().buf, m.size);
    case "upscalePng": return upscalePng(m.png, m.size);
    case "summary": return need().summaryWithBaseline(m.markLook === true ? { markLook: true } : undefined);
    case "fresh": need().fresh(m.color); return undefined;
    case "dispose": core = null; return undefined;
  }
}

ctx.onmessage = (e: MessageEvent) => {
  const m = e.data as EngineRequest;
  handle(m).then(
    (value) => { const r: EngineResponse = { id: m.id, ok: true, value }; ctx.postMessage(r); },
    (err: unknown) => { const r: EngineResponse = { id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) }; ctx.postMessage(r); },
  );
};
