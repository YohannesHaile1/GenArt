import { STAGES, type Stage } from "../../shared/types";
import { h } from "../dom";

const BACK_MS = 3000;

export function createStageMeter(): { el: HTMLElement; set(stage: Stage | null): void; finish(reason: string): void } {
  const segs = STAGES.map((s) => h("li", { class: "stage-seg", "data-stage": s }, s));
  const note = h("span", { class: "stage-note", role: "status" });
  const el = h("div", { class: "stage-meter" }, h("ol", { class: "stage-list" }, ...segs), note);
  let index = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const paint = (cur: number, allDone: boolean): void => {
    segs.forEach((seg, i) => {
      seg.classList.toggle("done", allDone || i < cur);
      seg.classList.toggle("current", !allDone && i === cur);
      if (!allDone && i === cur) seg.setAttribute("aria-current", "step");
      else seg.removeAttribute("aria-current");
    });
  };
  const clearBack = (): void => {
    clearTimeout(timer);
    el.classList.remove("back");
    note.textContent = "";
  };

  return {
    el,
    set(stage) {
      if (stage === null) { clearBack(); index = -1; paint(-1, false); return; }
      const next = STAGES.indexOf(stage);
      if (next !== index) clearBack();
      if (next < index) {
        el.classList.add("back");
        note.textContent = `↩ back to ${stage}`;
        timer = setTimeout(clearBack, BACK_MS);
      }
      index = next;
      paint(next, false);
    },
    finish(reason) {
      clearBack();
      paint(index, true);
      note.textContent = reason;
    },
  };
}
