import { h } from "../dom";

let closeCurrent: (() => void) | null = null;

/** Close the open lightbox, if any. */
export function closeLightbox(): void {
  closeCurrent?.();
}

export function showLightbox(blob: Blob, label: string): void {
  closeCurrent?.();
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const url = URL.createObjectURL(blob);
  const onKey = (e: KeyboardEvent): void => { if (e.key === "Escape") close(); };
  const close = (): void => {
    document.removeEventListener("keydown", onKey);
    box.remove();
    URL.revokeObjectURL(url);
    if (opener?.isConnected) opener.focus();
    if (closeCurrent === close) closeCurrent = null;
  };
  const closeBtn = h("button", { type: "button", class: "btn", on: { click: close } }, "Close");
  const box = h(
    "div",
    { class: "lightbox", role: "dialog", "aria-modal": "true", "aria-label": label, on: { click: (e) => { if (e.target === box) close(); } } },
    h("figure", {}, h("img", { src: url, alt: label }), h("figcaption", {}, label)),
    closeBtn,
  );
  document.addEventListener("keydown", onKey);
  document.body.append(box);
  closeBtn.focus();
  closeCurrent = close;
}
