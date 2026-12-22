// AppServices contract, landed early (interface only) so the UI tasks can build against it.
import type { ArtistBackend } from "../director/backend";
import { Director } from "../director/director";
import type { EngineClient } from "../director/engineClient";
import { HelperBackend } from "../director/helperBackend";
import { createReflect } from "../director/reflect";
import { WorkerEngineClient } from "../director/workerEngineClient";
import type { EngineMessage, EngineRequest } from "../engine/protocol";
import { DEFAULT_SETTINGS, type GenerationSettings } from "../shared/types";
import { openDb, type Db } from "../storage/idb";
import { IdbMemoryStore } from "../storage/memory";
import { IdbPieceStore } from "../storage/pieces";

export interface AppServices {
  pieces: IdbPieceStore;
  memory: IdbMemoryStore;
  backend: ArtistBackend;
  newDirector(): Director; // fresh WorkerEngineClient per piece; reflect = createReflect()
  exportPiece(id: string, size: 512 | 1024): Promise<{ blob: Blob; filename: string }>;
  rerunSettings(id: string): Promise<{ prompt: string; settings: GenerationSettings; rerunOf: string }>;
  settings: { load(): Promise<GenerationSettings>; save(s: Omit<GenerationSettings, "seed">): Promise<void> }; // "settings" store key "defaults", falls back to DEFAULT_SETTINGS
}

const SETTINGS_KEY = "defaults";

function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]!;
}

/** Default upscale: a short-lived worker running an `upscalePng` request. */
function upscaleInWorker(png: Blob, size: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const worker = new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
    const done = (fn: () => void) => {
      worker.terminate();
      fn();
    };
    worker.onmessage = (e: MessageEvent<EngineMessage>) => {
      const m = e.data;
      if ("kind" in m) return;
      done(() => (m.ok ? resolve(m.value as Blob) : reject(new Error(m.error))));
    };
    worker.onerror = (e: ErrorEvent) => done(() => reject(new Error(`upscale worker error: ${e.message || "failed"}`)));
    const req: EngineRequest = { id: 1, kind: "upscalePng", png, size };
    worker.postMessage(req);
  });
}

export async function createServices(
  deps: Partial<{
    db: Db;
    backend: ArtistBackend;
    engineFactory: () => EngineClient;
    upscale: (png: Blob, size: number) => Promise<Blob>;
  }> = {},
): Promise<AppServices> {
  const db = deps.db ?? (await openDb());
  const backend = deps.backend ?? new HelperBackend();
  const engineFactory = deps.engineFactory ?? (() => new WorkerEngineClient());
  const upscale = deps.upscale ?? upscaleInWorker;
  const pieces = new IdbPieceStore(db);
  const memory = new IdbMemoryStore(db);

  return {
    pieces,
    memory,
    backend,
    newDirector: () =>
      new Director({ engine: engineFactory(), backend, store: pieces, memory, reflect: createReflect() }),
    async exportPiece(id, size) {
      const rec = await pieces.get(id);
      const png = rec?.finalImageId ? await pieces.getBlob(rec.finalImageId) : undefined;
      if (!rec || !png) throw new Error("This piece has no final image");
      return { blob: await upscale(png, size), filename: exportFilename(rec.createdAt, rec.prompt) };
    },
    async rerunSettings(id) {
      const rec = await pieces.get(id);
      if (!rec) throw new Error("Piece not found");
      return { prompt: rec.prompt, settings: { ...rec.settings }, rerunOf: id };
    },
    settings: {
      async load() {
        const saved = await db.get<Omit<GenerationSettings, "seed">>("settings", SETTINGS_KEY);
        return { ...DEFAULT_SETTINGS, ...saved, seed: randomSeed() };
      },
      async save(s) {
        const { seed: _seed, ...rest } = s as GenerationSettings;
        await db.put("settings", SETTINGS_KEY, rest);
      },
    },
  };
}

export function exportFilename(createdAt: number, prompt: string): string {
  const date = new Date(createdAt).toISOString().slice(0, 10);
  const words = prompt.toLowerCase().replace(/[^a-z0-9\s-]/g, "").split(/\s+/).filter(Boolean).slice(0, 5);
  const slug = words.join("-").replace(/-+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "") || "piece";
  return `artist-${date}-${slug}.png`;
}

/** Revoking a download's object URL in the same task burst can cancel the download (Firefox). */
export const REVOKE_DELAY_MS = 30_000;

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
