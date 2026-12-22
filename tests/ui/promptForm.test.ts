// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { createPromptForm } from "../../src/ui/studio/promptForm";
import { FIXTURE_SETTINGS } from "./fixtures/directorEvents";

function make() {
  const onSubmit = vi.fn();
  const f = createPromptForm({ defaults: FIXTURE_SETTINGS, models: ["claude-sonnet-5-5", "claude-opus-5-5"], onSubmit });
  const ta = f.el.querySelector("textarea")!;
  const paint = f.el.querySelector<HTMLButtonElement>("button.primary")!;
  const type = (v: string) => { ta.value = v; ta.dispatchEvent(new Event("input")); };
  return { f, ta, paint, type, onSubmit };
}

describe("prompt form", () => {
  it("disables Paint for blank prompts", () => {
    const { paint, type } = make();
    expect(paint.disabled).toBe(true);
    type("   ");
    expect(paint.disabled).toBe(true);
    type("a lighthouse");
    expect(paint.disabled).toBe(false);
  });
  it("has the placeholder text", () => {
    expect(make().ta.placeholder).toBe("Describe what you'd like the artist to paint…");
  });
  it("submits trimmed prompt with the chosen seed", () => {
    const { paint, type, onSubmit, f } = make();
    type("  a red fox  ");
    const seed = f.el.querySelector<HTMLInputElement>("input.seed")!;
    seed.value = "123";
    seed.dispatchEvent(new Event("input"));
    paint.click();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [p, s] = onSubmit.mock.calls[0]!;
    expect(p).toBe("a red fox");
    expect(s.seed).toBe(123);
    expect(s.model).toBe("claude-sonnet-5-5");
  });
  it("dice button changes the seed", () => {
    const { f } = make();
    const seed = f.el.querySelector<HTMLInputElement>("input.seed")!;
    const before = seed.value;
    f.el.querySelector<HTMLButtonElement>("button.dice")!.click();
    expect(seed.value).not.toBe(before);
  });
  it("Ctrl+Enter submits; blocked when disabled or helper not ready", () => {
    const { f, ta, type, onSubmit } = make();
    type("x");
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    f.setHelperReady(false);
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }));
    f.setHelperReady(true);
    f.setEnabled(false);
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
