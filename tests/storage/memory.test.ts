// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { openDb, QuotaError, type Db } from "../../src/storage/idb";
import { IdbMemoryStore } from "../../src/storage/memory";
import { onStorageError } from "../../src/storage/pieces";
import { EMPTY_MEMORY } from "../../src/director/stores";

let n = 0;
const name = () => `memory-db-${++n}`;

describe("IdbMemoryStore", () => {
  it("reads EMPTY_MEMORY when absent", async () => {
    const db = await openDb(name());
    expect(await new IdbMemoryStore(db).read()).toEqual(EMPTY_MEMORY);
    db.close();
  });

  it("commit/read round-trips", async () => {
    const db = await openDb(name());
    const m = new IdbMemoryStore(db);
    const snap = { version: 3, notes: "likes teal", techniques: [], pieceCount: 2 };
    await m.commit(snap);
    expect(await m.read()).toEqual(snap);
    db.close();
  });

  it("reset increments version and clears", async () => {
    const db = await openDb(name());
    const m = new IdbMemoryStore(db);
    await m.commit({ version: 3, notes: "x", techniques: [], pieceCount: 2 });
    const r = await m.reset();
    expect(r).toEqual({ version: 4, notes: "", techniques: [], pieceCount: 0 });
    expect(await m.read()).toEqual(r);
    db.close();
  });

  it("commit reports quota failure via onStorageError", async () => {
    const db = await openDb(name());
    const failing: Db = { ...db, put: () => Promise.reject(new QuotaError()) };
    const cb = vi.fn();
    const off = onStorageError(cb);
    await expect(new IdbMemoryStore(failing).commit(EMPTY_MEMORY)).rejects.toBeInstanceOf(QuotaError);
    off();
    expect(cb).toHaveBeenCalledTimes(1);
    db.close();
  });
});
