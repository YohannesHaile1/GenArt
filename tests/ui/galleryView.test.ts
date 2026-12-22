// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, it, expect, vi } from "vitest";
import "./setup";
import { renderGallery, disposeGallery } from "../../src/ui/galleryView";
import { makeServices, record, seed } from "./viewFixtures";

const png = () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });

describe("gallery", () => {
  it("shows empty state", async () => {
    const s = await makeServices();
    const root = document.createElement("div");
    await renderGallery(root, s);
    expect(root.textContent).toContain("No pieces yet — paint your first one.");
    expect(root.querySelector("a[href='#/studio']")).not.toBeNull();
  });

  it("lists pieces newest first with badges, never loading records", async () => {
    const s = await makeServices();
    await s.pieces.putBlob("piece/a/final", png());
    await seed(s, record("a", 1000, { prompt: "x".repeat(100), verdict: { rating: 4, reason: "ok" }, finalImageId: "piece/a/final" }));
    await seed(s, record("b", 2000, { endedBy: "user_stop" }));
    await seed(s, record("c", 3000, { endedBy: "error", journal: [{ t: 0, round: 1, kind: "notice", level: "warn", text: "interrupted" }] }));
    const get = vi.spyOn(s.pieces, "get");
    const root = document.createElement("div");
    await renderGallery(root, s);
    const cards = [...root.querySelectorAll<HTMLElement>(".gallery-card")];
    expect(cards).toHaveLength(3);
    expect(cards.map((c) => c.getAttribute("href"))).toEqual(["#/piece/c", "#/piece/b", "#/piece/a"]);
    expect(cards[0]!.textContent).toContain("interrupted");
    expect(cards[1]!.textContent).toContain("stopped");
    expect(cards[2]!.querySelector(".stars")!.textContent).toBe("★★★★☆");
    expect(cards[2]!.textContent).toContain("x".repeat(80) + "…");
    expect(cards[2]!.textContent).not.toContain("x".repeat(81));
    expect(cards[2]!.querySelector("img")).not.toBeNull();
    expect(cards[1]!.querySelector("img")).toBeNull();
    expect(get).not.toHaveBeenCalled();
    disposeGallery(root);
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
});
