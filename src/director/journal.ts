import type { JournalEntry } from "../shared/types";
import type { Clock } from "./clock";

/** Distributes Omit over the JournalEntry union so each kind keeps its own fields. */
type EntryBody<E> = E extends JournalEntry ? Omit<E, "t" | "round"> : never;

/** Piece journal: stamps entries with `t` (ms since the journal was created) and tracks what is not yet persisted. */
export class Journal {
  readonly entries: JournalEntry[] = [];
  private flushed = 0;
  private readonly t0: number;

  constructor(
    private readonly onEntry: (e: JournalEntry) => void,
    private readonly clock: Clock,
  ) {
    this.t0 = clock.now();
  }

  add(round: number, e: EntryBody<JournalEntry>): void {
    const entry = { ...e, t: this.clock.now() - this.t0, round } as JournalEntry;
    this.entries.push(entry);
    this.onEntry(entry);
  }

  /** Entries added since the last drain; marks them as flushed. */
  drainUnflushed(): JournalEntry[] {
    const out = this.entries.slice(this.flushed);
    this.flushed = this.entries.length;
    return out;
  }
}
