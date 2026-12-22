# GenArt — Pixel Artist

## What it is

An autonomous pixel artist that runs in your browser. Given a prompt, Claude (through a small local helper using your Claude Code login) decides what to paint and issues painting operations, which a CPU pixel engine in a Web Worker executes live on a canvas. Each piece keeps a journal, and the artist builds up memory and techniques across pieces.

## Requirements

- Node >= 20
- Claude Code installed and logged in

## Run

```
npm install
npm run studio
```

## Test

```
npm test
```

## Build status and workflow

This section is the record of where the build stands. Chat history is not kept between Claude sessions, so a new session reads this first. Update it whenever a task's state changes.

Last updated: 2026-12-22.

### How the build works

1. **Plan:** [docs/superpowers/plans/autonomous-pixel-artist-implementation-index.md](docs/superpowers/plans/autonomous-pixel-artist-implementation-index.md) lists 30 tasks (P1-T1 … P7-T2) and what each depends on. Each task has its own plan file next to it. The design specs are in [docs/superpowers/specs/](docs/superpowers/specs/).
2. **Branch:** all work merges into `feat/autonomous-pixel-artist`. `main` is untouched.
3. **One task at a time per agent:** a subagent builds a task in its own worktree under `.claude/worktrees/agent-<id>` (branch `worktree-agent-<id>`), following that task's plan file.
4. **Review:** a second agent reviews the work. Fixes are made and re-reviewed until the review is clean.
5. **Merge:** merge the worktree branch into `feat/autonomous-pixel-artist` with a commit message of the form `merge: P#-T# <summary> into feature branch`. Then run all three checks on the merged branch:

   ```sh
   npx vitest run --maxWorkers=2
   npm run typecheck
   npm run build
   ```

   **CPU limit:** don't max out the machine. Always cap Vitest at 2 workers (`--maxWorkers=2`), and have at most 2 agents running tests at a time (reviewers that only read code are fine). Agents use focused test files while working and run the full suite once.

6. **Next:** start every task whose dependencies are now all merged. Independent tasks can run in parallel.
7. **Record:** update the status table and "Next steps" below.

**Detailed records** are in `.superpowers/sdd/autonomous-pixel-artist-implementation-index/` (git-ignored, local only): `progress.md` is the full ledger of every dispatch, review, fix round and ruling; `P#-T#-report.md` files are the agents' reports; `implementer-instructions.md`, `reviewer-instructions.md` and `global-constraints.md` are the shared instructions given to every agent.

Agents stop when a session ends. Before restarting a task, check its worktree with `git log feat/autonomous-pixel-artist..worktree-agent-<id>` and `git status` to see whether it left work behind.

### Status

| Task | Status |
| --- | --- |
| P1-T1 … P1-T6 (foundation) | ✅ merged |
| P2-T1 … P2-T7 (painting engine) | ✅ merged |
| P3-T1 Agent SDK spike | ✅ merged |
| P3-T2 Helper utilities | ✅ merged |
| P3-T3 Session manager & Vite plugin | ✅ merged |
| P3-T4 HelperBackend client & live test | ✅ merged; live test passes (after dropping `$schema` from the turn schema) |
| P4-T1 Stores, budgets, schema, validation | ✅ merged |
| P4-T2 Prompts | ✅ merged |
| P4-T3 Director round loop | ✅ merged |
| P4-T4 Pause, stop, hard stop, reflect hook | ✅ merged (after 1 fix round) |
| P5-T1 PieceStore & MemoryStore | ✅ merged |
| P5-T2 Reflection & memory merge | ✅ merged |
| P5-T3 Export & rerun | ✅ merged |
| P6-T1 App shell, router, settings | ✅ merged |
| P6-T2 Studio idle, header, stage meter, canvas | ✅ merged (after 1 fix round) |
| P6-T3 Journal, filmstrip, overlays | ✅ merged — the app paints end-to-end (`npm run studio`) |
| P6-T4 Gallery, piece detail, memory view | ✅ merged (after 1 fix round) |
| P7-T1 Engine benchmarks & optimisation | ✅ merged (`color_shift` reclassified as medium cost) |
| P7-T2 Live tuning & quality pass | ✅ merged (15 live pieces; see `docs/perf/live-runs.md`, `quality-log.md`) |

| Final whole-branch review + fix wave | ✅ merged: UI, helper/storage, engine and Director fixes, plus the variety fix (seeded composition line) |

**30 of 30 merged, and the final review is complete.** At the last merge, all 842 tests passed, and typecheck and build were clean.

### Next steps

The build is complete. Remaining, for the owner:

1. **Try it:** `npm run studio` (opens the browser).
2. **Owner checks in a real browser** — see `docs/perf/smoke-checklist.md` ("Owner to verify").
3. **Branch pushed (2026-12-22):** `feat/autonomous-pixel-artist` is on GitHub (`origin`). It is not merged into `main` and there is no PR yet.
4. **Next focus — picture quality.** The owner tried the app: the pictures aren't good yet. Improving what the artist paints is the next piece of work (not yet planned).
5. Minor findings deferred from the final review are listed in the ledger (`.superpowers/.../progress.md`), for later polish.

**Decision (owner, 2026-12-22):** pieces may be short. "At most 5 minutes" is the rule; the artist may finish early. Real pieces take about 30–60 s with the tuned defaults (effort `medium`).
