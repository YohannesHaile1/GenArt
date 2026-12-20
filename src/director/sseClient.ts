/** Browser-side SSE reader. Comment lines (": ...") are ignored. */
export async function* readSse(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<{ event: string; data: unknown }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let pendingCr = "";
  let finished = false;

  const parse = (block: string): { event: string; data: unknown } | null => {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line === "" || line.startsWith(":")) continue;
      const i = line.indexOf(":");
      const field = i < 0 ? line : line.slice(0, i);
      let value = i < 0 ? "" : line.slice(i + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (data.length === 0) return null;
    const raw = data.join("\n");
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw;
    }
    return { event, data: parsed };
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      let text = pendingCr + decoder.decode(value, { stream: !done });
      pendingCr = "";
      if (!done && text.endsWith("\r")) {
        pendingCr = "\r"; // may be the first half of a CRLF split across chunks
        text = text.slice(0, -1);
      }
      buf += text.replace(/\r\n?/g, "\n");
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const ev = parse(buf.slice(0, idx));
        buf = buf.slice(idx + 2);
        if (ev) yield ev;
      }
      if (done) break;
    }
    if (buf.trim()) {
      const ev = parse(buf);
      if (ev) yield ev;
    }
    finished = true;
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
