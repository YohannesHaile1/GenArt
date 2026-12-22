import type { DirectorEvent } from "../director/director";
import { weightedUsage } from "../director/budgets";
import type { Usage } from "../shared/types";
import { h } from "./dom";

interface Row { round: number; aiMs: number; engineMs: number; usage: Usage; activeMs: number | null; totalWeighted: number | null }

const HEAD = ["round", "AI ms", "engine ms", "in", "out", "cache read", "cache write", "weighted (round)", "weighted (total)", "active s"];

/** Compact per-round table for `?debug`. All values are numbers rendered as text. */
export function createDebugPanel(): { el: HTMLElement; onEvent(e: DirectorEvent): void; reset(): void } {
  const body = h("tbody");
  const el = h(
    "section",
    { class: "debug-panel", "aria-label": "Debug" },
    h("h3", {}, "Debug"),
    h("table", {}, h("thead", {}, h("tr", {}, ...HEAD.map((t) => h("th", {}, t)))), body),
  );
  const rows = new Map<number, Row>();

  const render = (): void => {
    body.replaceChildren(
      ...[...rows.values()].sort((a, b) => a.round - b.round).map((r) => {
        const cells = [
          String(r.round),
          String(Math.round(r.aiMs)),
          String(Math.round(r.engineMs)),
          String(r.usage.inputTokens),
          String(r.usage.outputTokens),
          String(r.usage.cacheReadTokens),
          String(r.usage.cacheWriteTokens),
          String(Math.round(weightedUsage(r.usage))),
          r.totalWeighted === null ? "" : String(Math.round(r.totalWeighted)),
          r.activeMs === null ? "" : (r.activeMs / 1000).toFixed(1),
        ];
        return h("tr", {}, ...cells.map((c) => h("td", {}, c)));
      }),
    );
  };

  return {
    el,
    onEvent(e) {
      if (e.type === "debug") {
        const prev = rows.get(e.round);
        rows.set(e.round, { round: e.round, aiMs: e.aiMs, engineMs: e.engineMs, usage: { ...e.usage }, activeMs: prev?.activeMs ?? null, totalWeighted: prev?.totalWeighted ?? null });
        render();
      } else if (e.type === "progress") {
        const r = rows.get(e.round);
        if (r) { r.activeMs = e.elapsedMs; r.totalWeighted = e.weightedUsage; render(); }
      }
    },
    reset() {
      rows.clear();
      render();
    },
  };
}
