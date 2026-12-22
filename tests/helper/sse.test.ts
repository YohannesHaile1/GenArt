import { describe, it, expect, vi } from "vitest";
import { startSse, sendEvent, startHeartbeat, type SseRes } from "../../helper/sse";
import { readSse } from "../../src/director/sseClient";

function fakeRes() {
  const writes: string[] = [];
  const res = {
    writeHead: vi.fn(),
    write: vi.fn((s: string) => {
      writes.push(s);
      return true;
    }),
    end: vi.fn(),
    flushHeaders: vi.fn(),
  };
  return { res: res as unknown as SseRes, writes, raw: res };
}

describe("sse writer", () => {
  it("startSse sets headers and flushes", () => {
    const { res, raw } = fakeRes();
    startSse(res);
    expect(raw.writeHead).toHaveBeenCalledWith(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    expect(raw.flushHeaders).toHaveBeenCalled();
  });
  it("sendEvent writes exact format", () => {
    const { res, writes } = fakeRes();
    sendEvent(res, "thought", { a: 1, t: "x\ny" });
    expect(writes.join("")).toBe('event: thought\ndata: {"a":1,"t":"x\\ny"}\n\n');
  });
  it("heartbeat writes comments and stops", () => {
    vi.useFakeTimers();
    const { res, writes } = fakeRes();
    const stop = startHeartbeat(res, 100);
    vi.advanceTimersByTime(250);
    expect(writes).toEqual([": hb\n\n", ": hb\n\n"]);
    stop();
    vi.advanceTimersByTime(500);
    expect(writes.length).toBe(2);
    vi.useRealTimers();
  });
});

describe("readSse", () => {
  const text =
    'event: thought\ndata: {"d":"héllo"}\n\n: hb\n\nevent: turn\ndata: {"n":2}\n\nevent: done\ndata: {"ok":true}\n\n';
  const bytes = new TextEncoder().encode(text);
  const stream = (chunks: Uint8Array[]) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of chunks) c.enqueue(ch);
        c.close();
      },
    });
  const expected = [
    { event: "thought", data: { d: "héllo" } },
    { event: "turn", data: { n: 2 } },
    { event: "done", data: { ok: true } },
  ];
  it("yields events split at every byte boundary", async () => {
    for (let i = 0; i <= bytes.length; i++) {
      const out: unknown[] = [];
      for await (const e of readSse(stream([bytes.slice(0, i), bytes.slice(i)]))) out.push(e);
      expect(out).toEqual(expected);
    }
  });
  it("handles one byte at a time and CRLF", async () => {
    const out: unknown[] = [];
    for await (const e of readSse(stream(Array.from(bytes, (b) => Uint8Array.of(b))))) out.push(e);
    expect(out).toEqual(expected);
    const crlf = new TextEncoder().encode('event: a\r\ndata: 1\r\n\r\n');
    const out2: unknown[] = [];
    for await (const e of readSse(stream([crlf]))) out2.push(e);
    expect(out2).toEqual([{ event: "a", data: 1 }]);
  });
});

describe("readSse edge cases", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const mk = (chunks: string[]) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of chunks) c.enqueue(enc(ch));
        c.close();
      },
    });
  const collect = async (s: ReadableStream<Uint8Array>) => {
    const out: unknown[] = [];
    for await (const e of readSse(s)) out.push(e);
    return out;
  };
  it("final event without trailing blank line", async () => {
    expect(await collect(mk(['event: a\ndata: {"x":1}\n\nevent: b\ndata: 2']))).toEqual([
      { event: "a", data: { x: 1 } },
      { event: "b", data: 2 },
    ]);
  });
  it("multi-line data joins with newline", async () => {
    expect(await collect(mk(["event: a\ndata: [1,\ndata: 2]\n\n"]))).toEqual([{ event: "a", data: [1, 2] }]);
  });
  it("lone CR at chunk end followed by LF", async () => {
    expect(await collect(mk(["event: a\r\ndata: 1\r", "\n\r", "\nevent: b\r\ndata: 2\r\n\r\n"]))).toEqual([
      { event: "a", data: 1 },
      { event: "b", data: 2 },
    ]);
  });
  it("cancels the stream when consumer breaks early", async () => {
    let cancelled = false;
    const s = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc("event: a\ndata: 1\n\nevent: b\ndata: 2\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });
    for await (const e of readSse(s)) {
      expect(e.event).toBe("a");
      break;
    }
    expect(cancelled).toBe(true);
  });
});
