// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, it, expect, vi, afterEach } from "vitest";
import "./setup";
import { disposePiece, renderPiece } from "../../src/ui/pieceView";
import { makeServices, record, seed } from "./viewFixtures";
import type { JournalEntry } from "../../src/shared/types";

const png = () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
const journal: JournalEntry[] = [
  { t: 1, round: 1, kind: "thought", stage: "interpret", text: "<b>hello</b>" },
  { t: 2, round: 1, kind: "frame", frameId: "piece/p1/f1", reason: "interval" },
  { t: 3, round: 2, kind: "thought", stage: "compose", text: "second" },
];

afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const s = await makeServices();
  await s.pieces.putBlob("piece/p1/final", png());
  await s.pieces.putBlob("piece/p1/f1", png());
  await seed(s, record("p1", 5000, { prompt: "a lighthouse", journal, frameIds: ["piece/p1/f1"], finalImageId: "piece/p1/final", verdict: { rating: 5, reason: "glows nicely" } }));
  const root = document.createElement("div");
  document.body.append(root);
  await renderPiece(root, s, "p1");
  return { s, root };
}

describe("piece detail", () => {
  it("renders prompt, seed, verdict and the whole journal as text", async () => {
    const { root } = await setup();
    expect(root.textContent).toContain("a lighthouse");
    expect(root.textContent).toContain("1234");
    expect(root.textContent).toContain("glows nicely");
    expect(root.textContent).toContain("second");
    expect(root.textContent).toContain("<b>hello</b>");
    expect(root.querySelector(".journal-list b")).toBeNull();
    expect(root.querySelectorAll(".film-thumb")).toHaveLength(1);
    expect(root.querySelector("img.piece-final")).not.toBeNull();
    disposePiece(root);
  });

  it("deletes after confirm and navigates to gallery", async () => {
    const { s, root } = await setup();
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Delete")!.click();
    await vi.waitFor(async () => expect(await s.pieces.get("p1")).toBeUndefined());
    expect(confirm).toHaveBeenCalledWith("Delete this piece? This can't be undone.");
    expect(window.location.hash).toBe("#/gallery");
  });

  it("keeps the piece when delete is declined", async () => {
    const { s, root } = await setup();
    vi.stubGlobal("confirm", vi.fn(() => false));
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Delete")!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(await s.pieces.get("p1")).toBeDefined();
  });

  it("rerun navigates to the studio with the id", async () => {
    const { root } = await setup();
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Rerun")!.click();
    expect(window.location.hash).toBe("#/studio?rerun=p1");
  });

  it("exports the final image", async () => {
    const { s, root } = await setup();
    const spy = vi.spyOn(s, "exportPiece");
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Export PNG")!.click();
    await vi.waitFor(() => expect(spy).toHaveBeenCalledWith("p1", 1024));
  });

  it("says Piece not found for unknown ids", async () => {
    const s = await makeServices();
    const root = document.createElement("div");
    await renderPiece(root, s, "nope");
    expect(root.textContent).toContain("Piece not found");
  });

  it("words the end state like the gallery badge", async () => {
    const s = await makeServices();
    await seed(s, record("q1", 1, { endedBy: "in_progress" }));
    await seed(s, record("q2", 2, { endedBy: "time" }));
    const a = document.createElement("div");
    await renderPiece(a, s, "q1");
    expect(a.querySelector(".finished-verdict")!.textContent).toBe("interrupted");
    const b = document.createElement("div");
    await renderPiece(b, s, "q2");
    expect(b.querySelector(".finished-verdict")!.textContent).toBe("ended early");
  });
});
