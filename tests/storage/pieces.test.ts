// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDb, QuotaError, type Db } from "../../src/storage/idb";
import { IdbPieceStore, onStorageError, type PieceMeta } from "../../src/storage/pieces";
import { DEFAULT_SETTINGS, type JournalEntry, type PieceRecord } from "../../src/shared/types";
import { EMPTY_MEMORY } from "../../src/director/stores";
import { heartbeatLocks, noPieceLocks, STALE_MS, webLocks } from "../../src/storage/pieceLock";
import { FakeLockManager } from "./fakeLocks";

let n = 0;
const name = () => `pieces-db-${++n}`;
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function rec(id: string, createdAt: number, over: Partial<PieceRecord> = {}): PieceRecord {
  return {
    id,
    createdAt,
    prompt: `prompt ${id}`,
    settings: { ...DEFAULT_SETTINGS, seed: 1 },
    memorySnapshot: EMPTY_MEMORY,
    journal: [],
    frameIds: [],
    finalImageId: null,
    verdict: null,
    endedBy: "in_progress",
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    durationMs: 0,
    rounds: 0,
    ...over,
  };
}
const thought = (round: number): JournalEntry => ({ t: round, round, kind: "thought", stage: "compose", text: `t${round}` });
const frame = (round: number, frameId: string): JournalEntry => ({ t: round, round, kind: "frame", frameId, reason: "interval" });

