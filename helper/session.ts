// One SDK query per session, in memory only. A pump reads the query's event stream for the
// session's whole life and hands events to the single in-flight turn.
import { randomUUID } from "node:crypto";
import type { BackendErrorCode } from "../src/director/backend";
import { ERROR_MESSAGES } from "../src/director/errorMessages";
import type { Usage } from "../src/shared/types";
import { mapSdkError } from "./errors";
import type { OpenOpts, SdkEvent, SdkFactory, SdkQuery, UserMsg } from "./sdkAdapter";
import { ThoughtExtractor } from "./thoughtExtractor";

/** Idle sessions are reaped after 30 min: far above the 5-minute piece ceiling, far below 6 h. */
export const DEFAULT_IDLE_MS = 30 * 60 * 1000; // 1800000
/** A session whose last turn hit the usage limit is kept 6 h, so a usage-limit pause doesn't lose it (design phase 3). */
export const USAGE_LIMIT_IDLE_MS = 6 * 3600 * 1000; // 21600000
/** Open sessions (one CLI process each). Opening past this closes the least-recently-used idle session. */
export const MAX_SESSIONS = 4;

export class TurnError extends Error {
  constructor(
    public code: BackendErrorCode,
    message: string = ERROR_MESSAGES[code],
    public resetsAt?: number,
  ) {
    super(message);
    this.name = "TurnError";
    if (resetsAt === undefined) delete this.resetsAt;
  }
}

interface Turn {
  extractor: ThoughtExtractor;
  onDelta: (s: string) => void;
  resolve: (v: { turn: unknown; usage: Usage }) => void;
  reject: (e: TurnError) => void;
  interrupted: boolean;
  /** caller's promise has been settled */
  settled: boolean;
  /** the SDK has ended this turn (result or error event seen) */
  ended: Promise<void>;
  markEnded: () => void;
}

interface Handle {
  q: SdkQuery;
  lastUsed: number;
  cur: Turn | null;
  /** the last turn ended with usage_limit: keep the session for the long idle window */
  limited: boolean;
}

function toTurnError(ev: Extract<SdkEvent, { kind: "error" }>): TurnError {
  const m = mapSdkError(ev.error);
  const code = ev.code ?? m.code;
  const resetsAt = code === "usage_limit" ? (ev.resetsAt ?? m.resetsAt) : undefined;
  return new TurnError(code, ERROR_MESSAGES[code], resetsAt);
}

export class SessionManager {
  private sessions = new Map<string, Handle>();
  private idleMs: number;
  private limitedIdleMs: number;
  private maxSessions: number;
  private now: () => number;
  private graceMs: number;

  constructor(
    private factory: SdkFactory,
    opts: { idleMs?: number; limitedIdleMs?: number; maxSessions?: number; now?: () => number; interruptGraceMs?: number } = {},
  ) {
    this.idleMs = opts.idleMs ?? DEFAULT_IDLE_MS;
    this.limitedIdleMs = opts.limitedIdleMs ?? USAGE_LIMIT_IDLE_MS;
    this.maxSessions = opts.maxSessions ?? MAX_SESSIONS;
    this.now = opts.now ?? Date.now;
    this.graceMs = opts.interruptGraceMs ?? 5000;
  }

  has(id: string): boolean {
    return this.sessions.has(id);
  }

  get size(): number {
    return this.sessions.size;
  }

  open(o: OpenOpts): string {
    this.evictForOpen();
    const id = randomUUID();
    const h: Handle = { q: this.factory.open(o), lastUsed: this.now(), cur: null, limited: false };
    this.sessions.set(id, h);
    void this.pump(id, h);
    return id;
  }

  /**
   * Makes room for one more session: while at the cap, closes the least-recently-used idle session.
   * A session with a turn in flight is never closed; if every session is busy the cap is exceeded
   * (each busy session has a live client streaming it).
   */
  private evictForOpen(): void {
    while (this.sessions.size >= this.maxSessions) {
      let lru: [string, Handle] | null = null;
      for (const e of this.sessions) if (!e[1].cur && (!lru || e[1].lastUsed < lru[1].lastUsed)) lru = e;
      if (!lru) return;
      this.stop(lru[0]);
    }
  }

