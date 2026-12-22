// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import "./setup";
import { createJournalView } from "../../src/ui/studio/journalView";
import { showPaused } from "../../src/ui/studio/pausedOverlay";
import { showFinished } from "../../src/ui/studio/finishedPanel";
import type { JournalEntry, PieceRecord } from "../../src/shared/types";
import { sixRoundEvents } from "./fixtures/directorEvents";

const base = { t: 1000, round: 2 };
const OP_OK = { index: 0, ok: true, ms: 12 };

const CASES: { name: string; entry: JournalEntry; cls: string; text: string[] }[] = [
  { name: "thought", entry: { ...base, kind: "thought", stage: "compose", text: "A calm sea." }, cls: "j-thought", text: ["A calm sea."] },
  { name: "first palette", entry: { ...base, kind: "palette", colors: ["#336699", "#b21f1f"] }, cls: "j-palette", text: ["palette chosen"] },
  { name: "op", entry: { ...base, kind: "op", call: { op: "sky_gradient", region: { kind: "rect", rect: { x: 0, y: 65, w: 100, h: 35 } }, params: {}, opacity: 0.5 }, result: OP_OK }, cls: "j-op", text: ["┃ sky_gradient · lower third · 0.5 · 12ms"] },
  { name: "op default opacity", entry: { ...base, kind: "op", call: { op: "blur", params: {} }, result: OP_OK }, cls: "j-op", text: ["┃ blur · whole canvas · 1 · 12ms"] },
  { name: "technique op", entry: { ...base, kind: "op", call: { op: "technique:soft-glow", params: {} }, result: OP_OK }, cls: "j-op", text: ["✦ soft-glow"] },
  { name: "failed op", entry: { ...base, kind: "op", call: { op: "blur", params: {} }, result: { index: 0, ok: false, ms: 1, error: "bad radius" } }, cls: "failed", text: ["bad radius"] },
  { name: "stage forward", entry: { ...base, kind: "stage", from: "interpret", to: "compose" }, cls: "j-stage", text: ["→ Compose"] },
  { name: "stage back", entry: { ...base, kind: "stage", from: "refine", to: "compose" }, cls: "j-stage", text: ["↩ Compose"] },
  { name: "direction", entry: { ...base, kind: "direction_change", reason: "too busy" }, cls: "j-direction_change", text: ["⟲ changing direction — too busy"] },
  { name: "fresh", entry: { ...base, kind: "fresh_start", reason: "muddy" }, cls: "j-fresh_start", text: ["✕ starting over — muddy"] },
  { name: "frame", entry: { ...base, kind: "frame", frameId: "f1", reason: "interval" }, cls: "j-frame", text: ["▣ snapshot 1"] },
  { name: "skipped", entry: { ...base, kind: "skipped", reason: "nothing to do" }, cls: "j-skipped", text: ["nothing to do"] },
  { name: "notice", entry: { ...base, kind: "notice", level: "warn", text: "slow reply" }, cls: "level-warn", text: ["slow reply"] },
  { name: "look", entry: { ...base, kind: "look" }, cls: "j-look", text: ["👁 looked at the canvas"] },
  { name: "finish stars", entry: { ...base, kind: "finish", verdict: { rating: 4, reason: "reads well" }, endedBy: "artist" }, cls: "j-finish", text: ["★★★★☆", "reads well"] },
  { name: "finish stopped", entry: { ...base, kind: "finish", verdict: null, endedBy: "user_stop" }, cls: "j-finish", text: ["stopped"] },
  { name: "finish time", entry: { ...base, kind: "finish", verdict: null, endedBy: "time" }, cls: "j-finish", text: ["ended: time"] },
];

describe("journalView entries", () => {
  it.each(CASES)("renders $name", ({ entry, cls, text }) => {
    const v = createJournalView({ readOnly: true });
    v.add(entry);
    v.flush();
    const found = v.el.querySelector(`.${cls}`);
    expect(found).not.toBeNull();
    for (const t of text) expect(v.el.textContent).toContain(t);
    v.dispose();
  });

  it("second palette says changed", () => {
    const v = createJournalView({ readOnly: true });
    v.add({ ...base, kind: "palette", colors: ["#000000"] });
    v.add({ ...base, kind: "palette", colors: ["#ffffff"] });
    v.flush();
    expect(v.el.querySelectorAll(".j-palette")).toHaveLength(2);
    expect(v.el.textContent).toContain("palette changed");
    expect(v.el.querySelectorAll(".j-palette .swatch")).toHaveLength(2);
  });

  it("deltas then final thought leave one .j-thought and no .j-live", () => {
    const v = createJournalView();
    v.thoughtDelta(1, "Hel");
    v.thoughtDelta(1, "lo");
    v.flush();
    expect(v.el.querySelector(".j-live")?.textContent).toContain("Hello");
    v.add({ t: 0, round: 1, kind: "thought", stage: "interpret", text: "Hello there" });
    v.flush();
    expect(v.el.querySelectorAll(".j-thought")).toHaveLength(1);
    expect(v.el.querySelector(".j-live")).toBeNull();
    expect(v.el.querySelector(".j-thought")?.textContent).toBe("Hello there");
  });

  it("types out a thought with no deltas at typewriterCps", async () => {
    const v = createJournalView({ typewriterCps: 1000 });
    v.add({ t: 0, round: 1, kind: "thought", stage: "interpret", text: "abcdef" });
    v.flush();
    expect(v.el.querySelector(".j-thought")?.textContent?.length).toBeLessThan(6);
    await new Promise((r) => setTimeout(r, 150));
    expect(v.el.querySelector(".j-thought")?.textContent).toBe("abcdef");
    v.dispose();
  });

  it("renders the fixture sequence", () => {
    const v = createJournalView({ readOnly: true });
    for (const ev of sixRoundEvents()) if (ev.type === "journal") v.add(ev.entry);
    v.flush();
    expect(v.el.querySelectorAll(".j-thought")).toHaveLength(6);
    expect(v.el.querySelectorAll(".j-stage")).toHaveLength(5);
  });

  it("frame marker gets a thumbnail when the blob arrives", () => {
    const v = createJournalView({ readOnly: true });
    v.add({ ...base, kind: "frame", frameId: "f1", reason: "interval" });
    v.frameBlob("f1", new Blob(["x"]));
    v.flush();
    expect(v.el.querySelector(".j-frame img")).not.toBeNull();
  });
});

