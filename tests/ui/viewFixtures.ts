import { createServices, type AppServices } from "../../src/app/services";
import { FakeBackend } from "../../src/director/fakeBackend";
import { InProcessEngineClient } from "../../src/director/inProcessEngineClient";
import { EMPTY_MEMORY } from "../../src/director/stores";
import { DEFAULT_SETTINGS, type PieceRecord } from "../../src/shared/types";
import { openDb } from "../../src/storage/idb";

let n = 0;
export async function makeServices(): Promise<AppServices> {
  const db = await openDb(`view-db-${++n}`);
  return createServices({ db, backend: new FakeBackend([]), engineFactory: () => new InProcessEngineClient(), upscale: async (b) => b });
}

export function record(id: string, createdAt: number, over: Partial<PieceRecord> = {}): PieceRecord {
  return {
    id,
    createdAt,
    prompt: `prompt ${id}`,
    settings: { ...DEFAULT_SETTINGS, seed: 1234 },
    memorySnapshot: structuredClone(EMPTY_MEMORY),
    journal: [],
    frameIds: [],
    finalImageId: null,
    verdict: null,
    endedBy: "artist",
    usage: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0 },
    durationMs: 65000,
    rounds: 3,
    ...over,
  };
}

export async function seed(s: AppServices, r: PieceRecord): Promise<void> {
  await s.pieces.create(r);
}
