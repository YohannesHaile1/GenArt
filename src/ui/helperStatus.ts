import type { ArtistBackend, HealthStatus } from "../director/backend";
import { clear, h } from "./dom";

const DOWN: HealthStatus = { ok: false, loggedIn: false, authMode: "unknown", models: [] };

export function mountHelperStatus(
  el: HTMLElement,
  backend: Pick<ArtistBackend, "health">,
  opts: { intervalMs?: number } = {},
): { refresh(): Promise<HealthStatus>; dispose(): void } {
  const intervalMs = opts.intervalMs ?? 15000;
  let disposed = false;

  const render = (s: HealthStatus): void => {
    let tone: "ok" | "warn" | "bad";
    let label: string;
    let tip: string;
    if (!s.ok) { tone = "bad"; label = "Helper not running"; tip = s.detail ?? "Start the helper with npm run helper."; }
    else if (!s.loggedIn) { tone = "warn"; label = "Not logged in"; tip = s.detail ?? "Log in to Claude in a terminal, then refresh."; }
    else { tone = "ok"; label = "Ready"; tip = s.detail ?? "Helper is running and logged in."; }
    clear(el);
    el.append(h("span", { class: "helper-status", title: tip }, h("span", { class: `status-dot ${tone}` }), h("span", { class: "status-label" }, label)));
  };

  const refresh = async (): Promise<HealthStatus> => {
    let s: HealthStatus;
    try { s = await backend.health(); } catch { s = DOWN; }
    if (!disposed) render(s);
    return s;
  };

  void refresh();
  const timer = setInterval(() => { void refresh(); }, intervalMs);
  return { refresh, dispose: () => { disposed = true; clearInterval(timer); } };
}
