// AppServices contract, landed early (interface only) so the UI tasks can build against it.
// P5-T3 adds createServices, exportFilename and triggerDownload in this file.
import type { ArtistBackend } from "../director/backend";
import type { Director } from "../director/director";
import type { GenerationSettings } from "../shared/types";
import type { IdbMemoryStore } from "../storage/memory";
import type { IdbPieceStore } from "../storage/pieces";

export interface AppServices {
  pieces: IdbPieceStore;
  memory: IdbMemoryStore;
  backend: ArtistBackend;
  newDirector(): Director; // fresh WorkerEngineClient per piece; reflect = createReflect()
  exportPiece(id: string, size: 512 | 1024): Promise<{ blob: Blob; filename: string }>;
  rerunSettings(id: string): Promise<{ prompt: string; settings: GenerationSettings; rerunOf: string }>;
  settings: { load(): Promise<GenerationSettings>; save(s: Omit<GenerationSettings, "seed">): Promise<void> }; // "settings" store key "defaults", falls back to DEFAULT_SETTINGS
}
