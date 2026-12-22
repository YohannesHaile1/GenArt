// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { parseRoute, startRouter, go } from "../../src/ui/router";

describe("parseRoute", () => {
  it.each([
    ["", { name: "studio" }],
    ["#", { name: "studio" }],
    ["#/nonsense", { name: "studio" }],
    ["#/studio", { name: "studio" }],
    ["#/studio?rerun=abc", { name: "studio", rerun: "abc" }],
    ["#/gallery", { name: "gallery" }],
    ["#/piece/abc", { name: "piece", id: "abc" }],
    ["#/piece", { name: "studio" }],
    ["#/memory", { name: "memory" }],
    ["#/settings", { name: "settings" }],
  ])("%s", (hash, expected) => {
    expect(parseRoute(hash)).toEqual(expected);
  });
});

describe("router", () => {
  it("fires immediately and on hash change; go() sets the hash; dispose stops it", async () => {
    window.location.hash = "";
    const seen: string[] = [];
    const stop = startRouter((r) => seen.push(r.name));
    expect(seen).toEqual(["studio"]);
    go({ name: "piece", id: "p1" });
    expect(window.location.hash).toBe("#/piece/p1");
    await new Promise((r) => setTimeout(r, 10));
    expect(seen.at(-1)).toBe("piece");
    go({ name: "studio", rerun: "z" });
    expect(window.location.hash).toBe("#/studio?rerun=z");
    stop();
    const n = seen.length;
    go({ name: "memory" });
    await new Promise((r) => setTimeout(r, 10));
    expect(seen.length).toBe(n);
    vi.restoreAllMocks();
  });
});

describe("malformed hash", () => {
  it("falls back to studio", () => {
    expect(parseRoute("#/piece/%E0%A4%A")).toEqual({ name: "studio" });
    expect(parseRoute("#/studio?rerun=%E0%A4%A")).toEqual({ name: "studio" });
  });
});
