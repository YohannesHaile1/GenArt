import type { FrameReason } from "../../shared/types";
import { h } from "../dom";

export function createFilmstrip(onOpen: (blob: Blob, label: string) => void): {
  el: HTMLElement;
  add(frameId: string, blob: Blob, round: number, reason: FrameReason): void;
  dispose(): void;
} {
  const el = h("div", { class: "filmstrip-strip", role: "list", "aria-label": "Snapshots" });
  const urls: string[] = [];
  let disposed = false;
  return {
    el,
    add(frameId, blob, round, reason) {
      if (disposed) return;
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const label = `round ${round} · ${reason.replace(/_/g, " ")}`;
      const btn = h(
        "button",
        { type: "button", class: "film-thumb", role: "listitem", "data-frame": frameId, title: label, "aria-label": `Open snapshot, ${label}`, on: { click: () => onOpen(blob, label) } },
        h("img", { src: url, alt: label }),
        h("span", { class: "film-label" }, label),
      );
      el.append(btn);
      el.scrollLeft = el.scrollWidth;
    },
    dispose() {
      disposed = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.length = 0;
    },
  };
}