  private async pump(id: string, h: Handle): Promise<void> {
    try {
      for await (const ev of h.q.messages) {
        const t = h.cur;
        if (!t) continue; // nothing listening (e.g. stray event)
        if (ev.kind === "delta") {
          if (t.settled) continue;
          const out = t.extractor.push(ev.text);
          if (out) {
            try {
              t.onDelta(out);
            } catch {
              /* a broken listener must not kill the session */
            }
          }
          continue;
        }
        h.cur = null;
        h.lastUsed = this.now();
        h.limited = ev.kind === "error" && toTurnError(ev).code === "usage_limit";
        t.markEnded();
        if (t.settled) continue;
        t.settled = true;
        if (t.interrupted) t.reject(new TurnError("interrupted"));
        else if (ev.kind === "result") t.resolve({ turn: ev.structured, usage: ev.usage });
        else t.reject(toTurnError(ev));
      }
    } catch {
      /* the adapter turns stream errors into events; anything else ends the session */
    }
    // The query is finished: the session cannot take more turns.
    const t = h.cur;
    h.cur = null;
    if (t) {
      t.markEnded();
      if (!t.settled) {
        t.settled = true;
        t.reject(new TurnError(t.interrupted ? "interrupted" : "aborted"));
      }
    }
    if (this.sessions.get(id) === h) {
      this.sessions.delete(id);
      h.q.close();
    }
  }

  async turn(id: string, msg: UserMsg, onDelta: (thoughtChars: string) => void): Promise<{ turn: unknown; usage: Usage }> {
    const h = this.sessions.get(id);
    if (!h) throw new TurnError("aborted");
    // One turn at a time. An interrupted turn stays current until the SDK ends it (or the session is
    // stopped after the grace period), so a late result can never be handed to a later turn.
    if (h.cur) throw new TurnError("internal", "turn already in progress");
    h.lastUsed = this.now();
    return new Promise((resolve, reject) => {
      let markEnded = () => {};
      const ended = new Promise<void>((r) => (markEnded = r));
      h.cur = { extractor: new ThoughtExtractor(), onDelta, resolve, reject, interrupted: false, settled: false, ended, markEnded };
      try {
        h.q.push(msg);
      } catch (e) {
        const t = h.cur;
        h.cur = null;
        if (t && !t.settled) {
          t.settled = true;
          reject(toTurnError({ kind: "error", error: e }));
        }
      }
    });
  }

  /**
   * Interrupts the in-flight turn and waits, at most graceMs, for the SDK to end it. If the SDK does
   * not end the turn in time (or interrupt() itself hangs), the query is poisoned: the session is
   * stopped, the turn rejects with "aborted", and the client opens a fresh session.
   */
  async interrupt(id: string): Promise<void> {
    const h = this.sessions.get(id);
    const t = h?.cur;
    if (!h || !t || t.settled || t.interrupted) return;
    t.interrupted = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<"timeout">((r) => {
      timer = setTimeout(() => r("timeout"), this.graceMs);
    });
    Promise.resolve()
      .then(() => h.q.interrupt())
      .catch(() => {
        /* the grace timer still bounds the wait */
      });
    const r = await Promise.race([t.ended.then(() => "ended" as const), timedOut]);
    clearTimeout(timer);
    if (r === "timeout" && this.sessions.get(id) === h && h.cur === t) this.stop(id);
  }

  stop(id: string): void {
    const h = this.sessions.get(id);
    if (!h) return;
    this.sessions.delete(id);
    const t = h.cur;
    h.cur = null;
    if (t) {
      t.markEnded();
      if (!t.settled) {
        t.settled = true;
        t.reject(new TurnError("aborted"));
      }
    }
    try {
      h.q.close();
    } catch {
      /* already closed */
    }
  }

  sweepIdle(): void {
    const now = this.now();
    for (const [id, h] of this.sessions) {
      if (h.cur && !h.cur.settled) continue;
      if (now - h.lastUsed > (h.limited ? this.limitedIdleMs : this.idleMs)) this.stop(id);
    }
  }

  closeAll(): void {
    for (const id of [...this.sessions.keys()]) this.stop(id);
  }
}
