import type { AppServices } from "../../app/services";
import type { DirectorEvent, PieceHandle } from "../../director/director";
import { DEFAULT_SETTINGS, type GenerationSettings } from "../../shared/types";
import { createCanvasView } from "../canvasView";
import { h } from "../dom";
import { createHeader } from "./header";
import { createPromptForm } from "./promptForm";
import { createStageMeter } from "./stageMeter";

const HEALTH_POLL_MS = 15000;
const EVENT_TYPES = ["journal", "progress", "canvas", "ended"] as const;

export function mountStudio(root: HTMLElement, services: AppServices, opts: { rerun?: string } = {}): { dispose(): void } {
  let disposed = false;
  let handle: PieceHandle | null = null;
  let detach: (() => void) | null = null;
  let form: ReturnType<typeof createPromptForm> | null = null;
  let helperReady = false;

  const header = createHeader(() => handle?.stop());
  const meter = createStageMeter();
  const notice = h("p", { class: "studio-notice muted", role: "status" });
  const canvasHost = h("div", { class: "canvas-wrap" });
  const formHost = h("div", { class: "form-host" }, h("p", { class: "muted" }, "Loading…"));
  const canvas = createCanvasView(canvasHost, 512);
  const layout = h(
    "div",
    { class: "studio" },
    h("div", { class: "studio-top" }, meter.el, header.el),
    h("div", { class: "studio-canvas" }, canvasHost, notice),
    h("div", { class: "studio-side" }, formHost, h("div", { class: "journal" })),
    h("div", { class: "filmstrip" }),
  );
  root.replaceChildren(layout);

  const onEvent = (ev: DirectorEvent): void => {
    if (disposed) return;
    switch (ev.type) {
      case "canvas": canvas.draw(ev.bitmap); break;
      case "progress": header.update(ev); meter.set(ev.stage); break;
      case "journal": if (ev.entry.kind === "stage") meter.set(ev.entry.to); break;
      case "ended": {
        header.setRunning(false);
        meter.finish(ev.record.verdict?.reason ?? `Ended: ${ev.record.endedBy}`);
        form?.setEnabled(true);
        handle = null;
        break;
      }
      default: break;
    }
  };

  const begin = (prompt: string, settings: GenerationSettings, rerunOf?: string): void => {
    notice.textContent = "";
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
    header.setRunning(true);
    const listeners = EVENT_TYPES.map((t) => {
      const fn = (e: Event): void => onEvent((e as CustomEvent<DirectorEvent>).detail);
      h2.events.addEventListener(t, fn);
      return () => h2.events.removeEventListener(t, fn);
    });
    detach = () => { listeners.forEach((off) => off()); };
    h2.done.catch((e: unknown) => {
      if (disposed) return;
      notice.textContent = `The piece failed: ${e instanceof Error ? e.message : String(e)}`;
      header.setRunning(false);
      form?.setEnabled(true);
    });
  };

  const checkHelper = async (): Promise<void> => {
    try {
      const s = await services.backend.health();
      helperReady = s.ok && s.loggedIn;
    } catch {
      helperReady = false;
    }
    if (!disposed) form?.setHelperReady(helperReady);
  };

  void (async () => {
    let loadError = "";
    const defaults = await services.settings.load().catch((e: unknown): GenerationSettings => {
      loadError = `Could not load settings (${e instanceof Error ? e.message : String(e)}); using defaults.`;
      return { ...DEFAULT_SETTINGS, seed: 0 };
    });
    const health = await services.backend.health().catch(() => ({ ok: false, loggedIn: false, models: [] as string[] }));
    if (disposed) return;
    helperReady = health.ok && health.loggedIn;
    form = createPromptForm({ defaults, models: health.models, onSubmit: (p, s) => begin(p, s) });
    form.setHelperReady(helperReady);
    formHost.replaceChildren(form.el);
    if (loadError) notice.textContent = loadError;
    if (opts.rerun) {
      try {
        const r = await services.rerunSettings(opts.rerun);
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
      detach?.();
      detach = null;
      handle?.stop();
      handle = null;
    },
  };
}
