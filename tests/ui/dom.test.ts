// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { h, clear } from "../../src/ui/dom";

describe("h", () => {
  it("sets class, attributes and properties", () => {
    const el = h("div", { class: "a b", id: "x", "data-k": "v", title: false });
    expect(el.className).toBe("a b");
    expect(el.id).toBe("x");
    expect(el.getAttribute("data-k")).toBe("v");
    expect(el.hasAttribute("title")).toBe(false);
  });
  it("wires listeners", () => {
    const fn = vi.fn();
    const el = h("button", { on: { click: fn } }, "go");
    el.click();
    expect(fn).toHaveBeenCalledOnce();
  });
  it("appends children and skips falsy ones", () => {
    const el = h("p", {}, "a", null, undefined, false, h("b", {}, "c"), "d");
    expect(el.childNodes.length).toBe(3);
    expect(el.textContent).toBe("acd");
  });
  it("works without props", () => {
    expect(h("span").tagName).toBe("SPAN");
  });
  it("clear empties an element", () => {
    const el = h("div", {}, "a", h("i"));
    clear(el);
    expect(el.childNodes.length).toBe(0);
  });
});
