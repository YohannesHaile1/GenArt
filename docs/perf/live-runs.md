# Live runs (P7-T2)

All pieces ran headlessly with `scripts/liveRun.ts`. The stack was the real helper plugin (in-process Vite server), the real Claude Agent SDK on the owner's subscription, the real `Director`, and the CPU engine in-process with a jpeg-js encoder, so the model saw real JPEGs of the canvas. Each piece ran in its own process with a **fresh fake-indexeddb**, so memory was empty for every piece and the pieces are comparable. Pieces ran one at a time. Run dates: 2026-12-21/22.

That makes 15 real pieces in total (the hard cap), plus one `npm run test:live` turn.

Columns:
- **dur**: active piece time in seconds (`record.durationMs`; paused time excluded).
- **weighted**: the piece's weighted usage, `input + output + 0.1·cacheRead + 1.25·cacheWrite`, without the reflection call, with its % of the 150k budget in brackets.
- **+reflect**: the same, including the post-piece reflection session.
- **cache**: `cacheRead / (input + cacheRead + cacheWrite)`, summed over the turns of rounds 3 and later.
- **AI avg/max**: wall-clock latency of one backend turn, in ms.
- **eng max**: the largest per-round `runOps` time in ms. In the browser this runs in the worker, not on the main thread.
- **ops**: ops that executed OK / ops issued.

| label | effort | canvas | seed | dur s | rounds | endedBy | verdict | weighted | +reflect | cache | AI avg ms | AI max ms | eng max ms | ops | looks | skipped |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p1-base | low | 256 | 1234 | 13.5 | 4 | artist | 3 | 14091 (9.4%) | 21428 | 91.8% | 3314 | 5003 | 56 | 15/15 | 3 | 0 |
| p2-base | low | 256 | 1234 | 18 | 4 | artist | 3 | 15868 (10.6%) | 23145 | 89.2% | 4437 | 6583 | 84 | 20/20 | 3 | 0 |
| p3-base | low | 256 | 1234 | 25.6 | 6 | artist | 3 | 21502 (14.3%) | 28716 | 91% | 4208 | 6466 | 67 | 27/27 | 4 | 1 |
| p4-base | low | 256 | 1234 | 13.1 | 3 | artist | 3 | 12808 (8.5%) | 20042 | 88.2% | 4293 | 6501 | 47 | 16/16 | 2 | 0 |
| p5-base | low | 256 | 1234 | 16.2 | 4 | artist | 3 | 14932 (10%) | 24107 | 91.2% | 3978 | 6404 | 54 | 18/18 | 3 | 0 |
| p3-t1 | low | 256 | 1234 | 23.3 | 6 | artist | 3 | 20352 (13.6%) | 27752 | 91.9% | 3839 | 5948 | 61 | 27/27 | 3 | 0 |
| p4-t1 | low | 256 | 1234 | 14.9 | 4 | artist | 3 | 14649 (9.8%) | 22096 | 92% | 3675 | 5973 | 41 | 17/17 | 2 | 0 |
| p4-t2 | low | 256 | 1234 | 22.7 | 6 | artist | 3 | 15454 (10.3%) | 18324 | 91.8% | 3750 | 5800 | 43 | 26/26 | 3 | 1 |
| **p4-final** | medium | 256 | 1234 | 59.3 | 12 | artist | 3 | 44208 (29.5%) | 53692 | 92.5% | 4899 | 6353 | 49 | 68/68 | 5 | 1 |
| **p1-final** | medium | 256 | 1234 | 27.5 | 7 | artist | 3 | 23273 (15.5%) | 30797 | 92.5% | 3864 | 6270 | 69 | 29/29 | 3 | 0 |
| **p2-final** | medium | 256 | 1234 | 40.7 | 8 | artist | 4 | 32481 (21.7%) | 39989 | 92.3% | 5037 | 11135 | 54 | 45/45 | 4 | 0 |
| **p3-final** | medium | 256 | 1234 | 53.5 | 11 | artist | 3 | 41182 (27.5%) | 48642 | 92.1% | 4806 | 6750 | 65 | 61/61 | 5 | 0 |
| **p5-final** | medium | 256 | 1234 | 38.3 | 8 | artist | 3 | 31941 (21.3%) | 39406 | 92.8% | 4746 | 11848 | 50 | 40/40 | 4 | 0 |
| p1-seed777-killhelper | medium | 256 | 777 | 70.2 | 19 | artist | 3 | 54230 (36.2%) | 57342 | 94.2% | 3649 | 5992 | 108 | 72/72 | 7 | 0 |
| p1-seed31337-512 | medium | 512 | 31337 | 40.4 | 9 | artist | 3 | 25242 (16.8%) | 28131 | 92.7% | 4364 | 6231 | 177 | 37/37 | 5 | 0 |

Configurations:
- **base**: shipped defaults at 0c60c5a (sonnet-5-5, effort low, 240 s, 20 rounds, 150k, look every 4).
- **t1**: + pacing paragraph in the system prompt.
- **t2**: + "Plenty of time and rounds left…" line in each round message while time > 80 s and rounds left > 6.
- **final**: + effort `medium` and firmer wording ("do not finish this round"). This is the shipped config. See `quality-log.md` for why the last two changes were batched together.

## Baseline vs final (the 5 reference prompts, seed 1234, 256²)

| metric | baseline (avg of 5) | final (avg of 5) |
|---|---|---|
| active duration | 17.3 s (13–26) | 43.9 s (28–59) |
| rounds | 4.2 | 9.2 |
| weighted usage (piece) | 15.8k (10.6 %) | 34.6k (23.1 %) |
| weighted incl. reflection | 23.5k | 42.5k |
| cache share after round 2 | 90.3 % | 92.4 % |
| avg AI latency | 4.0 s | 4.7 s |
| max engine ms per round | 84 | 69 |
| ops executed OK | 96/96 | 243/243 |
| verdicts | 3,3,3,3,3 | 3,4,3,3,3 |
| endedBy | all `artist` | all `artist` |

## Against the completion criteria

- **Within budget**: met. Every piece stayed under 37 % of the 150k weighted budget, and the longest piece (19 rounds) used 54k. Extrapolating, 20 rounds come to about 60k. No piece reached the 85 % final-round trigger.
- **Cache share > 70 % after round 2**: met. It was 88–94 % on every piece. Per turn, `inputTokens` is about 2–4, `cacheRead` grows about 1.2k a round, and `cacheWrite` is about 0.5–1.5k (the new round message, plus an image when looking).
- **3–5 minutes**: **NOT met**. Every piece ended early by the artist's own `finish`, in 13–70 s. The ceiling side (≤ 5 min) always holds. The floor does not, for two reasons:
  1. Real turns take about 4–5 s (design assumed far slower), so even all 20 rounds take only about 100–120 s.
  2. The artist (Sonnet 5.5) declares "good enough" while time and rounds remain. It does this even with explicit "do not finish this round" text in every round message (p1-final finished at round 7 with about 210 s and 13 rounds left).
  
  Prompt-only tuning roughly doubled piece length and depth, but it cannot force the floor. See the concerns in `quality-log.md`: closing this gap needs an owner decision (accept "≤ 5 min, the artist may finish earlier", as spec §8 already says for rounds) or a director-side minimum before `finish` is accepted.
