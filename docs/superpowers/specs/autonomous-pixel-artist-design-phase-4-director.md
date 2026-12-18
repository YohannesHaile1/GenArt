# Design Phase 4 — Director (the creative process)

Overview: [phase-0-overview](autonomous-pixel-artist-design-phase-0-overview.md) · Depends on: Phases 2, 3

## Goal

Turn the Engine (hands) and the Backend (mind) into an autonomous artist: run the five-stage round loop inside the time/round/usage budgets, give the AI exactly the context it needs at low token cost, validate and execute its decisions, record everything as a journal, take frames, handle fresh starts and finishing, and pause cleanly on errors. The Director makes **no** aesthetic choices itself.

## 1. Public API

```ts
class Director {
  constructor(deps: { engine: EngineClient; backend: ArtistBackend; store: PieceStore; memory: MemoryStore; clock?: Clock });
  start(input: { prompt: string; settings: GenerationSettings; rerunOf?: string }): PieceHandle;
}
interface PieceHandle {
  events: EventTarget;            // DirectorEvent stream for the UI
  stop(): void;                   // user Stop
  retry(): void;                  // resume after a pause
  end(): void;                    // end after a pause, keep canvas
  done: Promise<PieceRecord>;
}
type DirectorEvent =
  | { type: "journal"; entry: JournalEntry }
  | { type: "thought_delta"; round: number; text: string }
  | { type: "progress"; stage: Stage; round: number; elapsedMs: number; usage: Usage; weightedUsage: number; budgets: GenerationSettings }
  | { type: "frame"; frameId: string; blob: Blob; round: number; reason: FrameReason }
  | { type: "paused"; code: string; message: string; resetsAt?: number }
  | { type: "ended"; record: PieceRecord };
```

The live canvas is driven directly by Engine `frame` bitmaps; the Director forwards the engine client to the UI.

## 2. System prompt (`prompts.ts`)

Built once per piece; **stable bytes** for caching (no timestamps). Sections, in order:
1. **Identity** — "You are an independent painter working on a pixel canvas through a set of painting operations. You make every artistic decision…" Includes the product's values: legibility first (a viewer must understand what the piece depicts; surreal is welcome, pure abstraction is not), painterly softness, autonomy, honesty about failure, willingness to surprise.
2. **Process** — the five stages and what each is for; freedom to step back/skip; the round contract (respond with one `ArtistTurn`); budgets will be reported each round; final-round behaviour; fresh starts allowed but costly.
3. **Brevity rules** — thought ≤ 2 sentences, ≤ 240 chars; ≤ 8 ops per round; prefer few strong moves.
4. **Coordinates** — normalised 0..1, origin top-left; regions; polygons for subjects ("describe the outline of a subject as 8–40 points, clockwise").
5. **Operation catalog** — generated from the registry: one line per op `name(family, cost): summary | param: type range default; …`. ~1.5–2.5 k tokens.
6. **Techniques** — how to define/use/retire; the artist's current technique library (from memory).
7. **Memory** — the condensed notes from `MemorySnapshot`, framed as "Your notes to yourself from past pieces".
8. **The prompt** — the owner's request, verbatim, delimited.

## 3. Round message (small, per round)

```text
ROUND 7 · stage so far: compose · time left 182s · rounds left 23 · usage 31%
RESULTS r6: 1 ok sky_gradient 6ms | 2 ok terrain_layer 22ms | 3 ERR freeform: needs ≥3 points
CANVAS: <describe(summary)>
[LOOK attached]            ← only on look rounds
```

On the final round: `FINAL ROUND: finish now with a verdict.`

## 4. Round loop (`director.ts`)

```text
init engine(size, seed); open backend session(systemPrompt, schema)
round = 1; stage = null
loop:
  if budgets exhausted (hard) → end(reason)
  isFinal = time ≤ 30s || rounds left == 1 || weightedUsage ≥ 85%
  look = round == 1 ? false : (round % 4 == 1 || stageChangedLastRound || requestedLook || isFinal)
  msg = buildRoundMessage(...); image = look ? engine.snapshot(256, jpeg) : none
  turnRaw = backend.turn(session, msg, onThought → emit thought_delta)     // on error → pause (§7)
  turn = validate(turnRaw)                                                  // §5; parse failure → one "repair" retry, else skipped round
  journal: thought, stage change, palette, techniques defined/retired
  if turn.freshStart → engine.fresh(bg from palette[0] or summary dominant); frame(fresh_start)
  results = engine.runOps(round, turn.ops, techniquesInScope)               // journal each op + result
  summary = engine.summary()
  if round % snapshotEvery == 0 or stage changed → frame(interval|stage_change)
  if turn.finish or isFinal → finish(turn.finish?.verdict ?? null, reason)
  round++
```

- **Round 1** is the Interpret round: no canvas yet; the AI must return stage `interpret`, a palette, an intent thought, and may already issue first composition ops.
- **Stage changes** are taken from `turn.stage`; the journal records `{from,to}`; going backwards is allowed and visible.
- **Budgets:** `budgets.ts` exposes `remaining()` and `hardStop()`; time measured from first backend call; hard stop at `min(timeBudgetSec, 300)` aborts any in-flight turn and ends with `endedBy: "time"`. Engine work is awaited even near the deadline (it's ≤ 1 s).
- **Context refresh** (from Phase 3 §5): if last turn's input tokens > 60 k, close session and open a new one whose first user message is a recap (concept from round-1 thought, palette, last 6 thoughts, techniques used, current summary, a look image).

## 5. Validation (`validate.ts`)

- JSON schema check on shape (`ArtistTurn`). Coercions: stage strings lower-cased; `ops` truncated to 8; thought truncated to 240 chars.
- Op names checked against registry ∪ `technique:<known>`; params shallow-validated here (engine re-validates + clamps); polygons need 3–64 points within [-0.1, 1.1].
- Technique definitions: name kebab-case ≤ 32 chars, ≤ 8 steps, only known ops/techniques, no self-reference; max 24 in library (oldest unused retired automatically with a journal notice).
- Invalid items become `skipped` journal entries with a reason; they also go into the next round's RESULTS line so the AI learns.

## 6. Finishing

- Final frame (`final`), final PNG to blob store, `PieceRecord` saved with `endedBy`.
- Verdict: from `turn.finish`; if the piece ended by budget without a verdict, one extra "verdict only" turn is allowed if ≥ 10 s remain under the 300 s ceiling; else verdict null.
- Reflection & memory update are delegated to Phase 5 (`MemoryStore.reflect(session, record)`), skipped for reruns and user-stopped pieces.

## 7. Errors and pausing

- Backend errors → `paused` event with code/message; loop awaits `retry()` or `end()`. Time spent paused does **not** count against the time budget (clock paused), but the 300 s ceiling counts active time only.
- Engine errors on a single op → op result `ok:false`, continue. Engine crash → pause with `internal`.
- `stop()` → abort in-flight turn, end immediately, `endedBy: "user_stop"`, verdict null, canvas kept.

## Testing

- With `FakeBackend` + real Engine in node (engine functions called directly through an in-process `EngineClient` implementation):
  - Full scripted piece reaches `ended` with correct journal order and frame cadence.
  - Budget enforcement for each of time (fake clock), rounds, usage; final-round flagging.
  - Look cadence and image attachment rules.
  - Invalid ops → skipped entries and RESULTS feedback.
  - Fresh start clears canvas and logs.
  - Pause/retry/end and Stop behaviours.
  - Context refresh triggers at threshold.
- Prompt builder: stable output for same inputs (byte-identical), catalog includes every registered op, size under 6 k tokens (estimated chars/4).
