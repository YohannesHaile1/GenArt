import type { Db } from "./idb";
import { EMPTY_MEMORY, type MemoryStore } from "../director/stores";
import type { MemorySnapshot } from "../shared/types";
import { reportStorageError } from "./pieces";

const KEY = "current";

export class IdbMemoryStore implements MemoryStore {
  constructor(private readonly db: Db) {}

  async read(): Promise<MemorySnapshot> {
    const v = await this.db.get<MemorySnapshot>("memory", KEY);
    return v ?? structuredClone(EMPTY_MEMORY);
  }

  async commit(next: MemorySnapshot): Promise<void> {
    try {
      await this.db.put("memory", KEY, next);
    } catch (e) {
      throw reportStorageError(e);
    }
  }

  async reset(): Promise<MemorySnapshot> {
    const cur = await this.read();
    const next: MemorySnapshot = { version: cur.version + 1, notes: "", techniques: [], pieceCount: 0 };
    await this.commit(next);
    return next;
  }
}
