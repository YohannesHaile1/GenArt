// Throwaway Agent SDK spike (P3-T1). Live: spends a few small subscription turns.
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

const RED_JPEG_B64 = "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCABAAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD50ooor8MP9UwooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD/2Q==";
const MODEL = "claude-sonnet-5-5";

const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("ANTHROPIC_")) env[k] = v;

const schema = {
  type: "object",
  properties: {
    say: { type: "string", maxLength: 400 },
    ops: {
      type: "array",
      minItems: 0,
      maxItems: 4,
      items: {
        oneOf: [
          {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["rect"] },
              x: { type: "integer", minimum: 0, maximum: 63 },
              y: { type: "integer", minimum: 0, maximum: 63 },
              color: { type: "string", maxLength: 9 },
            },
            required: ["kind", "x", "y", "color"],
            additionalProperties: false,
          },
          {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["ellipse"] },
              cx: { type: "integer", minimum: 0, maximum: 63 },
              cy: { type: "integer", minimum: 0, maximum: 63 },
              params: { type: "object", additionalProperties: true },
            },
            required: ["kind", "cx", "cy"],
            additionalProperties: false,
          },
        ],
      },
    },
  },
  required: ["say", "ops"],
  additionalProperties: false,
};

function inputQueue() {
  const buf: SDKUserMessage[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  return {
    push(m: SDKUserMessage) { buf.push(m); wake?.(); },
    close() { closed = true; wake?.(); },
    async *iter(): AsyncGenerator<SDKUserMessage> {
      for (;;) {
        const m = buf.shift();
        if (m) { yield m; continue; }
        if (closed) return;
        await new Promise<void>((r) => { wake = r; });
        wake = null;
      }
    },
  };
}
const text = (t: string): SDKUserMessage => ({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "text", text: t }] } });
const image = (t: string): SDKUserMessage => ({
  type: "user", parent_tool_use_id: null,
  message: { role: "user", content: [
    { type: "image", source: { type: "base64", media_type: "image/jpeg", data: RED_JPEG_B64 } },
    { type: "text", text: t },
  ] },
});

const j = (x: unknown) => JSON.stringify(x);
async function main() {
  const q = inputQueue();
  const stream = query({
    prompt: q.iter(),
    options: {
      model: MODEL,
      effort: "low",
      systemPrompt: "You are a terse test harness. Reply only via the required JSON schema.",
      settingSources: [],
      persistSession: false,
      tools: [],
      includePartialMessages: true,
      ...(process.argv.includes("--mcp-check") ? { strictMcpConfig: true, mcpServers: {} } : {}),
      outputFormat: { type: "json_schema", schema },
      env,
    },
  });

  // Check 7: auth info without a model call.
  try { const a = await stream.accountInfo(); console.log("CHECK7 accountInfo", j({ subscriptionType: a.subscriptionType, apiProvider: a.apiProvider, hasEmail: Boolean(a.email), hasOrganization: Boolean(a.organization) })); } catch (e) { console.log("CHECK7 accountInfo ERR", String(e)); }
  try { const m = await stream.supportedModels(); console.log("CHECK7 supportedModels", j(m.map((x) => x.value))); } catch (e) { console.log("CHECK7 supportedModels ERR", String(e)); }
  try { const i = await stream.initializationResult(); console.log("CHECK7 init keys", j(Object.keys(i))); } catch (e) { console.log("CHECK7 init ERR", String(e)); }

  const it = stream[Symbol.asyncIterator]();
  const deltaKinds = new Map<string, string>();
  let tools: unknown;
  // Reads messages until a result; optional hook per message.
  async function turn(label: string, msg: SDKUserMessage, onMsg?: (m: any) => Promise<void>) {
    const t0 = Date.now();
    q.push(msg);
    for (;;) {
      const { value, done } = await it.next();
      if (done) { console.log(label, "STREAM ENDED"); return null; }
      const m = value as any;
      if (m.type === "system" && m.subtype === "init") { tools = m.tools; console.log(label, "init tools=", j(m.tools), "model=", m.model, "apiKeySource=", m.apiKeySource); }
      if (m.type === "stream_event") {
        const d = m.event?.delta;
        if (d && !deltaKinds.has(d.type)) { deltaKinds.set(d.type, j(d).slice(0, 200)); }
      } else if (m.type === "rate_limit_event") console.log(label, "RATE_LIMIT", j(m.rate_limit_info));
      else if (m.type === "assistant") console.log(label, "assistant blocks", j(m.message.content.map((b: any) => b.type === "tool_use" ? { type: b.type, name: b.name, input: b.input } : { type: b.type, text: b.text?.slice(0, 150) })));
      if (onMsg) await onMsg(m);
      if (m.type === "result") {
        console.log(label, "wallMs", Date.now() - t0, "subtype", m.subtype, "is_error", m.is_error);
        console.log(label, "structured_output", j(m.structured_output), "result", j(m.result)?.slice(0, 200));
        console.log(label, "usage", j(m.usage), "total_cost_usd", m.total_cost_usd, "num_turns", m.num_turns);
        console.log(label, "modelUsage", j(m.modelUsage));
        return m;
      }
    }
  }

  try {
    if (process.argv.includes("--mcp-check")) {
      // Follow-up run: do claude.ai connector tools stay out with strictMcpConfig, and capture content-bearing deltas.
      const samples: string[] = [];
      await turn("M1", text("Return say='hi' and one rect op at x=1,y=2,color='#ff0000'."), async (m) => {
        if (m.type === "stream_event" && m.event?.delta?.type === "input_json_delta" && m.event.delta.partial_json && samples.length < 4) samples.push(j(m.event));
      });
      console.log("DELTA SAMPLES", samples.join("\n"));
      await turn("M2", text("Return say='a', ops=[]."));
      return;
    }
    await turn("T1(complex schema)", text("Return say='hi' and one rect op at x=1,y=2,color='#ff0000'."));
    console.log("CHECK4 delta kinds", j([...deltaKinds]));
    await turn("T2(image)", image("What color is this image? Put the answer in say."));
    await turn("T3(min)", text("Return say='a', ops=[]."));
    await turn("T4(min)", text("Return say='b', ops=[]."));
    // Check 5: interrupt mid-turn then another turn.
    let interrupted = false;
    const r5 = await turn("T5(interrupt)", text("Write a 300-word story in say, then ops=[]."), async (m) => {
      if (!interrupted && m.type === "stream_event") {
        interrupted = true;
        const t = Date.now();
        const rcpt = await stream.interrupt();
        console.log("T5 interrupt() returned in ms", Date.now() - t, j(rcpt));
      }
    });
    console.log("T5 result subtype", r5?.subtype);
    await turn("T6(after interrupt)", text("Return say='after', ops=[]."));
  } catch (e) {
    console.log("TURN ERROR", String(e));
  } finally {
    q.close();
    stream.close();
  }

  // Resume with a bogus session id (should not need a model call).
  try {
    const t0 = Date.now();
    const s = query({ prompt: "hi", options: { model: MODEL, effort: "low", tools: [], settingSources: [], persistSession: false, resume: "00000000-0000-4000-8000-000000000000", env } });
    for await (const m of s) { console.log("RESUME msg", (m as any).type, (m as any).subtype ?? "", (m as any).is_error ?? ""); }
    console.log("RESUME finished ms", Date.now() - t0);
  } catch (e) { console.log("RESUME threw:", String(e).slice(0, 400)); }
}
main().catch((e) => { console.log("FATAL", String(e)); process.exit(1); });
