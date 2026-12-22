import type { AppServices } from "../app/services";
import { clear, h } from "./dom";

const cleanups = new WeakMap<HTMLElement, () => void>();

/** Stops any in-flight read or reset re-render for this root from touching it. */
export function disposeMemory(root: HTMLElement): void {
  cleanups.get(root)?.();
  cleanups.delete(root);
}

export async function renderMemory(root: HTMLElement, s: AppServices): Promise<void> {
  disposeMemory(root);
  let disposed = false;
  cleanups.set(root, () => { disposed = true; });
  const mem = await s.memory.read();
  if (disposed) return;
  clear(root);
  const techniques = mem.techniques.length
    ? mem.techniques.map((t) =>
        h(
          "article",
          { class: "technique-card" },
          h("h3", {}, t.name),
          h("p", {}, t.description),
          h("p", { class: "muted" }, `Params: ${t.params.length ? t.params.join(", ") : "none"}`),
          h("p", { class: "technique-steps" }, t.steps.map((st) => st.op).join(" → ")),
        ),
      )
    : [h("p", { class: "muted" }, "No techniques yet.")];
  const reset = h("button", {
    type: "button",
    class: "btn danger",
    on: {
      click: () => {
        if (!window.confirm("The artist will forget everything it has learned. Continue?")) return;
        reset.disabled = true;
        void s.memory
          .reset()
          .then(() => (disposed ? undefined : renderMemory(root, s)))
          .catch((e: unknown) => {
            if (disposed) return;
            reset.disabled = false;
            root.prepend(h("p", { class: "studio-notice", role: "alert" }, `Could not reset memory: ${e instanceof Error ? e.message : String(e)}`));
          });
      },
    },
  }, "Reset memory");
  root.append(
    h("h1", { class: "view-title" }, "Memory"),
    h("p", { class: "muted" }, `${mem.pieceCount} ${mem.pieceCount === 1 ? "piece" : "pieces"} · version ${mem.version}`),
    h("h2", {}, "Notes"),
    mem.notes.trim() ? h("p", { class: "memory-notes" }, mem.notes) : h("p", { class: "muted" }, "The artist hasn't written any notes yet."),
    h("h2", {}, "Techniques"),
    h("div", { class: "technique-grid" }, ...techniques),
    h("div", { class: "memory-actions" }, reset),
  );
}
