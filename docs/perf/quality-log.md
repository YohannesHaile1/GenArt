# Quality and tuning log (P7-T2)

Thumbnails are the final canvas at working size, in `docs/perf/thumbs/<label>.png`. Metrics for every label are in `live-runs.md`. The 15 real pieces (the hard cap) were spent like this: baseline 5, tuning batches 2 + 1 + 1, final validation 4, variety and robustness 2.

## Baseline review (defaults at 0c60c5a)

| prompt | thumb | readable subject? | notes |
|---|---|---|---|
| 1 surreal | `p1-base.png` | yes: pink moon, bare branching trees, haze, stars | Pleasant but generic "alien dusk". Soft and glowy, no hard edges. |
| 2 fox | `p2-base.png` | fox, lamp and fireflies yes; **the book is not visible** | Fox body is a few soft shapes. |
| 3 lighthouse | `p3-base.png` | tower, beam and lightning yes; **cliff and sea weak** | The rain is `scatter` dots that read as stars or snow. One freshStart. |
| 4 kitchen | `p4-base.png` | window, table and bowl yes; fruit muddy | Very simple. Finished at round 3. |
| 5 red coat | `p5-base.png` | yes: figure, lamps, snow, receding street | Buildings are vague glows. |

Anti-goal check:
- **Readable subject**: yes for all 5.
- **Templated**: not across prompts (each composition fits its subject), but see Step 5 for the same prompt.
- **Thoughts match ops**: yes. Each thought names the change and the following ops do it (for example "blur them into spray" → blur on the foam region).
- **Soft edges**: yes, mostly. The look is painterly glow and haze, not pixel art.

The dominant problem was that **every piece stopped after 3–6 rounds (13–26 s)** with "good enough, finishing", verdict 3. Pieces were under-developed: few details, props missing.

## Tuning iterations

### Batch 1: pacing paragraph in the system prompt (`prompts.ts` HOW section)
Change: "Pacing: a piece is meant to use most of its time and rounds. A readable first pass is a start, not an ending. Each round, name one concrete weakness… Build from big to small… Do not finish while more than a third of the time and rounds remain…"
Runs: p3-t1, p4-t1 (effort low).
Result: **almost no effect**. Rounds went 6→6 and 3→4, durations stayed 23 s and 15 s. Thoughts started naming weaknesses ("Still washed out; darken the sky…"), but the model still finished early. Kept, because the weakness-per-round framing visibly improved the thoughts.

### Batch 2: per-round "keep painting" line (`buildRoundMessage`)
Change: while `timeLeftSec > 80 && roundsLeft > 6` (about a third of the default 240 s and 20 rounds), and never on round 1 or a final round, every round message ends with "Plenty of time and rounds left: do not finish yet. Name the weakest part of the canvas and improve it."
Run: p4-t2 (effort low).
Result: **small effect**. The kitchen went from 4 to 6 rounds (22.7 s), and the model finished while the line was showing.

### Batch 3: effort `medium` (DEFAULT_SETTINGS) + firmer wording
Change: `DEFAULT_SETTINGS.effort` went from "low" to "medium". The round line now says "do not finish this round". The system prompt says 'While a round message says "Plenty of time", do not set finish: keep improving. After that, finishing is your call.'
Why two changes in one batch: by then 8 of the 15 pieces were spent, and the final validation (5) and variety and robustness runs (2) had to fit in the remaining 7. This breaks the one-change-per-batch rule, and I record it here as a deviation. The effect of effort and of wording **cannot be separated** from these runs.
Run: p4-final, then p1/p2/p3/p5-final as the validation batch on the same config.
Result: **clear improvement in depth**. The averages over the 5 prompts were 4.2 → 9.2 rounds, 17 s → 44 s, 96 → 243 ops, and 15.8k → 34.6k weighted (still only 23 % of budget). Turn latency rose only a little (4.0 → 4.7 s avg). The cache share stayed at 92 %. The model still sometimes finishes with the line showing (p1-final at round 7).

Before → after:

| prompt | before | after | what changed |
|---|---|---|---|
| 2 fox | `p2-base.png` | `p2-final.png` | **The open book is now painted and readable.** Tree trunks, fireflies and undergrowth added. Verdict 4, the only 4. |
| 3 lighthouse | `p3-base.png` | `p3-final.png` | Striped tower on a dark cliff, diagonal rain streaks instead of dots, wave line. The sky is still muddy from early blur. |
| 4 kitchen | `p4-base.png` | `p4-final.png` | Shelf with jars, a clear window with mullions, a bowl with three distinct fruits. Soft and blurry overall, with faint stripe banding on the table. |
| 5 red coat | `p5-base.png` | `p5-final.png` | Lit windows give buildings structure, there are lamp posts, and the figure has a hat. |
| 1 surreal | `p1-base.png` | `p1-final.png` | Cyan grass tendrils and light rays added. Busier but similar composition. |

