// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { mountHelperStatus } from "../../src/ui/helperStatus";
import { FakeBackend } from "../../src/director/fakeBackend";
import type { HealthStatus } from "../../src/director/backend";

function backendWith(h: Partial<HealthStatus>) {
  return { health: () => new FakeBackend([], { health: h }).health() };
}

describe("helper status", () => {
  it("shows Ready when ok and logged in", async () => {
    const el = document.createElement("div");
    const m = mountHelperStatus(el, backendWith({ ok: true, loggedIn: true }));
    await m.refresh();
    expect(el.textContent).toContain("Ready");
    expect(el.querySelector(".status-dot")?.className).toContain("ok");
    m.dispose();
  });
  it("shows Not logged in with tooltip", async () => {
    const el = document.createElement("div");
    const m = mountHelperStatus(el, backendWith({ ok: true, loggedIn: false, detail: "run claude login" }));
    await m.refresh();
    expect(el.textContent).toContain("Not logged in");
    expect(el.querySelector("[title]")?.getAttribute("title")).toContain("login");
    expect(el.querySelector(".status-dot")?.className).toContain("warn");
    m.dispose();
  });
  it("shows Helper not running when ok is false", async () => {
    const el = document.createElement("div");
    const m = mountHelperStatus(el, backendWith({ ok: false, loggedIn: false }));
    await m.refresh();
    expect(el.textContent).toContain("Helper not running");
    expect(el.querySelector(".status-dot")?.className).toContain("bad");
    m.dispose();
  });
  it("treats a throwing health() as not running", async () => {
    const el = document.createElement("div");
    const m = mountHelperStatus(el, { health: () => Promise.reject(new Error("down")) });
    const s = await m.refresh();
    expect(s.ok).toBe(false);
    expect(el.textContent).toContain("Helper not running");
    m.dispose();
  });
  it("polls until disposed", async () => {
    vi.useFakeTimers();
    const health = vi.fn(async () => ({ ok: true, loggedIn: true, authMode: "unknown" as const, models: [] }));
    const m = mountHelperStatus(document.createElement("div"), { health }, { intervalMs: 1000 });
    const base = health.mock.calls.length;
    await vi.advanceTimersByTimeAsync(3100);
    expect(health.mock.calls.length).toBe(base + 3);
    m.dispose();
    await vi.advanceTimersByTimeAsync(3000);
    expect(health.mock.calls.length).toBe(base + 3);
    vi.useRealTimers();
  });
  it("shows Checking before the first result", () => {
    const el = document.createElement("div");
    const m = mountHelperStatus(el, { health: () => new Promise<HealthStatus>(() => {}) });
    expect(el.textContent).toContain("Checking");
    m.dispose();
  });
  it("times out a hung helper and does not stack polls", async () => {
    vi.useFakeTimers();
    const el = document.createElement("div");
    const health = vi.fn(() => new Promise<HealthStatus>(() => {}));
    const m = mountHelperStatus(el, { health }, { intervalMs: 1000, timeoutMs: 4000 });
    await vi.advanceTimersByTimeAsync(3500);
    expect(health).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain("Checking");
    await vi.advanceTimersByTimeAsync(1000);
    expect(el.textContent).toContain("Helper not responding");
    expect(el.querySelector(".status-dot")?.className).toContain("bad");
    await vi.advanceTimersByTimeAsync(1100);
    expect(health.mock.calls.length).toBeGreaterThan(1);
    m.dispose();
    vi.useRealTimers();
  });
  it("tells the user to run npm run studio", async () => {
    const el = document.createElement("div");
    const m = mountHelperStatus(el, backendWith({ ok: false, loggedIn: false }));
    await m.refresh();
    expect(el.querySelector("[title]")?.getAttribute("title")).toContain("npm run studio");
    m.dispose();
  });
});