describe("IdbPieceStore", () => {
  it("lifecycle: create, append x3, blobs, finalize, get, list", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    await s.create(rec("a", 1));
    await s.appendJournal("a", [thought(1)]);
    await s.appendJournal("a", [frame(2, "piece/a/f1"), thought(2)]);
    await s.appendJournal("a", [thought(3)]);
    await s.putBlob("piece/a/f1", new Blob(["frame"], { type: "image/png" }));
    const got = await s.get("a");
    expect(got?.journal.map((j) => j.round)).toEqual([1, 2, 2, 3]);
    const mid = (await s.list())[0]!;
    expect(mid.lastFrameId).toBe("piece/a/f1");
    await s.finalize(rec("a", 1, { endedBy: "artist", finalImageId: "piece/a/final", rounds: 3, journal: got!.journal }));
    await s.create(rec("b", 5));
    const list = await s.list();
    expect(list.map((m) => m.id)).toEqual(["b", "a"]);
    expect("journal" in list[1]!).toBe(false);
    expect(list[1]!.endedBy).toBe("artist");
    expect(list[1]!.finalImageId).toBe("piece/a/final");
    expect((await s.get("a"))?.journal).toHaveLength(4);
    db.close();
  });

  it("blob round-trips as a top-level value", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    await s.create(rec("a", 1));
    await s.putBlob("piece/a/final", new Blob(["abc"], { type: "image/png" }));
    const b = await s.getBlob("piece/a/final");
    expect(b).toBeInstanceOf(Blob);
    expect(b?.size).toBe(3);
    expect(b?.type).toBe("image/png");
    expect(await s.getBlob("piece/a/missing")).toBeUndefined();
    db.close();
  });

  it("delete removes record, meta and own blobs only", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    await s.create(rec("a", 1));
    await s.create(rec("ab", 2));
    await s.putBlob("piece/a/f1", new Blob(["1"]));
    await s.putBlob("piece/a/f2", new Blob(["2"]));
    await s.putBlob("piece/ab/f1", new Blob(["3"]));
    await s.delete("a");
    expect(await s.get("a")).toBeUndefined();
    expect((await s.list()).map((m) => m.id)).toEqual(["ab"]);
    expect(await s.getBlob("piece/a/f1")).toBeUndefined();
    expect(await s.getBlob("piece/a/f2")).toBeUndefined();
    expect(await s.getBlob("piece/ab/f1")).toBeDefined();
    db.close();
  });

  it("recoverInterrupted marks in_progress as error with notice", async () => {
    const db = await openDb(name());
    const closedTab = new IdbPieceStore(db, noPieceLocks); // its tab is gone: nothing marks the piece live
    await closedTab.create(rec("a", 1));
    await closedTab.appendJournal("a", [thought(1)]);
    await closedTab.create(rec("done", 2, { endedBy: "artist" }));
    const s = new IdbPieceStore(db);
    expect(await s.recoverInterrupted()).toBe(1);
    const a = (await s.get("a"))!;
    expect(a.endedBy).toBe("error");
    const last = a.journal[a.journal.length - 1]!;
    expect(last.kind).toBe("notice");
    if (last.kind === "notice") expect(last.text).toBe("interrupted");
    expect((await s.get("done"))?.endedBy).toBe("artist");
    expect((await s.get("done"))?.journal).toHaveLength(0);
    const metas = await s.list();
    expect(metas.find((m) => m.id === "a")?.endedBy).toBe("error");
    expect(await s.recoverInterrupted()).toBe(0);
    db.close();
  });

  it("quota errors are reported and re-thrown", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    await s.create(rec("a", 1));
    const failing: Db = { ...db, put: () => Promise.reject(new QuotaError()), putMany: () => Promise.reject(new QuotaError()) };
    const s2 = new IdbPieceStore(failing);
    const cb = vi.fn();
    const off = onStorageError(cb);
    await expect(s2.appendJournal("a", [thought(1)])).rejects.toBeInstanceOf(QuotaError);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0]![0]).toBeInstanceOf(QuotaError);
    off();
    await expect(s2.appendJournal("a", [thought(1)])).rejects.toBeInstanceOf(QuotaError);
    expect(cb).toHaveBeenCalledTimes(1);
    db.close();
  });

  it("concurrent appends are not lost", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    await s.create(rec("a", 1));
    await Promise.all([1, 2, 3, 4, 5].map((i) => s.appendJournal("a", [thought(i)])));
    expect((await s.get("a"))?.journal).toHaveLength(5);
    db.close();
  });

  it("persist() requested once on first create", async () => {
    const persist = vi.fn().mockResolvedValue(true);
    Object.defineProperty(navigator, "storage", { value: { persist }, configurable: true });
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    await s.create(rec("a", 1));
    await s.create(rec("b", 2));
    expect(persist).toHaveBeenCalledTimes(1);
    db.close();
  });

  it("list of 50 pieces with 200-entry journals is fast", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    const journal = Array.from({ length: 200 }, (_, i) => thought(i));
    for (let i = 0; i < 50; i++) await s.create(rec(`p${i}`, i, { journal }));
    const t0 = performance.now();
    const list: PieceMeta[] = await s.list();
    expect(performance.now() - t0).toBeLessThan(300);
    expect(list).toHaveLength(50);
    expect(list[0]!.id).toBe("p49");
    db.close();
  });

  it("record and meta are written in one transaction: a failed write leaves neither", async () => {
    const db = await openDb(name());
    const failing: Db = { ...db, putMany: () => Promise.reject(new QuotaError()) };
    await expect(new IdbPieceStore(failing, noPieceLocks).create(rec("a", 1))).rejects.toBeInstanceOf(QuotaError);
    const s = new IdbPieceStore(db);
    expect(await s.get("a")).toBeUndefined();
    expect(await s.list()).toHaveLength(0);
    // and every write goes through one putMany covering both stores
    const calls: string[][] = [];
    const spy: Db = { ...db, putMany: (e) => (calls.push(e.map((x) => x.store)), db.putMany(e)) };
    const s2 = new IdbPieceStore(spy, noPieceLocks);
    await s2.create(rec("b", 2));
    await s2.appendJournal("b", [thought(1)]);
    await s2.finalize(rec("b", 2, { endedBy: "artist" }));
    expect(calls).toEqual([["pieces", "pieceMeta"], ["pieces", "pieceMeta"], ["pieces", "pieceMeta"]]);
    db.close();
  });

  it("recovery repairs meta that drifted from its record (e.g. written by an older build)", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db, noPieceLocks);
    await s.create(rec("a", 1));
    // the finished record landed, its meta did not
    await db.put("pieces", "a", rec("a", 1, { endedBy: "artist", finalImageId: "piece/a/final", rounds: 4 }));
    // a record whose meta is gone (a delete that failed half-way) is not brought back
    await db.put("pieces", "deleting", rec("deleting", 2, { endedBy: "artist" }));
    expect(await new IdbPieceStore(db).recoverInterrupted()).toBe(0);
    const list = await s.list();
    expect(list.map((m) => m.id)).toEqual(["a"]);
    expect(list[0]).toMatchObject({ endedBy: "artist", finalImageId: "piece/a/final", rounds: 4 });
    db.close();
  });

  it("drift repair leaves an alive in-progress piece untouched, and a racing journal append is not lost", async () => {
    const db = await openDb(name());
    const lm = new FakeLockManager();
    const painting = new IdbPieceStore(db, webLocks(lm));
    await painting.create(rec("a", 1));
    await painting.appendJournal("a", [frame(1, "piece/a/f1")]);
    // make its meta differ from the record
    await db.put("pieceMeta", "a", { ...(await painting.list())[0]!, lastFrameId: "stale" });
    // the live tab appends while recovery is between its reads
    let raced = false;
    const racing: Db = {
      ...db,
      list: async <T,>(store: Parameters<Db["list"]>[0], o?: Parameters<Db["list"]>[1]) => {
        const out = await db.list<T>(store, o);
        if (store === "pieces" && !raced) {
          raced = true;
          await painting.appendJournal("a", [frame(2, "piece/a/f2")]); // moves lastFrameId, so meta differs from the stale read
        }
        return out;
      },
    };
    const writes: string[] = [];
    const spy: Db = {
      ...racing,
      put: (st, k, v) => (writes.push(st), db.put(st, k, v)),
      putMany: (e) => (writes.push(...e.map((x) => x.store)), db.putMany(e)),
    };
    expect(await new IdbPieceStore(spy, webLocks(lm)).recoverInterrupted()).toBe(0);
    expect(raced).toBe(true);
    expect(writes).toEqual([]); // nothing written for a live piece
    const got = (await db.get<PieceRecord>("pieces", "a"))!;
    expect(got.endedBy).toBe("in_progress");
    expect(got.journal.map((e) => (e.kind === "frame" ? e.frameId : e.kind))).toEqual(["piece/a/f1", "piece/a/f2"]);
    db.close();
  });

  it("drift repair writes only meta derived from the record, never the record", async () => {
    const db = await openDb(name());
    await db.put("pieces", "a", rec("a", 1, { endedBy: "artist", finalImageId: "piece/a/final", rounds: 4 }));
    await db.put("pieceMeta", "a", { id: "a", createdAt: 1, prompt: "prompt a", endedBy: "in_progress" });
    const writes: string[] = [];
    const spy: Db = {
      ...db,
      put: (st, k, v) => (writes.push(st), db.put(st, k, v)),
      putMany: (e) => (writes.push(...e.map((x) => x.store)), db.putMany(e)),
    };
    expect(await new IdbPieceStore(spy, noPieceLocks).recoverInterrupted()).toBe(0);
    expect(writes).toEqual(["pieceMeta"]);
    expect((await new IdbPieceStore(db).list())[0]).toMatchObject({ endedBy: "artist", finalImageId: "piece/a/final", rounds: 4 });
    db.close();
  });

  describe("recovery and other tabs", () => {
    it("Web Locks: skips a piece still painting in another tab, marks it once that tab is gone", async () => {
      const db = await openDb(name());
      const lm = new FakeLockManager();
      const painting = new IdbPieceStore(db, webLocks(lm));
      await painting.create(rec("a", 1));
      await painting.appendJournal("a", [thought(1)]);
      const secondTab = new IdbPieceStore(db, webLocks(lm));
      expect(await secondTab.recoverInterrupted()).toBe(0);
      const live = (await secondTab.get("a"))!;
      expect(live.endedBy).toBe("in_progress");
      expect(live.journal.some((e) => e.kind === "notice")).toBe(false);
      lm.dropAll(); // the painting tab closed
      await new Promise((r) => setTimeout(r, 0));
      expect(await secondTab.recoverInterrupted()).toBe(1);
      expect((await secondTab.get("a"))?.endedBy).toBe("error");
      db.close();
    });

    it("Web Locks: finalize releases the piece's lock", async () => {
      const db = await openDb(name());
      const lm = new FakeLockManager();
      const s = new IdbPieceStore(db, webLocks(lm));
      await s.create(rec("a", 1));
      expect((await lm.query()).held).toHaveLength(1);
      await s.finalize(rec("a", 1, { endedBy: "artist" }));
      await new Promise((r) => setTimeout(r, 0));
      expect((await lm.query()).held).toHaveLength(0);
      db.close();
    });

    it("Web Locks: a failed create releases the lock", async () => {
      const db = await openDb(name());
      const lm = new FakeLockManager();
      const failing: Db = { ...db, putMany: () => Promise.reject(new QuotaError()) };
      await expect(new IdbPieceStore(failing, webLocks(lm)).create(rec("a", 1))).rejects.toBeInstanceOf(QuotaError);
      await new Promise((r) => setTimeout(r, 0));
      expect((await lm.query()).held).toHaveLength(0);
      db.close();
    });

    it("freshness fallback (no navigator.locks): skips a piece with a fresh heartbeat, marks it once stale", async () => {
      const db = await openDb(name());
      let now = 1_000_000;
      const painting = new IdbPieceStore(db, heartbeatLocks(localStorage, { now: () => now }));
      await painting.create(rec("a", 1));
      const secondTab = new IdbPieceStore(db, heartbeatLocks(localStorage, { now: () => now }));
      expect(await secondTab.recoverInterrupted()).toBe(0);
      expect((await secondTab.get("a"))?.endedBy).toBe("in_progress");
      now += STALE_MS + 1; // the painting tab stopped beating
      expect(await secondTab.recoverInterrupted()).toBe(1);
      expect((await secondTab.get("a"))?.endedBy).toBe("error");
      db.close();
    });

    it("the default store in jsdom (no navigator.locks) uses the heartbeat fallback", async () => {
      const db = await openDb(name());
      const painting = new IdbPieceStore(db);
      await painting.create(rec("a", 1));
      expect(await new IdbPieceStore(db).recoverInterrupted()).toBe(0);
      await painting.finalize(rec("a", 1, { endedBy: "artist" }));
      expect(localStorage.getItem("genart-piece-alive/a")).toBeNull();
      db.close();
    });
  });

  it("failure mid-delete leaves no ghost list entry", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    await s.create(rec("a", 1));
    await s.putBlob("piece/a/f1", new Blob(["1"]));
    const failing: Db = {
      ...db,
      delete: (store, key) => (store === "pieces" ? Promise.reject(new Error("boom")) : db.delete(store, key)),
    };
    await expect(new IdbPieceStore(failing).delete("a")).rejects.toThrow("boom");
    expect(await s.list()).toHaveLength(0);
    db.close();
  });

  it("finalize keeps a longer stored journal", async () => {
    const db = await openDb(name());
    const s = new IdbPieceStore(db);
    await s.create(rec("a", 1));
    await s.appendJournal("a", [thought(1), thought(2), thought(3)]);
    await s.finalize(rec("a", 1, { endedBy: "artist", journal: [thought(1)] }));
    const got = (await s.get("a"))!;
    expect(got.endedBy).toBe("artist");
    expect(got.journal).toHaveLength(3);
    db.close();
  });
});
