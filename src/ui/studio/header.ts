import type { DirectorEvent } from "../../director/director";
import { h } from "../dom";
import { fmtPct, fmtTime } from "../format";

type Progress = Extract<DirectorEvent, { type: "progress" }>;

export function usageBar(pct: number): string {
  const filled = Math.max(0, Math.min(4, Math.ceil(pct / 25)));
  return "▮".repeat(filled) + "▯".repeat(4 - filled);
}

export function createHeader(onStop: () => void): { el: HTMLElement; update(p: Progress): void; setRunning(running: boolean): void } {
  const text = h("span", { class: "hdr-text" });
  const stop = h("button", { type: "button", class: "btn stop", hidden: true, on: { click: () => onStop() } }, "Stop");
  const el = h("div", { class: "studio-header" }, text, stop);
  return {
    el,
    update(p) {
      text.textContent = `round ${p.round}/${p.budgets.roundBudget} · ${fmtTime(p.elapsedMs)} / ${fmtTime(p.budgets.timeBudgetSec * 1000)} · usage ${usageBar(p.usagePct)} ${fmtPct(p.usagePct)}`;
    },
    setRunning(running) {
      stop.hidden = !running;
    },
  };
}
