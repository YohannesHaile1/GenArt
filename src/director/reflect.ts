import type { JournalEntry, PieceRecord, TechniqueDef } from "../shared/types";
import { BackendError } from "./backend";
import type { ReflectFn } from "./director";
import { MAX_NOTES_CHARS, MAX_TECHNIQUES } from "./prompts";

export const REFLECTION_SCHEMA: object = {
  type: "object",
  properties: {
    reflection: { type: "string", maxLength: 600 },
    notes: { type: "string", maxLength: 1500 },
    keepTechniques: { type: "array", items: { type: "string" } },
    retireTechniques: { type: "array", items: { type: "string" } },
  },
  required: ["reflection", "notes", "keepTechniques", "retireTechniques"],
};

const MAX_OPS_LISTED = 8;

/** One-line summary of what happened in a piece, fed to the reflection prompt. */
export function pieceStats(r: PieceRecord): string {
  const opCounts = new Map<string, number>();
  const stages: string[] = [];
  const used: string[] = [];
  let fresh = 0;
  let dir = 0;
  for (const e of r.journal) {
    if (e.kind === "op") opCounts.set(e.call.op, (opCounts.get(e.call.op) ?? 0) + 1);
    else if (e.kind === "stage") {
      if (stages.length === 0 && e.from) stages.push(e.from);
      if (stages[stages.length - 1] !== e.to) stages.push(e.to);
    } else if (e.kind === "fresh_start") fresh++;
    else if (e.kind === "direction_change") dir++;
    else if (e.kind === "technique" && e.action === "used" && !used.includes(e.name)) used.push(e.name);
  }
  const ops = [...opCounts].map(([op, n]) => `${op}×${n}`);
  const opsText = ops.slice(0, MAX_OPS_LISTED).join(", ") + (ops.length > MAX_OPS_LISTED ? " …" : "");
  return [
    `ops: ${opsText || "none"}`,
    `stages: ${stages.join("→") || "none"}`,
    `fresh starts ${fresh}`,
    `direction changes ${dir}`,
    `techniques used: ${used.join(", ") || "none"}`,
  ].join(" | ");
}

/** Retired names (not re-defined later) and technique names by last use, oldest first. */
export function techniqueHistory(journal: JournalEntry[]): { retiredDuringPiece: string[]; usedOrder: string[] } {
  const retired = new Set<string>();
  let usedOrder: string[] = [];
  for (const e of journal) {
    if (e.kind !== "technique") continue;
    if (e.action === "retired") retired.add(e.name);
    else if (e.action === "defined") retired.delete(e.name);
    else usedOrder = [...usedOrder.filter((n) => n !== e.name), e.name];
  }
  return { retiredDuringPiece: [...retired], usedOrder };
}

export function mergeTechniques(
  memory: TechniqueDef[],
  piece: TechniqueDef[],
  retiredDuringPiece: string[],
  retire: string[],
  keep: string[],
  usedOrder: string[],
): TechniqueDef[] {
  const byName = new Map<string, TechniqueDef>();
  for (const t of memory) byName.set(t.name, t);
  for (const t of piece) byName.set(t.name, t);
  for (const n of [...retiredDuringPiece, ...retire]) byName.delete(n);
  let list = [...byName.values()];
  if (list.length <= MAX_TECHNIQUES) return list;

  const rank = (n: string) => usedOrder.indexOf(n); // -1 = never used = oldest
  const keepSet = new Set(keep);
  const oldestFirst = (a: TechniqueDef, b: TechniqueDef) => rank(a.name) - rank(b.name);
  const drop = new Set<string>();
  const over = () => list.length - drop.size - MAX_TECHNIQUES;

  const dropOrder = [
    ...list.filter((t) => !keepSet.has(t.name)).sort(oldestFirst),
    ...list.filter((t) => keepSet.has(t.name)).sort(oldestFirst),
  ];
  for (const t of dropOrder) {
    if (over() <= 0) break;
    drop.add(t.name);
  }
  list = list.filter((t) => !drop.has(t.name));
  return list;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const reasonText = (signal: AbortSignal): string => {
  const r: unknown = signal.reason;
  return r instanceof Error ? r.message : typeof r === "string" ? r : "reflection stopped";
};

/** Rejects with the abort reason once `signal` aborts (never, if there is no signal). */
function whenAborted(signal: AbortSignal | undefined): Promise<never> {
  return new Promise<never>((_, reject) => {
    if (!signal) return;
    const fail = (): void => reject(new BackendError("interrupted", reasonText(signal)));
    if (signal.aborted) fail();
    else signal.addEventListener("abort", fail, { once: true });
  });
}

export function createReflect(): ReflectFn {
  return async ({ backend, systemPrompt, record, pieceTechniques, memory, signal }) => {
    const { model, effort } = record.settings;
    const history = techniqueHistory(record.journal);
    let session: { id: string } | null = null;
    let usage: import("../shared/types").Usage | null = null;
    let error: string | undefined;
    let out: { notes: string; keep: string[]; retire: string[] } | null = null;
    const aborted = whenAborted(signal);
    aborted.catch(() => {});

    try {
      if (signal?.aborted) throw new BackendError("interrupted", reasonText(signal));
      session = await backend.open({ model, effort, systemPrompt, schema: REFLECTION_SCHEMA });
      if (signal?.aborted) throw new BackendError("interrupted", reasonText(signal));
      const v = record.verdict;
      const text = [
        `The piece is finished. ${v ? `Your verdict: ${v.rating}/5 — ${v.reason}` : "No verdict."}`,
        `What happened: ${pieceStats(record)}`,
        `Write your notes to yourself: a short reflection on this piece, and your updated notes (≤${MAX_NOTES_CHARS} chars) merging your previous notes with what you learned. Keep durable preferences, habits to resist, and experiments you want to try; drop details of single pieces unless they changed your direction. Say which techniques to keep and which to retire.`,
      ].join("\n");
      const turnP = backend.turn(session, { text }, () => {});
      turnP.catch(() => {}); // after an abort its rejection is not ours to handle
      const open = session;
      const onAbort = (): void => {
        try { backend.interrupt(open).catch(() => {}); } catch { /* best effort */ }
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      let res: Awaited<typeof turnP>;
      try {
        res = await Promise.race([turnP, aborted]);
      } finally {
        signal?.removeEventListener("abort", onAbort);
      }
      usage = res.usage;
      const t = res.turn as Record<string, unknown> | null;
      if (!t || typeof t.notes !== "string") throw new BackendError("bad_output", "reflection reply had no notes");
      out = { notes: t.notes, keep: strings(t.keepTechniques), retire: strings(t.retireTechniques) };
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      usage = null;
    }

    try {
      const prev = await memory.read();
      // An empty or blank notes reply must never erase the notes accumulated over earlier pieces.
      const notes = out && out.notes.trim() !== "" ? out.notes.slice(0, MAX_NOTES_CHARS) : prev.notes;
      await memory.commit({
        version: prev.version + 1,
        notes,
        techniques: mergeTechniques(
          prev.techniques, pieceTechniques, history.retiredDuringPiece,
          out?.retire ?? [], out?.keep ?? [], history.usedOrder,
        ),
        pieceCount: prev.pieceCount + 1,
      });
    } catch (e) {
      error = error ?? (e instanceof Error ? e.message : String(e));
    }

    if (session) {
      try { await backend.close(session); } catch { /* ignore */ }
    }
    return error ? { usage: error && !out ? null : usage, error } : { usage };
  };
}
