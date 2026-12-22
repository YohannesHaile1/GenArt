export type StoreName = "pieces" | "pieceMeta" | "blobs" | "memory" | "settings";

const STORES: StoreName[] = ["pieces", "pieceMeta", "blobs", "memory", "settings"];

export class QuotaError extends Error {
  constructor(message = "Storage quota exceeded") {
    super(message);
    this.name = "QuotaError";
  }
}

export interface Db {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put<T>(store: StoreName, key: string, value: T): Promise<void>;
  /** Several puts, across stores, in one transaction: all land or none do. */
  putMany(entries: { store: StoreName; key: string; value: unknown }[]): Promise<void>;
  /** Several gets, across stores, in one readonly transaction (a consistent snapshot). */
  getMany(entries: { store: StoreName; key: string }[]): Promise<unknown[]>;
  delete(store: StoreName, key: string): Promise<void>;
  deletePrefix(store: StoreName, prefix: string): Promise<void>;
  list<T>(store: StoreName, opts?: { index?: "createdAt"; direction?: "next" | "prev" }): Promise<T[]>;
  close(): void;
}

interface BlobRecord {
  __blob: true;
  type: string;
  bytes: ArrayBuffer;
}

const isBlobRecord = (v: unknown): v is BlobRecord =>
  typeof v === "object" && v !== null && (v as { __blob?: unknown }).__blob === true;

function mapError(e: unknown): unknown {
  if ((e as { name?: unknown } | null)?.name === "QuotaExceededError") return new QuotaError((e as Error).message);
  return e;
}

async function encode(value: unknown): Promise<unknown> {
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    const rec: BlobRecord = { __blob: true, type: value.type, bytes: await readBytes(value) };
    return rec;
  }
  return value;
}

function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

function decode<T>(value: unknown): T {
  if (isBlobRecord(value)) return new Blob([value.bytes], { type: value.type }) as T;
  return value as T;
}

export function openDb(name = "pixel-artist"): Promise<Db> {
  return new Promise<Db>((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        const store = db.createObjectStore(s);
        if (s === "pieceMeta") store.createIndex("createdAt", "createdAt");
      }
    };
    req.onerror = () => reject(mapError(req.error));
    req.onsuccess = () => resolve(wrap(req.result));
  });
}

function wrap(db: IDBDatabase): Db {
  // One transaction per call; resolves with fn's result once the transaction completes.
  function run<R>(
    store: StoreName,
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore, setResult: (r: R) => void) => void,
  ): Promise<R> {
    return runTx<R>([store], mode, (tx, set) => fn(tx.objectStore(store), set));
  }

  function runTx<R>(
    stores: StoreName[],
    mode: IDBTransactionMode,
    fn: (tx: IDBTransaction, setResult: (r: R) => void) => void,
  ): Promise<R> {
    return new Promise<R>((resolve, reject) => {
      let tx: IDBTransaction | undefined;
      try {
        tx = db.transaction(stores, mode);
        const t = tx;
        let result: R;
        t.oncomplete = () => resolve(result);
        const fail = (err: unknown) => reject(mapError(err ?? new Error("IndexedDB transaction failed")));
        t.onerror = (ev) => fail((ev.target as IDBRequest | null)?.error ?? t.error);
        t.onabort = () => fail(t.error);
        fn(t, (r) => {
          result = r;
        });
      } catch (e) {
        // e.g. DataCloneError from a put: abort so earlier requests in this transaction are rolled back
        try {
          tx?.abort();
        } catch {
          // already finished
        }
        reject(mapError(e));
      }
    });
  }

  return {
    get: <T>(store: StoreName, key: string) =>
      run<T | undefined>(store, "readonly", (s, set) => {
        const r = s.get(key);
        r.onsuccess = () => set(r.result === undefined ? undefined : decode<T>(r.result));
      }),
    async put<T>(store: StoreName, key: string, value: T) {
      const v = await encode(value);
      await run<void>(store, "readwrite", (s) => {
        s.put(v, key);
      });
    },
    async putMany(entries) {
      const encoded = await Promise.all(entries.map(async (e) => ({ ...e, value: await encode(e.value) })));
      const stores = [...new Set(encoded.map((e) => e.store))];
      if (stores.length === 0) return;
      await runTx<void>(stores, "readwrite", (tx) => {
        for (const e of encoded) tx.objectStore(e.store).put(e.value, e.key);
      });
    },
    getMany(entries) {
      const stores = [...new Set(entries.map((e) => e.store))];
      if (stores.length === 0) return Promise.resolve([]);
      return runTx<unknown[]>(stores, "readonly", (tx, set) => {
        const out: unknown[] = new Array<unknown>(entries.length);
        set(out);
        entries.forEach((e, i) => {
          const r = tx.objectStore(e.store).get(e.key);
          r.onsuccess = () => {
            out[i] = r.result === undefined ? undefined : decode<unknown>(r.result);
          };
        });
      });
    },
    delete: (store, key) =>
      run<void>(store, "readwrite", (s) => {
        s.delete(key);
      }),
    deletePrefix: (store, prefix) =>
      run<void>(store, "readwrite", (s) => {
        s.delete(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      }),
    list: <T>(store: StoreName, opts?: { index?: "createdAt"; direction?: "next" | "prev" }) =>
      run<T[]>(store, "readonly", (s, set) => {
        const source = opts?.index ? s.index(opts.index) : s;
        const out: T[] = [];
        const r = source.openCursor(null, opts?.direction ?? "next");
        r.onsuccess = () => {
          const c = r.result;
          if (c) {
            out.push(decode<T>(c.value));
            c.continue();
          } else set(out);
        };
      }),
    close: () => db.close(),
  };
}
