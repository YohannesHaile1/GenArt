// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/ui/canvasView", () => ({
  createCanvasView: (c: HTMLElement) => { const element = document.createElement("canvas"); c.append(element); return { element, draw: () => {} }; },
}));

import type { AppServices } from "../../src/app/services";
import { mountStudio } from "../../src/ui/studio/studioView";
import { FIXTURE_SETTINGS } from "./fixtures/directorEvents";

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function mount() {
  const services = {
    newDirector: () => ({ start: () => ({ events: new EventTarget(), stop() {}, retry() {}, end() {}, done: new Promise(() => {}) }) }),
    backend: { health: async () => ({ ok: true, loggedIn: true, authMode: "x", models: ["m"] }) },
    settings: { load: async () => FIXTURE_SETTINGS, save: async () => {} },
    rerunSettings: async () => ({ prompt: "p", settings: FIXTURE_SETTINGS, rerunOf: "r1" }),
  } as unknown as AppServices;
  const root = document.createElement("div");
  const m = mountStudio(root, services);
  return { root, m };
}

describe("studio debug panel mounting", () => {
  afterEach(() => { history.replaceState(null, "", "/"); });

  it("is present with ?debug in location.search", async () => {
    history.replaceState(null, "", "/?debug");
    const { root, m } = mount();
    await flush();
    expect(root.querySelector(".debug-panel")).not.toBeNull();
    m.dispose();
  });
  it("is present with ?debug in the hash query", async () => {
    history.replaceState(null, "", "/#/studio?debug");
    const { root, m } = mount();
    await flush();
    expect(root.querySelector(".debug-panel")).not.toBeNull();
    m.dispose();
  });
  it("is absent without it", async () => {
    history.replaceState(null, "", "/#/studio");
    const { root, m } = mount();
    await flush();
    expect(root.querySelector(".debug-panel")).toBeNull();
    m.dispose();
  });
});
