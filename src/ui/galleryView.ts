import type { AppServices } from "../app/services";
import type { EndReason } from "../shared/types";
import type { PieceMeta } from "../storage/pieces";
import { clear, h } from "./dom";
import { fmtTokens } from "./format";

const cleanups = new WeakMap<HTMLElement, () => void>();

/** Revokes object URLs and stops any in-flight render for this root. */
export function disposeGallery(root: HTMLElement): void {
  cleanups.get(root)?.();
  cleanups.delete(root);
}

export function excerpt(prompt: string, max = 80): string {
  return prompt.length > max ? `${prompt.slice(0, max)}…` : prompt;
}

export function endLabel(endedBy: EndReason): "stopped" | "interrupted" | "ended early" {
  if (endedBy === "user_stop") return "stopped";
  if (endedBy === "error" || endedBy === "in_progress") return "interrupted";
  return "ended early";
}

export function verdictBadge(m: Pick<PieceMeta, "verdict" | "endedBy">): HTMLElement {
  if (m.verdict) {
    return h("span", { class: "stars", title: m.verdict.reason }, "★".repeat(m.verdict.rating) + "☆".repeat(5 - m.verdict.rating));
  }
  return h("span", { class: "badge" }, endLabel(m.endedBy));
}

export async function renderGallery(root: HTMLElement, s: AppServices): Promise<void> {
  disposeGallery(root);
  const urls: string[] = [];
  let disposed = false;
  cleanups.set(root, () => {
    disposed = true;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls.length = 0;
  });

  const metas = await s.pieces.list();
  if (disposed) return;
  const thumbs = await Promise.all(
    metas.map(async (m) => {
      const key = m.finalImageId ?? m.lastFrameId;
      return key ? (await s.pieces.getBlob(key).catch(() => undefined)) : undefined;
    }),
  );
  if (disposed) return;

  clear(root);
  root.append(h("h1", { class: "view-title" }, "Gallery"));
  if (metas.length === 0) {
    root.append(h("p", { class: "empty-state" }, "No pieces yet — ", h("a", { href: "#/studio" }, "paint your first one"), "."));
    return;
  }
  const grid = h("div", { class: "gallery-grid" });
  metas.forEach((m, i) => {
    const blob = thumbs[i];
    let thumb: HTMLElement;
    if (blob) {
      const url = URL.createObjectURL(blob);
      urls.push(url);
      thumb = h("img", { class: "gallery-thumb", src: url, alt: "", loading: "lazy" });
    } else {
      thumb = h("div", { class: "gallery-thumb placeholder-thumb", "aria-hidden": "true" });
    }
    const u = m.usage;
    const tokens = u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens;
    grid.append(
      h(
        "a",
        { class: "gallery-card", href: `#/piece/${encodeURIComponent(m.id)}` },
        thumb,
        h("p", { class: "gallery-prompt" }, excerpt(m.prompt)),
        h("div", { class: "gallery-meta" }, verdictBadge(m), h("span", { class: "muted" }, new Date(m.createdAt).toLocaleDateString()), h("span", { class: "muted" }, `${fmtTokens(tokens)} tokens`)),
      ),
    );
  });
  root.append(grid);
}
