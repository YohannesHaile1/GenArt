import type { ArtistBackend, HealthStatus } from "../director/backend";
import { clear, h } from "./dom";

const DOWN: HealthStatus = { ok: false, loggedIn: false, authMode: "unknown", models: [] };
const NOT_RESPONDING: HealthStatus = { ...DOWN, detail: "Helper not responding. Check that npm run studio is still running." };

export function mountHelperStatus(
  el: HTMLElement,
  backend: Pick<ArtistBackend, "health">,
  opts: { intervalMs?: number; timeoutMs?: number } = {},
): { refresh(): Promise<HealthStatus>; dispose(): void } {
  const intervalMs = opts.intervalMs ?? 15000;
  const timeoutMs = opts.timeoutMs ?? 4000;
  let disposed = false;
  let inflight: Promise<HealthStatus> | null = null;

  const draw = (tone: "ok" | "warn" | "bad" | "idle", label: string, tip: string): void => {
    clear(el);
    el.append(h("span", { class: "helper-status", title: tip }, h("span", { class: `status-dot ${tone}` }), h("span", { class: "status-label" }, label)));
  };

  const render = (s: HealthStatus): void => {
    if (s === NOT_RESPONDING) draw("bad", "Helper not responding", s.detail ?? "");
    else if (!s.ok) draw("bad", "Helper not running", s.detail ?? "Start the helper with npm run studio.");
    else if (!s.loggedIn) draw("warn", "Not logged in", s.detail ?? "Log in to Claude in a terminal, then refresh.");
    else draw("ok", "Ready", s.detail ?? "Helper is running and logged in.");
  };

  const check = async (): Promise<HealthStatus> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<HealthStatus>((resolve) => { timer = setTimeout(() => resolve(NOT_RESPONDING), timeoutMs); });
    let s: HealthStatus;
    try { s = await Promise.race([backend.health(), timeout]); } catch { s = DOWN; }
    clearTimeout(timer);
    if (!disposed) render(s);
    return s;
  };

  const refresh = (): Promise<HealthStatus> => {
    if (inflight) return inflight;
    inflight = check().finally(() => { inflight = null; });
    return inflight;
  };

  draw("idle", "Checking…", "Checking the helper.");
  void refresh();
  const timer = setInterval(() => { void refresh(); }, intervalMs);
  return { refresh, dispose: () => { disposed = true; clearInterval(timer); } };
}