describe("journalView auto-follow", () => {
  function setup() {
    const v = createJournalView({ readOnly: true });
    const list = v.el.querySelector<HTMLElement>(".journal-list")!;
    let top = 0;
    Object.defineProperty(list, "scrollHeight", { configurable: true, get: () => 1000 });
    Object.defineProperty(list, "clientHeight", { configurable: true, get: () => 300 });
    Object.defineProperty(list, "scrollTop", { configurable: true, get: () => top, set: (n: number) => { top = n; } });
    return { v, list, setTop: (n: number) => { top = n; list.dispatchEvent(new Event("scroll")); }, getTop: () => top };
  }
  const pill = (v: { el: HTMLElement }) => v.el.querySelector<HTMLElement>(".jump-latest")!;

  it("follows when at the bottom", () => {
    const { v, setTop, getTop } = setup();
    setTop(690);
    v.add({ ...base, kind: "look" });
    v.flush();
    expect(getTop()).toBe(1000);
    expect(pill(v).hidden).toBe(true);
  });
  it("stops following when scrolled up more than 40px and shows the pill; clicking resumes", () => {
    const { v, setTop, getTop } = setup();
    setTop(500);
    expect(pill(v).hidden).toBe(false);
    v.add({ ...base, kind: "look" });
    v.flush();
    expect(getTop()).toBe(500);
    pill(v).click();
    expect(getTop()).toBe(1000);
    expect(pill(v).hidden).toBe(true);
    v.add({ ...base, kind: "look" });
    v.flush();
    expect(getTop()).toBe(1000);
  });
});

describe("overlays", () => {
  it("paused overlay shows message, reset time and wires buttons; remove() clears", () => {
    const root = document.createElement("div");
    const calls: string[] = [];
    const resetsAt = new Date(2026, 0, 1, 15, 40).getTime();
    const remove = showPaused(root, { type: "paused", code: "usage_limit", message: "Limit reached.", resetsAt }, { retry: () => calls.push("retry"), end: () => calls.push("end") });
    expect(root.textContent).toContain("Limit reached.");
    expect(root.textContent).toMatch(/Resets at 3:40 ?pm/);
    const [retry, end] = Array.from(root.querySelectorAll("button"));
    expect(retry?.textContent).toBe("Retry");
    expect(end?.textContent).toBe("End piece");
    retry!.click();
    end!.click();
    expect(calls).toEqual(["retry", "end"]);
    remove();
    expect(root.querySelector(".overlay")).toBeNull();
  });
  it("finished panel shows verdict and actions", () => {
    const root = document.createElement("div");
    const calls: string[] = [];
    const rec = { id: "p1", verdict: { rating: 3, reason: "decent" }, endedBy: "artist", durationMs: 125_000, usage: { inputTokens: 40_000, outputTokens: 2_000, cacheReadTokens: 0, cacheWriteTokens: 0 } } as PieceRecord;
    const acts = { exportPng: () => calls.push("export"), rerun: () => calls.push("rerun"), newPiece: () => calls.push("new"), openInGallery: () => calls.push("gallery") };
    const remove = showFinished(root, rec, acts);
    expect(root.textContent).toContain("★★★☆☆");
    expect(root.textContent).toContain("decent");
    expect(root.textContent).toContain("2:05");
    root.querySelectorAll("button").forEach((b) => b.click());
    expect(calls).toEqual(["export", "rerun", "new", "gallery"]);
    remove();
    expect(root.querySelector(".finished")).toBeNull();
    showFinished(root, { ...rec, verdict: null, endedBy: "user_stop" } as PieceRecord, acts);
    expect(root.textContent).toContain("Stopped by you");
  });
});
