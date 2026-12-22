// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import "./setup";
import { createFilmstrip } from "../../src/ui/studio/filmstrip";
import { showLightbox } from "../../src/ui/studio/lightbox";

describe("filmstrip", () => {
  it("adds thumbnails in order and opens with a label", () => {
    const onOpen = vi.fn();
    const f = createFilmstrip(onOpen);
    const blobs = [new Blob(["a"]), new Blob(["b"]), new Blob(["c"])];
    f.add("f1", blobs[0]!, 5, "interval");
    f.add("f2", blobs[1]!, 7, "stage_change");
    f.add("f3", blobs[2]!, 10, "interval");
    const thumbs = f.el.querySelectorAll("button");
    expect(thumbs).toHaveLength(3);
    thumbs[2]!.click();
    expect(onOpen).toHaveBeenCalledWith(blobs[2], "round 10 · interval");
    thumbs[1]!.click();
    expect(onOpen).toHaveBeenLastCalledWith(blobs[1], "round 7 · stage change");
  });
  it("revokes object URLs on dispose", () => {
    const f = createFilmstrip(() => {});
    f.add("f1", new Blob(["a"]), 1, "interval");
    f.add("f2", new Blob(["b"]), 2, "interval");
    vi.mocked(URL.revokeObjectURL).mockClear();
    f.dispose();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
});

describe("lightbox", () => {
  it("opens, closes on Escape and revokes", () => {
    vi.mocked(URL.revokeObjectURL).mockClear();
    showLightbox(new Blob(["x"]), "round 1 · interval");
    expect(document.querySelector(".lightbox")?.textContent).toContain("round 1 · interval");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector(".lightbox")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});
