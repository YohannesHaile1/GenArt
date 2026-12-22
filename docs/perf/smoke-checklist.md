# Robustness and smoke checklist (P7-T2 Step 6)

Results are from 2026-12-22. "Headless" means `scripts/liveRun.ts`, with the real helper plugin and the real model where noted, in Node with fake-indexeddb. Items marked **Owner to verify** need a real browser and are **not** marked passed.

| # | Check | How | Result |
|---|---|---|---|
| 1 | Helper killed mid-piece → paused "helper not running"; restart; Retry continues | Headless, real model: `liveRun.ts piece --prompt 1 --seed 777 --kill-helper-at 3`. The harness closes the Vite server just before the round-3 turn, waits 2 s, starts a new server **on the same port**, and calls `handle.retry()`. | **PASS (headless).** Paused with `code=helper_down`, message "The local helper isn't running. Start the studio with `npm run studio`." After Retry the director opened a new session, sent the catch-up message, and the piece continued through round 19 to `endedBy: artist`, verdict 3. Active time excluded the pause. Not covered: a kill **while a turn is streaming** (that surfaces as `network`, not `helper_down`). |
| 1b | The same, as seen in the browser UI | **Owner to verify.** Steps below. | not run |
| 2 | Reload the tab mid-piece → gallery shows the piece as interrupted | Headless logic check, no model: `liveRun.ts recover` (FakeBackend). The script starts a piece, abandons it after round 2, opens fresh services on the same DB and runs `recoverInterrupted()`. | **Logic PASS:** before=`in_progress`, recovered=1, after=`error` (the gallery's `endLabel` shows that as "interrupted"). The real reload is **Owner to verify** (steps below). |
| 3 | 512² piece completes within budget | Headless, real model: `liveRun.ts piece --prompt 1 --seed 31337 --canvas 512` | **PASS.** 9 rounds, 40.4 s active, `endedBy: artist`, verdict 3, 25.2k weighted (16.8 % of 150k), max `runOps` per round 177 ms (worker-side in the browser). |
| 4 | 50 pieces in the gallery list < 300 ms | Headless: `liveRun.ts list50` writes 50 realistic records (about 100 journal entries, 1.5 kB memory notes each) and times `pieces.list()` 5×. | **PASS (with caveat):** 1.7 ms cold, about 0.8 ms warm. Caveat: fake-indexeddb is in-memory JS. Real browser IndexedDB is disk-backed and slower, and the gallery also decodes thumbnails, so this does not prove the in-browser figure. See 4b. |
| 4b | 50 pieces: real gallery load | **Owner to verify.** Steps below. | not run |
| 5 | Chrome Performance: no main-thread task > 50 ms during a piece | **Owner to verify.** Steps below. | not run |
| 6 | Firefox: export is smooth | **Owner to verify.** Steps below. | not run |
| 7 | `npm run test:live` with the real `ARTIST_TURN_SCHEMA` | Run once. | **PASS** (1 test, the schema was accepted). |

## Owner-to-verify steps

### 1b. Dev server killed mid-piece (browser UI)
1. `npm run studio`, then start a piece with any reference prompt (`docs/perf/reference-prompts.md`).
2. During round 3–4, press Ctrl+C in the terminal running the studio.
3. Expect: within the next turn the studio shows the paused state with "The local helper isn't running. Start the studio with `npm run studio`." The elapsed-time counter stops.
4. Run `npm run studio` again. It must come back on the **same port** (Vite picks the next free port if the old one is busy; if the URL changes, the open tab cannot reach it. Note that as a finding).
5. Click **Retry**. Expect the piece to continue (a new thought appears; the journal shows no skipped round) and finish normally.
6. Repeat once, killing the server **while a thought is typing**. Expect a pause with a network or helper message, and Retry continuing.

### 2. Reload the tab mid-piece
1. Start a piece. During round 3–5, press F5.
2. Open the gallery. Expect the piece listed as **interrupted**, with its frames so far. Opening it shows the journal up to the reload and an "interrupted" notice.

### 4b. Gallery with 50 pieces
1. Have 50 or more pieces (for example, let the owner's normal use accumulate, or temporarily loop pieces with a short time budget).
2. DevTools → Performance → record while navigating to the gallery. Expect the list to render in under 300 ms from navigation, with thumbnails possibly arriving after.

### 5. Main-thread long tasks (Chrome)
1. `npm run studio`, then open DevTools → Performance. Enable "Screenshots" and set CPU throttling to "No throttling" (then repeat once at 4× slowdown).
2. Start recording, start a piece, and record for about 60 s (several rounds, including at least one look and one frame).
3. Stop. In the Main track, look for red-cornered long tasks. Expect **none > 50 ms**. Engine work should appear on the worker track, not Main. Note any long task and what it is (for example journal rendering, `createImageBitmap`, thumbnail decode).

### 6. Firefox export
1. Open the studio in Firefox and finish a piece (or open one from the gallery).
2. Export at 1024. Expect the UI to stay responsive (the spinner animates and nothing freezes), and the PNG to download smooth, not blocky (a soft upscale with no pixel staircase).
