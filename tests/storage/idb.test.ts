// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDb, QuotaError } from "../../src/storage/idb";

let n = 0;
const name = () => `test-db-${++n}`;

afterEach(() => vi.restoreAllMocks());

describe("idb", () => {
  it("round-trips an object", async () => {
    const db = await openDb(name());
    await db.put("settings", "k", { a: 1 });
    expect(await db.get("settings", "k")).toEqual({ a: 1 });
    db.close();
  });

  it("round-trips a Blob", async () => {
    const db = await openDb(name());
    await db.put("blobs", "b", new Blob(["x"], { type: "text/plain" }));
    const got = await db.get<Blob>("blobs", "b");
    expect(got).toBeInstanceOf(Blob);
    expect(got?.size).toBe(1);
    expect(got?.type).toBe("text/plain");
    db.close();
  });

  it("delete removes; missing key is undefined", async () => {
    const db = await openDb(name());
    await db.put("memory", "k", 1);
    await db.delete("memory", "k");
    expect(await db.get("memory", "k")).toBeUndefined();
    expect(await db.get("memory", "nope")).toBeUndefined();
    db.close();
  });

  it("deletePrefix removes only matching keys", async () => {
    const db = await openDb(name());
    await db.put("blobs", "piece/a/1", 1);
    await db.put("blobs", "piece/a/2", 2);
    await db.put("blobs", "piece/b/1", 3);
    await db.deletePrefix("blobs", "piece/a/");
    expect(await db.get("blobs", "piece/a/1")).toBeUndefined();
    expect(await db.get("blobs", "piece/a/2")).toBeUndefined();
    expect(await db.get("blobs", "piece/b/1")).toBe(3);
    db.close();
  });

  it("list by createdAt index respects direction", async () => {
    const db = await openDb(name());
    await db.put("pieceMeta", "a", { id: "a", createdAt: 2 });
    await db.put("pieceMeta", "b", { id: "b", createdAt: 3 });
    await db.put("pieceMeta", "c", { id: "c", createdAt: 1 });
    const prev = await db.list<{ id: string }>("pieceMeta", { index: "createdAt", direction: "prev" });
    expect(prev.map((x) => x.id)).toEqual(["b", "a", "c"]);
    const next = await db.list<{ id: string }>("pieceMeta", { index: "createdAt" });
    expect(next.map((x) => x.id)).toEqual(["c", "a", "b"]);
    db.close();
  });

  it("surfaces QuotaExceededError as QuotaError", async () => {
    const db = await openDb(name());
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("q", "QuotaExceededError");
    });
    await expect(db.put("settings", "k", 1)).rejects.toBeInstanceOf(QuotaError);
    db.close();
  });

  it("surfaces QuotaExceededError from the request-error path as QuotaError", async () => {
    const db = await openDb(name());
    await db.put("settings", "k", 1);
    const origAdd = IDBObjectStore.prototype.add;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, v: unknown, key?: IDBValidKey) {
      // duplicate-key add yields an async request error; make it look like a quota failure
      const req = origAdd.call(this, v, key);
      Object.defineProperty(req, "error", { get: () => new DOMException("q", "QuotaExceededError"), set: () => {} });
      return req;
    });
    await expect(db.put("settings", "k", 2)).rejects.toBeInstanceOf(QuotaError);
    db.close();
  });
});

describe("idb putMany", () => {
  it("writes several stores in one transaction", async () => {
    const db = await openDb(name());
    await db.putMany([
      { store: "pieces", key: "a", value: { id: "a" } },
      { store: "pieceMeta", key: "a", value: { id: "a", createdAt: 1 } },
    ]);
    expect(await db.get("pieces", "a")).toEqual({ id: "a" });
    expect(await db.get("pieceMeta", "a")).toEqual({ id: "a", createdAt: 1 });
    db.close();
  });

  it("is atomic: if one put fails, none is written", async () => {
    const db = await openDb(name());
    await expect(
      db.putMany([
        { store: "pieces", key: "a", value: { id: "a" } },
        { store: "pieceMeta", key: "a", value: { id: "a", bad: () => 1 } },
      ]),
    ).rejects.toBeDefined();
    expect(await db.get("pieces", "a")).toBeUndefined();
    expect(await db.get("pieceMeta", "a")).toBeUndefined();
    db.close();
  });
});

describe("idb getMany", () => {
  it("reads several stores in one transaction, undefined for missing keys", async () => {
    const db = await openDb(name());
    await db.put("pieces", "a", { id: "a" });
    expect(await db.getMany([{ store: "pieces", key: "a" }, { store: "pieceMeta", key: "a" }])).toEqual([{ id: "a" }, undefined]);
    db.close();
  });
});