## Step 4: quality findings (final config)

- **Readable subject**: yes, 5/5. Props named in the prompt now appear (book, fruit bowl, red coat).
- **Thoughts match ops**: yes. Nearly every thought from round 2 on names a concrete weakness, and the ops act on it, including honest self-corrections ("I painted the bowl after the fruit again, hiding it. This time fruit goes last"). Thoughts stayed short.
- **Painterly / soft**: mostly yes. Two recurring flaws:
  1. **Mush**: repeated whole-canvas `blur` or `glow` passes make the image soft to the point of muddy. The model notices it ("soft to the point of mush") but the passes accumulate.
  2. **Occasional hard edges**: a `rect` region with no `feather` leaves a hard horizontal seam (clearly visible in `p1-seed31337-512.png` at about y = 85), and the `freeform` rim gives a hard outline on the spire. `pattern` stripes and waves were a common mistake in 3 of 5 pieces, which the artist then had to blur away.
- **Layer order**: the model twice painted an occluding object after the thing it should sit behind (bowl over fruit), then fixed it itself.
- **Odd op name**: twice the model emitted a dummy op (`polygon_placeholder_skip`, `polygon_dummy`). The validator skipped it harmlessly.

Not changed, because no live budget was left to verify a change, and an unverified prompt or op change would be a guess:
- Suggested prompt line: "Ops paint in order; later ops cover earlier ones, so paint what is in front last. Blur or glow the whole canvas at most once or twice; soften locally with region feather instead."
- Suggested engine default: a small default `feather` (about 2) for `rect` / `ellipse` / `polygon` regions when it is omitted (`src/engine/region.ts`, which is outside this task's file list).

## Step 5: variety (prompt 1, three seeds)

| seed | thumb | composition |
|---|---|---|
| 1234 | `p1-final.png` | big pink moon upper-centre-right, bare branching trees, hills, stars, cyan tendrils |
| 777 | `p1-seed777-killhelper.png` | big pink moon upper-centre, bare branching pink trees left and right, glowing pods, stars |
| 31337 (512²) | `p1-seed31337-512.png` | big pink moon upper-centre-right, bare branching pink trees left and right, a dark central spire, blue ridge |

Round 1 thoughts were nearly identical across all three seeds (and the baseline): "Alien twilight/dusk: deep blue sky with a huge/giant pink glowing moon, dark rolling hills, and strange tall organic tendril/spires."

**Result: FAIL. Compositions do not differ, only details and colours do.** Root cause: the seed never reaches the model. It only seeds the engine's noise. The system prompt and the round-1 message are identical for the same prompt, and with empty memory the model makes the same first decision every time. In real use, memory notes change between pieces, which helps a little, but reruns and fresh installs will repeat.

Not fixed here: the fix needs `director.ts` to pass the seed into `buildSystemPrompt`, which is outside this task's allowed edits. Proposed fix, for the controller:
1. `buildSystemPrompt({ …, seed })` adds one seed-derived line, for example "Starting constraint for this piece (break it only for a good reason): <viewpoint> / <subject placement> / <time of day or light>". It is chosen deterministically from small lists (low horizon / high horizon / close-up / wide; subject left / right / tiny / filling the frame; backlit / side-lit / overhead…) with the seeded RNG.
2. The system prompt stays the same across the rounds of one piece, so caching is unaffected.
3. Verify with prompt 1 × 3 seeds (3 pieces).

## Concerns for the owner

1. **The 3–5 minute floor is not reachable by prompt tuning.** Turns are about 4–5 s, so 20 rounds take about 2 min. The artist also finishes when it judges the piece done, which spec §3.1 (autonomy) and §8 ("the artist may finish earlier") explicitly allow. Options: (a) accept "≤ 5 min" as the real requirement (pieces currently take 0.5–1.2 min); (b) add a director rule that ignores `finish` before, say, 50 % of time and rounds are used, with a journal note; (c) raise the round budget to about 40 and lower look cadence costs. Usage would grow roughly quadratically (about 60k at 20 rounds → about 150k at 35–40 rounds), so (c) needs a budget re-check.
2. **Effort medium was adopted together with firmer wording**, so its individual effect is unmeasured. It was about 0.7 s slower per turn, with similar output tokens per round.
3. The 150k usage budget is about 2.5× what a full 20-round piece needs (about 60k). It could be lowered to about 100k to make "well under one session" safer. This was not changed because no piece came near it.
