// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";

const draw = vi.fn();
vi.mock("../../src/ui/canvasView", () => ({
  createCanvasView: (c: HTMLElement) => { const element = document.createElement("canvas"); c.append(element); return { element, draw }; },
}));

import type { AppServices } from "../../src/app/services";
import type { DirectorEvent } from "../../src/director/director";
import { clearActiveRun, getActiveRun, installPageHideStop } from "../../src/ui/studio/activeRun";
import { mountStudio } from "../../src/ui/studio/studioView";
import { FIXTURE_SETTINGS } from "./fixtures/directorEvents";

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const okHealth = async () => ({ ok: true, loggedIn: true, authMode: "x", models: ["claude-sonnet-5-5"] });

function fake(health: () => Promise<unknown> = okHealth) {
  const stop = vi.fn();
  const events = new EventTarget();
  const start = vi.fn(() => ({ events, stop, retry() {}, end() {}, done: new Promise(() => {}) }));
  const services = {
    newDirector: vi.fn(() => ({ start })),
    backend: { health },
    settings: { load: async () => FIXTURE_SETTINGS, save: async () => {} },
    rerunSettings: async () => ({ prompt: "p", settings: FIXTURE_SETTINGS, rerunOf: "r1" }),
  } as unknown as AppServices;
  const emit = (ev: DirectorEvent) => events.dispatchEvent(new CustomEvent(ev.type, { detail: ev }));
  return { services, stop, start, emit };
}

async function paint(root: HTMLElement) {
  const ta = root.querySelector("textarea")!;
  ta.value = "a fox";
  ta.dispatchEvent(new Event("input"));
  root.querySelector<HTMLButtonElement>(".prompt-form button.primary")!.click();
}

const thought = (round: number, text: string): DirectorEvent => ({ type: "journal", entry: { t: 1, round, kind: "thought", stage: "compose", text } });

afterEach(() => { clearActiveRun(); history.replaceState(null, "", "#/studio"); draw.mockClear(); });

describe("studio keeps a running piece across navigation", () => {
  it("unmount does not stop; remount reattaches and follows live", async () => {
    const f = fake();
    const root = document.createElement("div");
    const m = mountStudio(root, f.services);
    await flush();
    await paint(root);
    f.emit(thought(1, "first thought"));
    f.emit({ type: "progress", stage: "compose", round: 1, elapsedMs: 5000, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, weightedUsage: 0, usagePct: 10, budgets: FIXTURE_SETTINGS });
    m.dispose();
    expect(f.stop).not.toHaveBeenCalled();
    f.emit(thought(2, "while away"));

    const root2 = document.createElement("div");
    const m2 = mountStudio(root2, f.services);
    expect(f.start).toHaveBeenCalledTimes(1);
    expect(root2.textContent).toContain("first thought");
    expect(root2.textContent).toContain("while away");
    expect(root2.textContent).toContain("round 1/");
    expect(root2.querySelector<HTMLButtonElement>("button.stop")!.hidden).toBe(false);
    await flush();
    expect(root2.querySelector<HTMLButtonElement>("button.primary")!.disabled).toBe(true);
    f.emit(thought(3, "live now"));
    await vi.waitFor(() => expect(root2.textContent).toContain("live now"), { timeout: 3000 });
    root2.querySelector<HTMLButtonElement>("button.stop")!.click();
    expect(f.stop).toHaveBeenCalledTimes(1);
    m2.dispose();
  });

  it("pagehide stops the active run", async () => {
    installPageHideStop();
    const f = fake();
    const root = document.createElement("div");
    mountStudio(root, f.services);
    await flush();
    await paint(root);
    expect(getActiveRun()).not.toBeNull();
    window.dispatchEvent(new Event("pagehide"));
    expect(f.stop).toHaveBeenCalledTimes(1);
  });
});

describe("finished piece", () => {
  it("is shown on remount and a new piece can start after it", async () => {
    const f = fake();
    const root = document.createElement("div");
    const m = mountStudio(root, f.services);
    await flush();
    await paint(root);
    f.emit({ type: "ended", record: { id: "p1", endedBy: "model_done", settings: FIXTURE_SETTINGS, verdict: { rating: 4, reason: "nice" }, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, durationMs: 1000 } as never });
    m.dispose();
    const root2 = document.createElement("div");
    mountStudio(root2, f.services);
    await flush();
    expect(root2.querySelector(".finished")).not.toBeNull();
    await paint(root2);
    expect(f.start).toHaveBeenCalledTimes(2);
  });
});

describe("rerun query", () => {
  it("is removed from the URL once consumed", async () => {
    history.replaceState(null, "", "#/studio?rerun=r1");
    const f = fake();
    mountStudio(document.createElement("div"), f.services, { rerun: "r1" });
    await flush();
    expect(f.start).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe("#/studio");
  });
});

describe("helper fix-it text", () => {
  it("tells the user to start the helper", async () => {
    const root = document.createElement("div");
    mountStudio(root, fake(async () => ({ ok: false, loggedIn: false, authMode: "unknown", models: [] })).services);
    await flush();
    expect(root.querySelector(".helper-fix")?.textContent).toContain("npm run studio");
  });
  it("tells the user to log in", async () => {
    const root = document.createElement("div");
    mountStudio(root, fake(async () => ({ ok: true, loggedIn: false, authMode: "unknown", models: [] })).services);
    await flush();
    const t = root.querySelector(".helper-fix")?.textContent ?? "";
    expect(t).toContain("claude");
    expect(t).toMatch(/log in/i);
  });
  it("shows nothing when ready", async () => {
    const root = document.createElement("div");
    mountStudio(root, fake().services);
    await flush();
    expect(root.querySelector(".helper-fix")?.textContent ?? "").toBe("");
  });
  it("updates when health changes", async () => {
    vi.useFakeTimers();
    let ok = false;
    const root = document.createElement("div");
    const m = mountStudio(root, fake(async () => ({ ok, loggedIn: ok, authMode: "x", models: [] })).services);
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector(".helper-fix")?.textContent).toContain("npm run studio");
    ok = true;
    await vi.advanceTimersByTimeAsync(15000);
    expect(root.querySelector(".helper-fix")?.textContent ?? "").toBe("");
    m.dispose();
    vi.useRealTimers();
  });
});

describe("minor cleanups", () => {
  it("closes an open lightbox when the studio unmounts", async () => {
    URL.createObjectURL = () => "blob:x";
    URL.revokeObjectURL = () => {};
    const { showLightbox } = await import("../../src/ui/studio/lightbox");
    const m = mountStudio(document.createElement("div"), fake().services);
    showLightbox(new Blob(["x"]), "snap");
    expect(document.querySelector(".lightbox")).not.toBeNull();
    m.dispose();
    expect(document.querySelector(".lightbox")).toBeNull();
  });
  it("settleLive removes the caret of a thought that never finished", async () => {
    const { createJournalView } = await import("../../src/ui/studio/journalView");
    const j = createJournalView();
    j.thoughtDelta(1, "hmm");
    j.flush();
    expect(j.el.querySelector(".caret")).not.toBeNull();
    j.settleLive();
    expect(j.el.querySelector(".caret")).toBeNull();
  });
  it("ignores frames and filmstrip adds after dispose", async () => {
    const { createFilmstrip } = await import("../../src/ui/studio/filmstrip");
    URL.createObjectURL = vi.fn(() => "blob:y");
    const f = createFilmstrip(() => {});
    f.dispose();
    f.add("f1", new Blob(["x"]), 1, "periodic" as never);
    expect(f.el.children.length).toBe(0);
  });
});
