import { STAGES, type JournalEntry } from "../../shared/types";
import { h } from "../dom";
import { describeRegion } from "../format";

const FOLLOW_SLACK_PX = 40;

export interface JournalView {
  el: HTMLElement;
  add(e: JournalEntry): void;
  thoughtDelta(round: number, text: string): void;
  /** Provide the thumbnail for a `frame` entry (may arrive before or after the entry). */
  frameBlob(frameId: string, blob: Blob): void;
  /** Apply queued DOM updates now (normally done once per animation frame). */
  flush(): void;
  /** While true, thoughts appear at once instead of typing out (used when replaying history). */
  setInstant(on: boolean): void;
  /** Turn any still-streaming thought lines into plain lines (no caret); call when the piece ends. */
  settleLive(): void;
  dispose(): void;
}

const stars = (n: number): string => "★".repeat(n) + "☆".repeat(5 - n);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function createJournalView(o: { typewriterCps?: number; readOnly?: boolean } = {}): JournalView {
  const cps = o.typewriterCps ?? 40;
  let instant = false;
  const list = h("div", { class: "journal-list", role: "log", "aria-live": "polite" });
  const pill = h("button", { type: "button", class: "jump-latest", hidden: true, on: { click: () => { follow = true; toBottom(); pill.hidden = true; } } }, "↓ jump to latest");
  const el = h("div", { class: "journal-view" }, list, pill);

  let follow = true;
  let disposed = false;
  let queue: Node[] = [];
  let scheduled: number | ReturnType<typeof setTimeout> | null = null;
  let paletteCount = 0;
  let frameCount = 0;
  const live = new Map<number, { node: HTMLElement; text: HTMLElement; buf: string }>();
  const frameSlots = new Map<string, HTMLElement>();
  const frameBlobs = new Map<string, Blob>();
  const urls: string[] = [];
  const timers = new Set<ReturnType<typeof setInterval>>();

  const toBottom = (): void => { list.scrollTop = list.scrollHeight; };
  list.addEventListener("scroll", () => {
    follow = list.scrollHeight - list.scrollTop - list.clientHeight <= FOLLOW_SLACK_PX;
    pill.hidden = follow;
  });

  const flush = (): void => {
    scheduled = null;
    if (disposed) return;
    if (queue.length) {
      const frag = document.createDocumentFragment();
      for (const n of queue) frag.append(n);
      queue = [];
      list.append(frag);
    }
    // live-line text updates are written straight into the DOM on flush
    for (const l of live.values()) l.text.textContent = l.buf;
    if (follow) toBottom();
  };
  const schedule = (): void => {
    if (scheduled !== null || disposed) return;
    scheduled = typeof requestAnimationFrame === "function" ? requestAnimationFrame(flush) : setTimeout(flush, 16);
  };
  const push = (n: Node): void => { queue.push(n); schedule(); };

  const line = (kind: string, ...kids: (Node | string)[]): HTMLElement => h("div", { class: `j-entry j-${kind}` }, ...kids);

  const typeOut = (target: HTMLElement, text: string): void => {
    if (o.readOnly || instant || cps <= 0) { target.textContent = text; return; }
    let i = 0;
    const step = Math.max(1, Math.round(cps / 20));
    const timer = setInterval(() => {
      i = Math.min(text.length, i + step);
      target.textContent = text.slice(0, i);
      if (i >= text.length) { clearInterval(timer); timers.delete(timer); }
      if (follow) toBottom();
    }, 1000 / 20);
    timers.add(timer);
  };

  const attachThumb = (slot: HTMLElement, blob: Blob): void => {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    slot.replaceChildren(h("img", { class: "j-thumb", src: url, alt: "snapshot" }));
  };

  function render(e: JournalEntry): Node {
    switch (e.kind) {
      case "thought": {
        const node = line("thought");
        typeOut(node, e.text);
        return node;
      }
      case "palette": {
        const first = ++paletteCount === 1;
        return line("palette", h("span", { class: "swatches" }, ...e.colors.map((c) => h("span", { class: "swatch", style: `background:${c}`, title: c }))), ` ${first ? "palette chosen" : "palette changed"}`);
      }
      case "op": {
        const tech = e.call.op.startsWith("technique:") ? e.call.op.slice("technique:".length) : null;
        const name = tech !== null ? `✦ ${tech}` : `┃ ${e.call.op}`;
        const node = line("op", `${name} · ${describeRegion(e.call.region)} · ${e.call.opacity ?? 1} · ${e.result.ms}ms`);
        if (!e.result.ok) {
          node.classList.add("failed");
          node.append(h("span", { class: "j-error" }, ` — ${e.result.error ?? "failed"}`));
        }
        return node;
      }
      case "stage": {
        const back = e.from !== null && STAGES.indexOf(e.to) < STAGES.indexOf(e.from);
        return line("stage", `${back ? "↩" : "→"} ${cap(e.to)}`);
      }
      case "direction_change": return line("direction_change", `⟲ changing direction — ${e.reason}`);
      case "fresh_start": return line("fresh_start", `✕ starting over — ${e.reason}`);
      case "frame": {
        const slot = h("span", { class: "j-thumb-slot" });
        frameSlots.set(e.frameId, slot);
        const blob = frameBlobs.get(e.frameId);
        if (blob) attachThumb(slot, blob);
        return line("frame", `▣ snapshot ${++frameCount} `, slot);
      }
      case "technique": return line("technique", `✦ technique ${e.action} — ${e.name}`);
      case "skipped": return line("skipped", `skipped — ${e.reason}`);
      case "notice": {
        const node = line("notice", e.text);
        node.classList.add(`level-${e.level}`);
        return node;
      }
      case "look": return line("look", "👁 looked at the canvas");
      case "finish": {
        if (e.verdict) return line("finish", `${stars(e.verdict.rating)} ${e.verdict.reason}`);
        return line("finish", e.endedBy === "user_stop" ? "stopped" : `ended: ${e.endedBy}`);
      }
    }
  }

  return {
    el,
    add(e) {
      if (disposed) return;
      if (e.kind === "thought") {
        const l = live.get(e.round);
        if (l) {
          live.delete(e.round);
          const node = line("thought");
          node.textContent = e.text;
          if (l.node.parentNode) l.node.replaceWith(node);
          else queue = queue.map((q) => (q === l.node ? node : q));
          schedule();
          return;
        }
      }
      push(render(e));
    },
    thoughtDelta(round, text) {
      if (disposed) return;
      let l = live.get(round);
      if (!l) {
        const t = h("span", { class: "j-live-text" });
        const node = h("div", { class: "j-entry j-live" }, t, h("span", { class: "caret" }, "▍"));
        l = { node, text: t, buf: "" };
        live.set(round, l);
        queue.push(node);
      }
      l.buf += text;
      schedule();
    },
    frameBlob(frameId, blob) {
      if (disposed) return;
      frameBlobs.set(frameId, blob);
      const slot = frameSlots.get(frameId);
      if (slot) attachThumb(slot, blob);
    },
    flush,
    setInstant(on) { instant = on; },
    settleLive() {
      for (const l of live.values()) l.node.querySelector(".caret")?.remove();
      live.clear();
    },
    dispose() {
      disposed = true;
      if (scheduled !== null) {
        if (typeof scheduled === "number" && typeof cancelAnimationFrame === "function") cancelAnimationFrame(scheduled);
        else clearTimeout(scheduled as ReturnType<typeof setTimeout>);
      }
      timers.forEach((t) => clearInterval(t));
      timers.clear();
      urls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
}
