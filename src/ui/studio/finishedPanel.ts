import type { PieceRecord } from "../../shared/types";
import { h } from "../dom";
import { fmtTime, fmtTokens } from "../format";

export function showFinished(
  root: HTMLElement,
  r: PieceRecord,
  actions: { exportPng(): void; rerun(): void; newPiece(): void; openInGallery(): void },
): () => void {
  const verdict = r.verdict
    ? h("p", { class: "finished-verdict" }, h("span", { class: "stars" }, "★".repeat(r.verdict.rating) + "☆".repeat(5 - r.verdict.rating)), ` ${r.verdict.reason}`)
    : h("p", { class: "finished-verdict" }, r.endedBy === "user_stop" ? "Stopped by you" : `Ended: ${r.endedBy}`);
  const u = r.usage;
  const tokens = u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  const btn = (label: string, fn: () => void, primary = false) => h("button", { type: "button", class: primary ? "btn primary" : "btn", on: { click: () => fn() } }, label);
  const el = h(
    "div",
    { class: "finished", role: "region", "aria-label": "Piece finished" },
    h("h2", {}, "Finished"),
    verdict,
    h("p", { class: "muted" }, `${fmtTime(r.durationMs)} · ${fmtTokens(tokens)} tokens`),
    h("div", { class: "overlay-actions" }, btn("Export PNG", actions.exportPng, true), btn("Rerun", actions.rerun), btn("New piece", actions.newPiece), btn("Open in gallery", actions.openInGallery)),
  );
  root.append(el);
  return () => el.remove();
}
