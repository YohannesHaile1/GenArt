export interface SseRes {
  writeHead(status: number, headers: Record<string, string>): unknown;
  write(chunk: string): unknown;
  end(): unknown;
  flushHeaders?: () => void;
}

export function startSse(res: SseRes): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();
}

export function sendEvent(res: SseRes, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function startHeartbeat(res: SseRes, ms = 10000): () => void {
  const t = setInterval(() => {
    res.write(": hb\n\n");
  }, ms);
  return () => clearInterval(t);
}
