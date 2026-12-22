// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, it, expect, vi, afterEach } from "vitest";
import "./setup";

vi.mock("../../src/ui/canvasView", () => ({
  createCanvasView: (c: HTMLElement) => { const element = document.createElement("canvas"); c.append(element); return { element, draw: () => {} }; },
}));

import { createServices } from "../../src/app/services";
import { FakeBackend, type FakeStep } from "../../src/director/fakeBackend";
import { InProcessEngineClient } from "../../src/director/inProcessEngineClient";
import { openDb } from "../../src/storage/idb";
import { clearActiveRun } from "../../src/ui/studio/activeRun";
import { mountStudio } from "../../src/ui/studio/studioView";
import { happyTurns } from "../director/fixtures";

let n = 0;
async function until(cond: () => boolean, ms = 20000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function boot(script: FakeStep[]) {
  const db = await openDb(`flow-db-${++n}`);
  const services = await createServices({
    db,
    backend: new FakeBackend(script),
    engineFactory: () => new InProcessEngineClient(),
    upscale: async (b) => b,
  });
  const root = document.createElement("div");
  document.body.append(root);
  const studio = mountStudio(root, services);
  await until(() => root.querySelector("textarea") !== null);
  const ta = root.querySelector("textarea")!;
  ta.value = "a lighthouse at dusk";
  ta.dispatchEvent(new Event("input"));
  return { root, studio, submit: () => root.querySelector<HTMLButtonElement>("button.primary")!.click() };
}

describe("studio flow", () => {
  afterEach(() => clearActiveRun());
  it("runs a scripted piece to the finished panel", async () => {
    const turns = happyTurns().slice(0, 4);
    turns.push({ stage: "refine", thought: "done", ops: [], finish: { verdict: { rating: 4, reason: "reads clearly" } } });
    const { root, studio, submit } = await boot(turns.map((turn) => ({ turn, thoughtChunks: 2 })));
    submit();
    await until(() => root.querySelector(".finished") !== null);
    expect(root.querySelectorAll(".journal .j-thought").length).toBeGreaterThanOrEqual(4);
    expect(root.querySelectorAll(".j-op").length).toBeGreaterThan(0);
    expect(root.querySelectorAll(".filmstrip button").length).toBeGreaterThanOrEqual(1);
    expect(root.querySelector(".finished")?.textContent).toContain("reads clearly");
    studio.dispose();
  }, 30000);

  it("shows the paused overlay on usage_limit and Retry continues", async () => {
    const h6 = happyTurns();
    const script: FakeStep[] = [
      { turn: h6[0] }, { turn: h6[1] },
      { error: "usage_limit", message: "Your usage limit was reached.", resetsAt: Date.now() + 3_600_000 },
      ...h6.slice(2).map((turn) => ({ turn })),
    ];
    const { root, studio, submit } = await boot(script);
    submit();
    await until(() => root.querySelector(".overlay.paused") !== null);
    expect(root.querySelector(".overlay.paused")?.textContent).toContain("Your usage limit was reached.");
    Array.from(root.querySelectorAll<HTMLButtonElement>(".overlay.paused button")).find((b) => b.textContent === "Retry")!.click();
    expect(root.querySelector(".overlay.paused")).toBeNull();
    await until(() => root.querySelector(".finished") !== null);
    studio.dispose();
  }, 30000);
});
