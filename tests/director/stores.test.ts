import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type PieceRecord } from "../../src/shared/types";
import { EMPTY_MEMORY, InMemoryMemoryStore, InMemoryPieceStore } from "../../src/director/stores";
import { ZERO_USAGE } from "../../src/director/budgets";

const rec = (): PieceRecord => ({
  id: "p1", createdAt: 1, prompt: "x", settings: { ...DEFAULT_SETTINGS, seed: 1 }, memorySnapshot: EMPTY_MEMORY,
  journal: [], frameIds: [], finalImageId: null, verdict: null, endedBy: "in_progress", usage: ZERO_USAGE, durationMs: 0, rounds: 0,
});

describe("stores", () => {
  it("create -> appendJournal -> finalize -> get", async () => {
    const s = new InMemoryPieceStore();
    await s.create(rec());
    await s.appendJournal("p1", [{ t: 1, round: 1, kind: "look" }]);
    expect((await s.get("p1"))?.journal).toHaveLength(1);
    await s.putBlob("b", new Blob(["x"]));
    expect(s.blobs.has("b")).toBe(true);
    await s.finalize({ ...rec(), endedBy: "artist", rounds: 3 });
    const got = await s.get("p1");
    expect(got?.endedBy).toBe("artist");
    expect(got?.rounds).toBe(3);
    expect(got?.journal).toHaveLength(1);
    expect(await s.get("nope")).toBeUndefined();
  });
  it("memory round-trips", async () => {
    const m = new InMemoryMemoryStore();
    expect(await m.read()).toEqual(EMPTY_MEMORY);
    await m.commit({ version: 1, notes: "n", techniques: [], pieceCount: 1 });
    expect((await m.read()).notes).toBe("n");
  });
});
