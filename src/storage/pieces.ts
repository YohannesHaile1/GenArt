import type { Db } from "./idb";
import { defaultPieceLocks, type PieceLocks } from "./pieceLock";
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
  /** Releases for the pieces this tab is painting (see pieceLock.ts). */
  private held = new Map<string, () => void>();

  constructor(
    private readonly db: Db,
    private readonly locks: PieceLocks = defaultPieceLocks(),
  ) {}

  private release(id: string): void {
    const r = this.held.get(id);
    this.held.delete(id);
    r?.();
  }

  /** Serialises read-modify-write sequences; reports and re-throws failures. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run.catch((e: unknown) => {
      throw reportStorageError(e);
    });
  }

  /** The authoritative record and its derived meta row, in one transaction, so they cannot drift. */
  private write(rec: PieceRecord): Promise<void> {
    return this.db.putMany([
      { store: "pieces", key: rec.id, value: rec },
      { store: "pieceMeta", key: rec.id, value: toMeta(rec) },
    ]);
  }

  /**
   * An in-progress piece is marked live (cross-tab lock) before its record exists, for as long as it
   * runs here, so recovery in another tab never mistakes it for one a closed tab abandoned.
   */
  create(r: PieceRecord): Promise<void> {
    return this.exclusive(async () => {
      if (r.endedBy === "in_progress" && !this.held.has(r.id)) this.held.set(r.id, await this.locks.hold(r.id));
      try {
        await this.write(r);
      } catch (e) {
        this.release(r.id);
        throw e;
      }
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
      try {
        await this.write(next);
      } finally {
        // The run is over either way; a record left in_progress by a failed write is for recovery.
        if (next.endedBy !== "in_progress") this.release(r.id);
      }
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
      this.release(id);
    });
  }

  /**
   * Rewrites an ended piece's meta row if it drifted from the record. Record and meta are re-read in one
   * readonly transaction first, and only meta derived from the record is written, never the record.
   * A missing meta row is left missing: a delete removes meta first, so that piece was being deleted.
   */
  private async repairMeta(id: string, listed: PieceMeta | undefined): Promise<void> {
    if (!listed) return;
    const [rec, meta] = (await this.db.getMany([
      { store: "pieces", key: id },
      { store: "pieceMeta", key: id },
    ])) as [PieceRecord | undefined, PieceMeta | undefined];
    if (!rec || !meta || rec.endedBy === "in_progress") return;
    const want = toMeta(rec);
    if (JSON.stringify(meta) !== JSON.stringify(want)) await this.db.put("pieceMeta", id, want);
  }

  /**
   * Marks pieces a closed tab left "in progress" as interrupted, skipping any still painting in a live
   * tab (this one included). Also rebuilds meta rows that drifted from their records (older builds
   * wrote them in a separate transaction).
   */
  recoverInterrupted(): Promise<number> {
    return this.exclusive(async () => {
      // Scan authoritative records, not meta, so a stale meta row cannot hide a piece.
      const recs = await this.db.list<PieceRecord>("pieces");
      const metas = new Map((await this.db.list<PieceMeta>("pieceMeta")).map((m) => [m.id, m]));
      const inProgress = recs.filter((r) => r.endedBy === "in_progress").map((r) => r.id);
      const alive = inProgress.length ? await this.locks.alive(inProgress) : new Set<string>();
      let count = 0;
      for (const rec of recs) {
        // A live tab owns its piece: no repair of any kind, or a stale read here would overwrite its writes.
        if (alive.has(rec.id)) continue;
        if (rec.endedBy !== "in_progress") {
          await this.repairMeta(rec.id, metas.get(rec.id));
          continue;
        }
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
