// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, it, expect, vi, afterEach } from "vitest";
import "./setup";
import { disposeMemory, renderMemory } from "../../src/ui/memoryView";
import { makeServices } from "./viewFixtures";

afterEach(() => vi.unstubAllGlobals());

describe("memory view", () => {
  it("renders notes and technique cards, read-only, and resets", async () => {
    const s = await makeServices();
    await s.memory.commit({
      version: 3,
      notes: "Prefer <i>warm</i> palettes.\nKeep edges soft.",
      pieceCount: 7,
      techniques: [{ name: "soft-glow", description: "glow around lights", params: ["color"], steps: [{ op: "blur", params: {} }, { op: "color_shift", params: {} }] }],
    });
    const root = document.createElement("div");
    await renderMemory(root, s);
    expect(root.textContent).toContain("7");
    expect(root.textContent).toContain("Prefer <i>warm</i> palettes.");
    expect(root.querySelector("i")).toBeNull();
    expect(root.textContent).toContain("soft-glow");
    expect(root.textContent).toContain("glow around lights");
    expect(root.textContent).toContain("color");
    expect(root.textContent).toContain("blur → color_shift");
    expect(root.querySelector("textarea,[contenteditable]")).toBeNull();

    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Reset memory")!.click();
    await vi.waitFor(() => expect(root.textContent).toContain("The artist hasn't written any notes yet."));
    expect(confirm).toHaveBeenCalledWith("The artist will forget everything it has learned. Continue?");
    expect((await s.memory.read()).version).toBe(4);
    expect(root.querySelector("textarea,[contenteditable]")).toBeNull();
  });

  it("does not reset when declined", async () => {
    const s = await makeServices();
    await s.memory.commit({ version: 1, notes: "keep me", pieceCount: 1, techniques: [] });
    const root = document.createElement("div");
    await renderMemory(root, s);
    vi.stubGlobal("confirm", vi.fn(() => false));
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Reset memory")!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect((await s.memory.read()).notes).toBe("keep me");
  });

  it("does not touch the root after dispose (late read)", async () => {
    const s = await makeServices();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const real = s.memory.read.bind(s.memory);
    vi.spyOn(s.memory, "read").mockImplementation(async () => { await gate; return real(); });
    const root = document.createElement("div");
    const p = renderMemory(root, s);
    disposeMemory(root);
    root.replaceChildren(document.createTextNode("other view"));
    release();
    await p;
    expect(root.textContent).toBe("other view");
  });

  it("does not re-render after reset if disposed meanwhile", async () => {
    const s = await makeServices();
    await s.memory.commit({ version: 1, notes: "n", pieceCount: 1, techniques: [] });
    const root = document.createElement("div");
    await renderMemory(root, s);
    vi.stubGlobal("confirm", vi.fn(() => true));
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const realReset = s.memory.reset.bind(s.memory);
    vi.spyOn(s.memory, "reset").mockImplementation(async () => { await gate; return realReset(); });
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Reset memory")!.click();
    disposeMemory(root);
    root.replaceChildren(document.createTextNode("other view"));
    release();
    await new Promise((r) => setTimeout(r, 30));
    expect(root.textContent).toBe("other view");
  });
});
