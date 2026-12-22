import { triggerDownload, type AppServices } from "../../app/services";
import type { DirectorEvent, PieceHandle } from "../../director/director";
import { DEFAULT_SETTINGS, type GenerationSettings } from "../../shared/types";
import { createCanvasView } from "../canvasView";
import { h } from "../dom";
import { go } from "../router";
import { createDebugPanel } from "../debugPanel";
import { clearActiveRun, getActiveRun, registerRun, subscribeRun } from "./activeRun";
import { createFilmstrip } from "./filmstrip";
import { showFinished } from "./finishedPanel";
import { createHeader } from "./header";
import { createJournalView } from "./journalView";
import { helperFixText } from "./helperNotice";
import { closeLightbox, showLightbox } from "./lightbox";
import { showPaused } from "./pausedOverlay";
import { createPromptForm } from "./promptForm";
import { createStageMeter } from "./stageMeter";

const HEALTH_POLL_MS = 15000;
const HEALTH_TIMEOUT_MS = 4000;
const NO_HEALTH = { ok: false, loggedIn: false, models: [] as string[] };

async function healthWithTimeout(services: AppServices): Promise<{ ok: boolean; loggedIn: boolean; models: string[] }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof NO_HEALTH>((r) => { timer = setTimeout(() => r(NO_HEALTH), HEALTH_TIMEOUT_MS); });
  try { return await Promise.race([services.backend.health(), timeout]); } catch { return NO_HEALTH; } finally { clearTimeout(timer); }
}

/** `?debug` in the query string or in the hash's query part turns the debug panel on. */
function debugEnabled(): boolean {
  const q = (s: string): boolean => new URLSearchParams(s.startsWith("?") ? s : `?${s}`).has("debug");
  const hash = location.hash.includes("?") ? location.hash.slice(location.hash.indexOf("?")) : "";
  return q(location.search) || q(hash);
}

