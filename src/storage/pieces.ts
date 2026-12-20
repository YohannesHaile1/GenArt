import type { Db } from "./idb";
import type { PieceStore } from "../director/stores";
import type { EndReason, JournalEntry, PieceRecord, Usage, Verdict } from "../shared/types";

export interface PieceMeta {
  id: string;
  createdAt: number;
  prompt: string;
  verdict: Verdict | null;
  endedBy: EndReason;
  usage: Usage;
  durationMs: number;
  rounds: number;
  finalImageId: string | null;
  lastFrameId: string | null;
  isRerunOf?: string;
}

const listeners = new Set<(e: Error) => void>();

/** Subscribe to storage write failures (quota etc.). Returns an unsubscribe function. */
export function onStorageError(cb: (e: Error) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function reportStorageError(e: unknown): Error {
  const err = e instanceof Error ? e : new Error(String(e));
  for (const cb of [...listeners]) {
    try {
      cb(err);
    } catch {
      // listener failures must not mask the storage error
    }
  }
  return err;
}

function lastFrameId(journal: JournalEntry[], fallback: string[] = []): string | null {
  for (let i = journal.length - 1; i >= 0; i--) {
    const e = journal[i]!;
    if (e.kind === "frame") return e.frameId;
  }
  return fallback[fallback.length - 1] ?? null;
}

function toMeta(r: PieceRecord): PieceMeta {
  const m: PieceMeta = {
    id: r.id,
    createdAt: r.createdAt,
    prompt: r.prompt,
    verdict: r.verdict,
    endedBy: r.endedBy,
    usage: r.usage,
    durationMs: r.durationMs,
    rounds: r.rounds,
    finalImageId: r.finalImageId,
    lastFrameId: lastFrameId(r.journal, r.frameIds),
  };
  if (r.isRerunOf !== undefined) m.isRerunOf = r.isRerunOf;
  return m;
}

export class IdbPieceStore implements PieceStore {
  private chain: Promise<unknown> = Promise.resolve();
  private persistAsked = false;

  constructor(private readonly db: Db) {}

  /** Serialises read-modify-write sequences; reports and re-throws failures. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run.catch((e: unknown) => {
      throw reportStorageError(e);
    });
  }

  /**
   * Write order: the authoritative record first, then the derived meta row.
   * A failure in between leaves meta stale; recoverInterrupted scans records
   * (not meta) and repairs meta, so drift is self-healing.
   */
  private async write(rec: PieceRecord): Promise<void> {
    await this.db.put("pieces", rec.id, rec);
    await this.db.put("pieceMeta", rec.id, toMeta(rec));
  }

  create(r: PieceRecord): Promise<void> {
    return this.exclusive(async () => {
      await this.write(r);
      if (!this.persistAsked) {
        this.persistAsked = true;
        try {
          await navigator.storage?.persist?.();
        } catch {
          // persistence is best effort
        }
      }
    });
  }

  appendJournal(id: string, entries: JournalEntry[]): Promise<void> {
    return this.exclusive(async () => {
      const rec = await this.db.get<PieceRecord>("pieces", id);
      if (!rec) throw new Error(`unknown piece: ${id}`);
      rec.journal = [...rec.journal, ...entries];
      await this.write(rec);
    });
  }

  putBlob(key: string, b: Blob): Promise<void> {
    // Blobs must be top-level values (idb.ts only encodes top-level Blobs).
    return this.exclusive(() => this.db.put("blobs", key, b));
  }

  finalize(r: PieceRecord): Promise<void> {
    return this.exclusive(async () => {
      const prev = await this.db.get<PieceRecord>("pieces", r.id);
      const next = prev && prev.journal.length > r.journal.length ? { ...r, journal: prev.journal } : r;
      await this.write(next);
    });
  }

  get(id: string): Promise<PieceRecord | undefined> {
    return this.db.get<PieceRecord>("pieces", id);
  }

  getBlob(key: string): Promise<Blob | undefined> {
    return this.db.get<Blob>("blobs", key);
  }

  list(): Promise<PieceMeta[]> {
    return this.db.list<PieceMeta>("pieceMeta", { index: "createdAt", direction: "prev" });
  }

  delete(id: string): Promise<void> {
    return this.exclusive(async () => {
      // Meta first: the piece leaves list() before its record and blobs go.
      await this.db.delete("pieceMeta", id);
      await this.db.delete("pieces", id);
      await this.db.deletePrefix("blobs", `piece/${id}/`);
    });
  }

  recoverInterrupted(): Promise<number> {
    return this.exclusive(async () => {
      // Scan authoritative records, not meta, so a stale meta row cannot hide a piece.
      const recs = await this.db.list<PieceRecord>("pieces");
      let count = 0;
      for (const rec of recs) {
        if (rec.endedBy !== "in_progress") continue;
        const last = rec.journal[rec.journal.length - 1];
        rec.journal = [
          ...rec.journal,
          { t: Date.now(), round: last?.round ?? rec.rounds, kind: "notice", level: "warn", text: "interrupted" },
        ];
        rec.endedBy = "error";
        await this.write(rec);
        count++;
      }
      return count;
    });
  }
}
