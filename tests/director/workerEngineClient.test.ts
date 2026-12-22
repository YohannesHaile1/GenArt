import { describe, expect, it } from "vitest";
import { WorkerEngineClient } from "../../src/director/workerEngineClient";

interface FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror: ((e: MessageEvent) => void) | null;
  postMessage(m: unknown): void;
  terminate(): void;
}
const fake = (): FakeWorker => ({ onmessage: null, onerror: null, onmessageerror: null, postMessage() {}, terminate() {} });

describe("WorkerEngineClient errors", () => {
  it("rejects pending requests on worker error", async () => {
    const w = fake();
    const c = new WorkerEngineClient(w as unknown as Worker);
    const p = c.summary();
    w.onerror?.({ message: "script failed" } as ErrorEvent);
    await expect(p).rejects.toThrow(/script failed/);
  });
  it("rejects pending requests on messageerror", async () => {
    const w = fake();
    const c = new WorkerEngineClient(w as unknown as Worker);
    const p = c.summary();
    w.onmessageerror?.({} as MessageEvent);
    await expect(p).rejects.toThrow(/message/i);
  });
  it("resolves normal responses", async () => {
    const w = fake();
    w.postMessage = (m) => { const id = (m as { id: number }).id; queueMicrotask(() => w.onmessage?.({ data: { id, ok: true, value: 5 } } as MessageEvent)); };
    const c = new WorkerEngineClient(w as unknown as Worker);
    await expect(c.summary()).resolves.toBe(5);
  });
  it("forwards markLook in the summary request", async () => {
    const w = fake();
    const sent: unknown[] = [];
    w.postMessage = (m) => { sent.push(m); const id = (m as { id: number }).id; queueMicrotask(() => w.onmessage?.({ data: { id, ok: true, value: 1 } } as MessageEvent)); };
    const c = new WorkerEngineClient(w as unknown as Worker);
    await c.summary({ markLook: true });
    await c.summary();
    expect(sent[0]).toMatchObject({ kind: "summary", markLook: true });
    expect(sent[1]).toMatchObject({ kind: "summary", markLook: false });
  });
});

describe("WorkerEngineClient dispose", () => {
  it("terminates once, is safe to call twice, and later calls reject instead of hanging", async () => {
    const w = fake();
    let terminated = 0;
    let posted = 0;
    w.terminate = () => { terminated++; };
    w.postMessage = () => { posted++; };
    const c = new WorkerEngineClient(w as unknown as Worker);
    const pending = c.summary();
    c.dispose();
    c.dispose();
    expect(terminated).toBe(1);
    expect(posted).toBe(2); // the summary and one dispose message
    await expect(pending).rejects.toThrow(/disposed/);
    await expect(c.summary()).rejects.toThrow(/disposed/);
    expect(posted).toBe(2);
  });
});
