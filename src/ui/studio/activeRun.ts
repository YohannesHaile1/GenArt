import type { DirectorEvent, PieceHandle } from "../../director/director";

const EVENT_TYPES = ["journal", "thought_delta", "progress", "frame", "paused", "canvas", "ended", "debug"] as const;

/** A subscriber to the active run. `fail` fires when the piece's `done` promise rejects. */
export interface RunSubscriber {
  event(ev: DirectorEvent): void;
  fail(message: string): void;
}

/** The piece that is running (or just ended), owned at app level so it survives page navigation. */
export interface ActiveRun {
  readonly handle: PieceHandle;
  /** Recorded events in order, except `canvas` (see `bitmap`); only the latest `progress` is kept. */
  readonly history: DirectorEvent[];
  /** A private copy of the latest canvas bitmap (the view closes the bitmaps it draws). */
  bitmap: ImageBitmap | null;
  running: boolean;
  failure: string | null;
}

let current: ActiveRun | null = null;
let stopListening: (() => void) | null = null;
const subscribers = new Set<RunSubscriber>();
let bitmapSeq = 0;

export function getActiveRun(): ActiveRun | null {
  return current;
}

/** Forget the current run (and release its bitmap). Does not stop it. */
export function clearActiveRun(): void {
  stopListening?.();
  stopListening = null;
  current?.bitmap?.close();
  current = null;
}

/** Calls stop() on the active run if it is still running. */
export function stopActiveRun(): void {
  if (current?.running) current.handle.stop();
}

export function subscribeRun(s: RunSubscriber): () => void {
  subscribers.add(s);
  return () => { subscribers.delete(s); };
}

/** Takes ownership of a freshly started piece and records its events. */
export function registerRun(handle: PieceHandle): ActiveRun {
  clearActiveRun();
  const run: ActiveRun = { handle, history: [], bitmap: null, running: true, failure: null };
  current = run;
  const record = (ev: DirectorEvent): void => {
    if (current !== run) return;
    // a pause is over once the piece produces new work again
    if (ev.type === "journal" || ev.type === "frame" || ev.type === "thought_delta" || ev.type === "ended") {
      for (let i = run.history.length - 1; i >= 0; i--) if (run.history[i]?.type === "paused") run.history.splice(i, 1);
    }
    switch (ev.type) {
      case "canvas": {
        const seq = ++bitmapSeq;
        if (typeof createImageBitmap === "function") {
          void createImageBitmap(ev.bitmap).then((copy) => {
            if (current === run && seq === bitmapSeq) { run.bitmap?.close(); run.bitmap = copy; } else copy.close();
          }).catch(() => {});
        } else run.bitmap = ev.bitmap;
        break;
      }
      case "progress": {
        const i = run.history.findIndex((e) => e.type === "progress");
        if (i >= 0) run.history.splice(i, 1);
        run.history.push(ev);
        break;
      }
      case "thought_delta": {
        const last = run.history[run.history.length - 1];
        if (last?.type === "thought_delta" && last.round === ev.round) run.history[run.history.length - 1] = { ...last, text: last.text + ev.text };
        else run.history.push(ev);
        break;
      }
      case "ended":
        run.running = false;
        run.history.push(ev);
        break;
      default:
        run.history.push(ev);
    }
    for (const s of [...subscribers]) s.event(ev);
  };
  const offs = EVENT_TYPES.map((t) => {
    const fn = (e: Event): void => record((e as CustomEvent<DirectorEvent>).detail);
    handle.events.addEventListener(t, fn);
    return () => handle.events.removeEventListener(t, fn);
  });
  stopListening = () => offs.forEach((off) => off());
  handle.done.catch((e: unknown) => {
    if (current !== run) return;
    run.running = false;
    run.failure = e instanceof Error ? e.message : String(e);
    for (const s of [...subscribers]) s.fail(run.failure);
  });
  return run;
}

let pageHideInstalled = false;
/** On `pagehide`, stop the active run so the helper can release its session. Idempotent. */
export function installPageHideStop(): void {
  if (pageHideInstalled || typeof window === "undefined") return;
  pageHideInstalled = true;
  window.addEventListener("pagehide", () => stopActiveRun());
}
