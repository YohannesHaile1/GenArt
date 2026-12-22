import type { AppServices } from "../app/services";
import { triggerDownload } from "../app/services";
import type { PieceRecord } from "../shared/types";
import { clear, h } from "./dom";
import { createFilmstrip } from "./studio/filmstrip";
import { createJournalView } from "./studio/journalView";
import { showLightbox } from "./studio/lightbox";
import { fmtTime, fmtTokens } from "./format";
import { go } from "./router";

const cleanups = new WeakMap<HTMLElement, () => void>();

export function disposePiece(root: HTMLElement): void {
  cleanups.get(root)?.();
  cleanups.delete(root);
}

export async function renderPiece(root: HTMLElement, s: AppServices, id: string): Promise<void> {
  disposePiece(root);
  let disposed = false;
  const urls: string[] = [];
  const parts: { dispose(): void }[] = [];
  cleanups.set(root, () => {
    disposed = true;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls.length = 0;
    parts.forEach((p) => p.dispose());
    parts.length = 0;
  });

  const rec = await s.pieces.get(id);
  if (disposed) return;
  if (!rec) {
    clear(root);
    root.append(h("h1", { class: "view-title" }, "Piece not found"), h("p", {}, h("a", { href: "#/gallery" }, "Back to gallery")));
    return;
  }
  const finalBlob = rec.finalImageId ? await s.pieces.getBlob(rec.finalImageId).catch(() => undefined) : undefined;
  const frames = await Promise.all(rec.frameIds.map(async (f) => [f, await s.pieces.getBlob(f).catch(() => undefined)] as const));
  if (disposed) return;

  const notice = h("p", { class: "studio-notice", role: "alert", hidden: true });
  const showError = (m: string): void => { notice.textContent = m; notice.hidden = false; };

  const journal = createJournalView({ readOnly: true });
  parts.push(journal);
  const film = createFilmstrip((blob, label) => showLightbox(blob, label));
  parts.push(film);

  const frameEntries = new Map<string, { round: number; reason: PieceRecord["journal"][number] }>();
  for (const e of rec.journal) if (e.kind === "frame") frameEntries.set(e.frameId, { round: e.round, reason: e });
  for (const [fid, blob] of frames) {
    if (!blob) continue;
    journal.frameBlob(fid, blob);
    const meta = frameEntries.get(fid);
    const reason = meta && meta.reason.kind === "frame" ? meta.reason.reason : "interval";
    film.add(fid, blob, meta?.round ?? 0, reason);
  }
  for (const e of rec.journal) journal.add(e);
  journal.flush();

  let hero: HTMLElement;
  if (finalBlob) {
    const url = URL.createObjectURL(finalBlob);
    urls.push(url);
    hero = h("img", { class: "piece-final", src: url, alt: `Final image: ${rec.prompt}`, on: { click: () => showLightbox(finalBlob, "Final image") } });
  } else {
    hero = h("div", { class: "piece-final placeholder-thumb" }, "No final image");
  }

  const u = rec.usage;
  const tokens = u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  const st = rec.settings;
  const verdict = rec.verdict
    ? h("p", { class: "finished-verdict" }, h("span", { class: "stars" }, "★".repeat(rec.verdict.rating) + "☆".repeat(5 - rec.verdict.rating)), ` ${rec.verdict.reason}`)
    : h("p", { class: "finished-verdict" }, rec.endedBy === "user_stop" ? "Stopped by you" : rec.endedBy === "error" ? "Interrupted" : `Ended early: ${rec.endedBy}`);

  const btn = (label: string, fn: () => void, cls = "btn") => h("button", { type: "button", class: cls, on: { click: fn } }, label);
  const actions = h(
    "div",
    { class: "overlay-actions" },
    btn("Export PNG", () => {
      void s.exportPiece(rec.id, st.exportSize).then(({ blob, filename }) => triggerDownload(blob, filename), (e: unknown) => showError(`Export failed: ${e instanceof Error ? e.message : String(e)}`));
    }, "btn primary"),
    btn("Rerun", () => go({ name: "studio", rerun: rec.id })),
    btn("Delete", () => {
      if (!window.confirm("Delete this piece? This can't be undone.")) return;
      void s.pieces.delete(rec.id).then(() => go({ name: "gallery" }), (e: unknown) => showError(`Delete failed: ${e instanceof Error ? e.message : String(e)}`));
    }, "btn danger"),
  );

  clear(root);
  root.append(
    h("p", {}, h("a", { href: "#/gallery" }, "← Gallery")),
    h("h1", { class: "view-title" }, "Piece"),
    notice,
    h(
      "div",
      { class: "piece-layout" },
      h("div", { class: "piece-main" }, hero, actions),
      h(
        "div",
        { class: "piece-info" },
        h("p", { class: "piece-prompt" }, rec.prompt),
        verdict,
        h("p", { class: "muted" }, `Seed ${st.seed} · ${st.canvasSize}px canvas · export ${st.exportSize}px · ${st.model} · ${st.effort} effort`),
        h("p", { class: "muted" }, `${new Date(rec.createdAt).toLocaleString()} · ${fmtTime(rec.durationMs)} · ${rec.rounds} rounds · ${fmtTokens(tokens)} tokens`),
        rec.isRerunOf ? h("p", { class: "muted" }, "A rerun of ", h("a", { href: `#/piece/${encodeURIComponent(rec.isRerunOf)}` }, "an earlier piece")) : null,
      ),
    ),
    h("h2", {}, "Snapshots"),
    h("div", { class: "filmstrip" }, film.el),
    h("h2", {}, "Journal"),
    h("div", { class: "journal piece-journal" }, journal.el),
  );
}
