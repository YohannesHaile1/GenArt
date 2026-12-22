// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../../src/ui/canvasView", () => ({
  createCanvasView: (c: HTMLElement) => { const element = document.createElement("canvas"); c.append(element); return { element, draw: () => {} }; },
}));

import type { AppServices } from "../../src/app/services";
import { mountStudio } from "../../src/ui/studio/studioView";
import { clearActiveRun } from "../../src/ui/studio/activeRun";
import { FIXTURE_SETTINGS } from "./fixtures/directorEvents";

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function fake(over: { load?: () => Promise<unknown>; health?: () => Promise<unknown> } = {}) {
  const stop = vi.fn();
  const start = vi.fn(() => ({ events: new EventTarget(), stop, retry() {}, end() {}, done: new Promise(() => {}) }));
  const newDirector = vi.fn(() => ({ start }));
  const services = {
    newDirector,
    backend: { health: over.health ?? (async () => ({ ok: true, loggedIn: true, authMode: "x", models: ["claude-sonnet-5-5"] })) },
    settings: { load: over.load ?? (async () => FIXTURE_SETTINGS), save: async () => {} },
    rerunSettings: async () => ({ prompt: "p", settings: FIXTURE_SETTINGS, rerunOf: "r1" }),
  } as unknown as AppServices;
  return { services, stop, start, newDirector };
}

describe("mountStudio", () => {
  afterEach(() => clearActiveRun());
  it("dispose leaves the running piece running (covered further in studioPersist)", async () => {
    const f = fake();
    const root = document.createElement("div");
    const m = mountStudio(root, f.services);
    await flush();
    const ta = root.querySelector("textarea")!;
    ta.value = "a fox";
    ta.dispatchEvent(new Event("input"));
    root.querySelector<HTMLButtonElement>("button.primary")!.click();
    expect(f.start).toHaveBeenCalledTimes(1);
    m.dispose();
    expect(f.stop).not.toHaveBeenCalled();
  });
  it("falls back to defaults and shows an error when settings fail to load", async () => {
    const f = fake({ load: () => Promise.reject(new Error("idb broke")), health: () => Promise.reject(new Error("down")) });
    const root = document.createElement("div");
    mountStudio(root, f.services);
    await flush();
    expect(root.textContent).not.toContain("Loading…");
    expect(root.querySelector("textarea")).not.toBeNull();
    expect(root.querySelector(".studio-notice")?.textContent).toMatch(/settings/i);
    expect(root.querySelector<HTMLButtonElement>("button.primary")!.disabled).toBe(true);
  });
});
