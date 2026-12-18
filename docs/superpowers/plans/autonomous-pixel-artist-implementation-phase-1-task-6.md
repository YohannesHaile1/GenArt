# P1-T6 — IndexedDB wrapper

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Read [the index](autonomous-pixel-artist-implementation-index.md) and [design phase 1](../specs/autonomous-pixel-artist-design-phase-1-foundation.md) §6.

**Goal:** A ~100-line promise wrapper over one IndexedDB database.

**Files:**
- Create: `src/storage/idb.ts`
- Test: `tests/storage/idb.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type StoreName = "pieces" | "pieceMeta" | "blobs" | "memory" | "settings";
  class QuotaError extends Error {}
  interface Db {
    get<T>(store: StoreName, key: string): Promise<T | undefined>;
    put<T>(store: StoreName, key: string, value: T): Promise<void>;   // out-of-line keys everywhere
    delete(store: StoreName, key: string): Promise<void>;
    deletePrefix(store: StoreName, prefix: string): Promise<void>;    // for blobs "piece/<id>/"
    list<T>(store: StoreName, opts?: { index?: "createdAt"; direction?: "next" | "prev" }): Promise<T[]>;
    close(): void;
  }
  function openDb(name?: string /* default "pixel-artist" */): Promise<Db>;
  ```
  Schema v1: all five stores with out-of-line keys; `pieceMeta` has index `createdAt` on `value.createdAt`.
  **Blobs:** `put` of a `Blob` stores `{ __blob: true, type, bytes: ArrayBuffer }` and `get` rebuilds a `Blob` — so jsdom/fake-indexeddb tests never structured-clone a jsdom Blob.

- [ ] **Step 1: Write failing tests** (import `"fake-indexeddb/auto"` at the top; each test uses a unique db name)
  - put/get round-trip for an object and for a `Blob`-like value (`new Blob(["x"])` — check `size === 1`).
  - `delete` removes; `get` of missing key → `undefined`.
  - `deletePrefix("blobs","piece/a/")` removes `piece/a/1`, `piece/a/2`, keeps `piece/b/1`.
  - `list("pieceMeta", {index:"createdAt", direction:"prev"})` returns newest first.
  - a `QuotaExceededError` DOMException from a request surfaces as `QuotaError` (simulate by stubbing `IDBObjectStore.prototype.put` to throw `new DOMException("q","QuotaExceededError")` in one test, then restore).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement `idb.ts`** — one transaction per call; `deletePrefix` uses a key range `IDBKeyRange.bound(prefix, prefix + "\uffff")`.
- [ ] **Step 4: Run tests** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(storage): indexeddb wrapper`

**Completion criteria:** tests pass; no IndexedDB library dependency added.
