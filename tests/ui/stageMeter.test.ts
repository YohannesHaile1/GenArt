// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { createStageMeter } from "../../src/ui/studio/stageMeter";

const seg = (el: HTMLElement, stage: string) => el.querySelector<HTMLElement>(`[data-stage="${stage}"]`)!;

describe("stage meter", () => {
  it("marks earlier stages done and the active one current", () => {
    const m = createStageMeter();
    m.set("interpret");
    m.set("compose");
    expect(seg(m.el, "interpret").classList.contains("done")).toBe(true);
    expect(seg(m.el, "compose").classList.contains("current")).toBe(true);
    expect(seg(m.el, "experiment").classList.contains("done")).toBe(false);
    expect(m.el.classList.contains("back")).toBe(false);
  });
  it("flags backward moves", () => {
    const m = createStageMeter();
    m.set("experiment");
    m.set("compose");
    expect(m.el.classList.contains("back")).toBe(true);
    expect(m.el.textContent).toContain("↩ back to compose");
  });
  it("finish marks all done and shows the reason", () => {
    const m = createStageMeter();
    m.set("compose");
    m.finish("The piece reads clearly");
    for (const s of ["interpret", "compose", "experiment", "evolve", "refine"]) expect(seg(m.el, s).classList.contains("done")).toBe(true);
    expect(m.el.textContent).toContain("The piece reads clearly");
  });
  it("keeps the back label through same-stage updates until 3 s", () => {
    vi.useFakeTimers();
    try {
      const m = createStageMeter();
      m.set("experiment");
      m.set("compose");
      for (let i = 0; i < 8; i++) { vi.advanceTimersByTime(300); m.set("compose"); }
      expect(m.el.classList.contains("back")).toBe(true);
      expect(m.el.textContent).toContain("↩ back to compose");
      vi.advanceTimersByTime(700);
      expect(m.el.classList.contains("back")).toBe(false);
      expect(m.el.textContent).not.toContain("back to");
    } finally { vi.useRealTimers(); }
  });
});
