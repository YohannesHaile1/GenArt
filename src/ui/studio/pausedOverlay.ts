import type { DirectorEvent } from "../../director/director";
import { h } from "../dom";

export function showPaused(
  root: HTMLElement,
  e: Extract<DirectorEvent, { type: "paused" }>,
  actions: { retry(): void; end(): void },
): () => void {
  const reset = e.resetsAt !== undefined
    ? h("p", { class: "overlay-sub" }, `Resets at ${new Date(e.resetsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?([AP]M)$/i, (_m, ap: string) => ` ${ap.toLowerCase()}`)}`)
    : null;
  const retry = h("button", { type: "button", class: "btn primary", on: { click: () => actions.retry() } }, "Retry");
  const end = h("button", { type: "button", class: "btn", on: { click: () => actions.end() } }, "End piece");
  const el = h(
    "div",
    { class: "overlay paused", role: "alertdialog", "aria-label": "Painting paused" },
    h("div", { class: "overlay-card" }, h("h2", {}, "Paused"), h("p", {}, e.message), reset, h("div", { class: "overlay-actions" }, retry, end)),
  );
  root.append(el);
  retry.focus();
  return () => el.remove();
}
