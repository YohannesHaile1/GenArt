import type { JournalEntry, MemorySnapshot, PieceRecord } from "../shared/types";

export interface PieceStore {
  create(r: PieceRecord): Promise<void>;
  appendJournal(id: string, entries: JournalEntry[]): Promise<void>;
  putBlob(key: string, b: Blob): Promise<void>;
  finalize(r: PieceRecord): Promise<void>;
  get(id: string): Promise<PieceRecord | undefined>;
}

export interface MemoryStore {
  read(): Promise<MemorySnapshot>;
  commit(next: MemorySnapshot): Promise<void>;
}

export const EMPTY_MEMORY: MemorySnapshot = { version: 0, notes: "", techniques: [], pieceCount: 0 };

const clone = <T>(v: T): T => structuredClone(v);

export class InMemoryPieceStore implements PieceStore {
  readonly blobs = new Map<string, Blob>();
  readonly records = new Map<string, PieceRecord>();

  async create(r: PieceRecord): Promise<void> {
    this.records.set(r.id, clone(r));
  }

  async appendJournal(id: string, entries: JournalEntry[]): Promise<void> {
    const rec = this.records.get(id);
    if (!rec) throw new Error(`unknown piece: ${id}`);
    rec.journal.push(...clone(entries));
  }

  async putBlob(key: string, b: Blob): Promise<void> {
    this.blobs.set(key, b);
  }

  /** Finalize replaces the record but keeps journal entries appended earlier if the final one is shorter. */
  async finalize(r: PieceRecord): Promise<void> {
    const prev = this.records.get(r.id);
    const next = clone(r);
    if (prev && prev.journal.length > next.journal.length) next.journal = prev.journal;
    this.records.set(r.id, next);
  }

  async get(id: string): Promise<PieceRecord | undefined> {
    const rec = this.records.get(id);
    return rec ? clone(rec) : undefined;
  }
}

export class InMemoryMemoryStore implements MemoryStore {
  private snap: MemorySnapshot;

  constructor(initial: MemorySnapshot = EMPTY_MEMORY) {
    this.snap = clone(initial);
  }

  async read(): Promise<MemorySnapshot> {
    return clone(this.snap);
  }

  async commit(next: MemorySnapshot): Promise<void> {
    this.snap = clone(next);
  }
}
