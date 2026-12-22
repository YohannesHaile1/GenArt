// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { createServices, exportFilename, REVOKE_DELAY_MS, triggerDownload } from "../../src/app/services";
import { openDb } from "../../src/storage/idb";
import { FakeBackend } from "../../src/director/fakeBackend";
import { InProcessEngineClient } from "../../src/director/inProcessEngineClient";
import { Director } from "../../src/director/director";
import { DEFAULT_SETTINGS, type PieceRecord } from "../../src/shared/types";
import { EMPTY_MEMORY } from "../../src/director/stores";

let n = 0;
const fresh = async () => {
  const db = await openDb(`services-db-${++n}`);
  const upscale = vi.fn(async (_png: Blob, size: number) => new Blob([String(size)]));
  const svc = await createServices({
    db,
    backend: new FakeBackend([]),
    engineFactory: () => new InProcessEngineClient(),
    upscale,
  });
  return { db, svc, upscale };
};

const rec = (id: string, over: Partial<PieceRecord> = {}): PieceRecord => ({
  id,
  createdAt: Date.UTC(2026, 11, 18),
  prompt: "Create a surreal, dreamlike landscape with strange organic structures",
  settings: { ...DEFAULT_SETTINGS, seed: 777 },
  memorySnapshot: EMPTY_MEMORY,
  journal: [],
  frameIds: [],
  finalImageId: null,
  verdict: null,
  endedBy: "artist",
  usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  durationMs: 0,
  rounds: 0,
  ...over,
});

describe("exportFilename", () => {
  it("uses date and first five words as slug", () => {
    expect(exportFilename(Date.UTC(2026, 11, 18), "Create a surreal, dreamlike landscape with strange organic structures")).toBe(
      "artist-2026-12-18-create-a-surreal-dreamlike-landscape.png",
    );
  });
  it("caps the slug at 40 chars and handles empty prompts", () => {
    const f = exportFilename(0, "supercalifragilisticexpialidocious pneumonoultramicroscopicsilicovolcanoconiosis x");
    expect(f.slice("artist-1970-01-01-".length, -4).length).toBeLessThanOrEqual(40);
    expect(exportFilename(0, "!!!")).toMatch(/^artist-1970-01-01-[a-z0-9-]+\.png$/);
  });
});

describe("services", () => {
  it("exportPiece upscales the final png", async () => {
    const { svc, upscale } = await fresh();
    await svc.pieces.create(rec("a", { finalImageId: "piece/a/final.png" }));
    const png = new Blob(["png"], { type: "image/png" });
    await svc.pieces.putBlob("piece/a/final.png", png);
    const out = await svc.exportPiece("a", 1024);
    expect(upscale).toHaveBeenCalledTimes(1);
    expect(upscale.mock.calls[0]![1]).toBe(1024);
    expect(out.blob.size).toBe(4);
    expect(out.filename).toBe("artist-2026-12-18-create-a-surreal-dreamlike-landscape.png");
  });

  it("exportPiece rejects when there is no final image", async () => {
    const { svc } = await fresh();
    await svc.pieces.create(rec("b"));
    await expect(svc.exportPiece("b", 512)).rejects.toThrow("This piece has no final image");
    await svc.pieces.create(rec("c", { finalImageId: "piece/c/final.png" }));
    await expect(svc.exportPiece("c", 512)).rejects.toThrow("This piece has no final image");
    await expect(svc.exportPiece("zzz", 512)).rejects.toThrow("This piece has no final image");
  });

  it("rerunSettings keeps prompt, settings and seed", async () => {
    const { svc } = await fresh();
    await svc.pieces.create(rec("a"));
    const r = await svc.rerunSettings("a");
    expect(r.rerunOf).toBe("a");
    expect(r.prompt).toMatch(/^Create a surreal/);
    expect(r.settings.seed).toBe(777);
    expect(r.settings).toEqual({ ...DEFAULT_SETTINGS, seed: 777 });
  });

  it("settings load defaults with a random seed, save round-trips", async () => {
    const { svc } = await fresh();
    const s = await svc.settings.load();
    const { seed, ...rest } = s;
    expect(rest).toEqual(DEFAULT_SETTINGS);
    expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
    await svc.settings.save({ ...DEFAULT_SETTINGS, roundBudget: 7 });
    const t = await svc.settings.load();
    expect(t.roundBudget).toBe(7);
    const seeds = new Set<number>();
    for (let i = 0; i < 5; i++) seeds.add((await svc.settings.load()).seed);
    expect(seeds.size).toBeGreaterThan(1);
  });

  it("newDirector builds a Director with a fresh engine each time", async () => {
    const db = await openDb(`services-db-${++n}`);
    const engineFactory = vi.fn(() => new InProcessEngineClient());
    const svc = await createServices({ db, backend: new FakeBackend([]), engineFactory });
    expect(svc.newDirector()).toBeInstanceOf(Director);
    svc.newDirector();
    expect(engineFactory).toHaveBeenCalledTimes(2);
  });
});

describe("triggerDownload", () => {
  it("clicks an anchor with the filename and revokes the url", () => {
    const create = vi.fn(() => "blob:x");
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    let clicked: HTMLAnchorElement | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked = this;
    });
    vi.useFakeTimers();
    try {
      triggerDownload(new Blob(["x"]), "f.png");
      expect(clicked!.download).toBe("f.png");
      // revoked later, not in the same task burst (Firefox can cancel the download otherwise)
      vi.advanceTimersByTime(REVOKE_DELAY_MS - 1);
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(revoke).toHaveBeenCalledWith("blob:x");
      expect(REVOKE_DELAY_MS).toBe(30_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
