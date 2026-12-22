// Cross-tab liveness for pieces being painted. The painting tab holds an exclusive Web Lock named
// after the piece for the run's lifetime; the browser drops it when the tab closes or reloads, so
// recovery in any tab can tell a live piece from one a closed tab left behind.
// Fallback where navigator.locks is missing (old browsers, jsdom): a localStorage heartbeat.

export interface PieceLocks {
  /** Marks the piece live in this tab until the returned release() is called (or the tab goes away). */
  hold(id: string): Promise<() => void>;
  /** Ids (among `ids`) that a live tab, this one included, is painting. */
  alive(ids: string[]): Promise<Set<string>>;
}

export const lockName = (id: string): string => `genart-piece/${id}`;
const heartbeatKey = (id: string): string => `genart-piece-alive/${id}`;

/** Fallback heartbeat: refreshed every HEARTBEAT_MS; a beat older than STALE_MS means the tab is gone. */
export const HEARTBEAT_MS = 5_000;
export const STALE_MS = 30_000;

interface LockManagerLike {
  request(name: string, opts: { mode: "exclusive"; ifAvailable: true }, cb: (lock: unknown) => Promise<void>): Promise<unknown>;
  query(): Promise<{ held?: { name?: string }[] }>;
}

export function webLocks(locks: LockManagerLike): PieceLocks {
  return {
    hold(id) {
      return new Promise<() => void>((resolveHold) => {
        let release = () => {};
        const held = new Promise<void>((r) => (release = r));
        locks
          .request(lockName(id), { mode: "exclusive", ifAvailable: true }, (lock) => {
            // null: somebody already holds it (cannot happen for a fresh id); go on unlocked.
            resolveHold(release);
            return lock ? held : Promise.resolve();
          })
          .catch(() => resolveHold(() => {}));
      });
    },
    async alive(ids) {
      const held = new Set(((await locks.query()).held ?? []).map((l) => l.name));
      return new Set(ids.filter((id) => held.has(lockName(id))));
    },
  };
}

export function heartbeatLocks(storage: Storage, opts: { now?: () => number } = {}): PieceLocks {
  const now = opts.now ?? Date.now;
  return {
    async hold(id) {
      const beat = () => {
        try {
          storage.setItem(heartbeatKey(id), String(now()));
        } catch {
          // a full localStorage only costs the fallback's accuracy
        }
      };
      beat();
      const timer = setInterval(beat, HEARTBEAT_MS);
      return () => {
        clearInterval(timer);
        try {
          storage.removeItem(heartbeatKey(id));
        } catch {
          // ignore
        }
      };
    },
    async alive(ids) {
      const t = now();
      return new Set(
        ids.filter((id) => {
          const v = Number(storage.getItem(heartbeatKey(id)));
          return Number.isFinite(v) && v > 0 && t - v < STALE_MS;
        }),
      );
    },
  };
}

/** No liveness tracking: every in-progress piece counts as abandoned. */
export const noPieceLocks: PieceLocks = {
  hold: async () => () => {},
  alive: async () => new Set(),
};

/** Web Locks when the browser has them, else the localStorage heartbeat, else nothing. */
export function defaultPieceLocks(): PieceLocks {
  const nav = typeof navigator !== "undefined" ? (navigator as { locks?: LockManagerLike }) : undefined;
  if (nav?.locks && typeof nav.locks.request === "function" && typeof nav.locks.query === "function") return webLocks(nav.locks);
  try {
    if (typeof localStorage !== "undefined") return heartbeatLocks(localStorage);
  } catch {
    // localStorage access can throw (privacy settings)
  }
  return noPieceLocks;
}