export function mountStudio(root: HTMLElement, services: AppServices, opts: { rerun?: string } = {}): { dispose(): void } {
  let disposed = false;
  let handle: PieceHandle | null = null;
  let form: ReturnType<typeof createPromptForm> | null = null;
  let helperReady = false;
  let removePaused: (() => void) | null = null;
  let removeFinished: (() => void) | null = null;
  let journal = createJournalView();
  let filmstrip = createFilmstrip((blob, label) => showLightbox(blob, label));

  const header = createHeader(() => handle?.stop());
  const meter = createStageMeter();
  const notice = h("p", { class: "studio-notice muted", role: "status" });
  const helperFix = h("p", { class: "helper-fix studio-notice", role: "status" });
  const canvasHost = h("div", { class: "canvas-wrap" });
  const formHost = h("div", { class: "form-host" }, h("p", { class: "muted" }, "Loading…"));
  const journalHost = h("div", { class: "journal" }, journal.el);
  const filmHost = h("div", { class: "filmstrip" }, filmstrip.el);
  const overlayHost = h("div", { class: "overlay-host" });
  const canvas = createCanvasView(canvasHost, 512);
  const debug = debugEnabled() ? createDebugPanel() : null;
  const layout = h(
    "div",
    { class: "studio" },
    h("div", { class: "studio-top" }, meter.el, header.el),
    h("div", { class: "studio-canvas" }, canvasHost, overlayHost, notice),
    h("div", { class: "studio-side" }, helperFix, formHost, journalHost),
    filmHost,
    debug?.el,
  );
  root.replaceChildren(layout);

  const clearOverlays = (): void => {
    removePaused?.();
    removePaused = null;
    removeFinished?.();
    removeFinished = null;
  };

  const resetPanels = (): void => {
    clearOverlays();
    debug?.reset();
    journal.dispose();
    filmstrip.dispose();
    journal = createJournalView();
    filmstrip = createFilmstrip((blob, label) => showLightbox(blob, label));
    journalHost.replaceChildren(journal.el);
    filmHost.replaceChildren(filmstrip.el);
  };

  const onEvent = (ev: DirectorEvent): void => {
    if (disposed) return;
    debug?.onEvent(ev);
    switch (ev.type) {
      case "canvas": canvas.draw(ev.bitmap); break;
      case "progress": header.update(ev); meter.set(ev.stage); break;
      case "journal":
        journal.add(ev.entry);
        if (ev.entry.kind === "stage") meter.set(ev.entry.to);
        break;
      case "thought_delta": journal.thoughtDelta(ev.round, ev.text); break;
      case "frame":
        filmstrip.add(ev.frameId, ev.blob, ev.round, ev.reason);
        journal.frameBlob(ev.frameId, ev.blob);
        break;
      case "paused": {
        removePaused?.();
        const current = handle;
        const dismiss = (): void => { removePaused?.(); removePaused = null; };
        removePaused = showPaused(overlayHost, ev, {
          retry: () => { dismiss(); current?.retry(); },
          end: () => { dismiss(); current?.end(); },
        });
        break;
      }
      case "ended": {
        removePaused?.();
        removePaused = null;
        journal.settleLive();
        header.setRunning(false);
        meter.finish(ev.record.verdict?.reason ?? `Ended: ${ev.record.endedBy}`);
        const rec = ev.record;
        removeFinished = showFinished(overlayHost, rec, {
          exportPng: () => {
            services.exportPiece(rec.id, rec.settings.exportSize)
              .then(({ blob, filename }) => triggerDownload(blob, filename))
              .catch((e: unknown) => { notice.textContent = `Could not export: ${e instanceof Error ? e.message : String(e)}`; });
          },
          rerun: () => {
            services.rerunSettings(rec.id)
              .then((r) => { if (!disposed) begin(r.prompt, r.settings, r.rerunOf); })
              .catch((e: unknown) => { notice.textContent = `Could not rerun: ${e instanceof Error ? e.message : String(e)}`; });
          },
          newPiece: () => { clearActiveRun(); clearOverlays(); meter.set(null); },
          openInGallery: () => go({ name: "piece", id: rec.id }),
        });
        form?.setEnabled(true);
        handle = null;
        break;
      }
      default: break;
    }
  };

  const begin = (prompt: string, settings: GenerationSettings, rerunOf?: string): void => {
    notice.textContent = "";
    resetPanels();
    form?.setEnabled(false);
    meter.set(null);
    let h2: PieceHandle;
    try {
      h2 = services.newDirector().start({ prompt, settings, ...(rerunOf ? { rerunOf } : {}) });
    } catch (e) {
      notice.textContent = `Could not start: ${e instanceof Error ? e.message : String(e)}`;
      form?.setEnabled(true);
      return;
    }
    handle = h2;
    registerRun(h2);
    header.setRunning(true);
  };

  const checkHelper = async (): Promise<void> => {
    const s = await healthWithTimeout(services);
    if (disposed) return;
    helperReady = s.ok && s.loggedIn;
    helperFix.textContent = helperFixText(s);
    form?.setHelperReady(helperReady);
  };

  // The rerun request is one-shot: drop it from the URL so reload/Back can't start another.
  const rerunId = opts.rerun;
  if (rerunId) history.replaceState(null, "", "#/studio");

  const unsubscribe = subscribeRun({
    event: onEvent,
    fail: (message) => {
      if (disposed) return;
      notice.textContent = `The piece failed: ${message}`;
      header.setRunning(false);
      handle = null;
      form?.setEnabled(true);
    },
  });

  // Reattach to a piece that kept running (or just ended) while another page was open.
  const existing = getActiveRun();
  if (existing) {
    if (existing.running) { handle = existing.handle; header.setRunning(true); }
    journal.setInstant(true);
    for (const ev of [...existing.history]) onEvent(ev);
    journal.flush();
    journal.setInstant(false);
    if (existing.bitmap) {
      const bmp = existing.bitmap;
      if (typeof createImageBitmap === "function") void createImageBitmap(bmp).then((c) => { if (disposed) c.close(); else canvas.draw(c); }).catch(() => {});
      else canvas.draw(bmp);
    }
    if (existing.failure) {
      notice.textContent = `The piece failed: ${existing.failure}`;
      header.setRunning(false);
    }
  }

  void (async () => {
    let loadError = "";
    const defaults = await services.settings.load().catch((e: unknown): GenerationSettings => {
      loadError = `Could not load settings (${e instanceof Error ? e.message : String(e)}); using defaults.`;
      return { ...DEFAULT_SETTINGS, seed: 0 };
    });
    const health = await healthWithTimeout(services);
    if (disposed) return;
    helperReady = health.ok && health.loggedIn;
    helperFix.textContent = helperFixText(health);
    form = createPromptForm({ defaults, models: health.models, onSubmit: (p, s) => begin(p, s) });
    form.setHelperReady(helperReady);
    if (handle) form.setEnabled(false);
    formHost.replaceChildren(form.el);
    if (loadError) notice.textContent = loadError;
    if (rerunId) {
      if (handle) { notice.textContent = "A piece is already running; stop it before starting a rerun."; return; }
      try {
        const r = await services.rerunSettings(rerunId);
        if (!disposed) begin(r.prompt, r.settings, r.rerunOf);
      } catch (e) {
        notice.textContent = `Could not rerun: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
  })().catch((e: unknown) => {
    if (!disposed) formHost.replaceChildren(h("p", { class: "studio-notice", role: "alert" }, `Could not start the studio: ${e instanceof Error ? e.message : String(e)}`));
  });
  const poll = setInterval(() => { void checkHelper(); }, HEALTH_POLL_MS);

  return {
    dispose() {
      disposed = true;
      clearInterval(poll);
      unsubscribe();
      handle = null;
      closeLightbox();
      clearOverlays();
      journal.dispose();
      filmstrip.dispose();
    },
  };
}
