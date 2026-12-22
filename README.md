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

Last updated: 2026-12-21.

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
| P7-T2 Live tuning & quality pass | 🔵 step 1 (debug panel) merged; live tuning running |

**29 of 30 merged.** At the last merge (P7-T2 step 1), all 755 tests passed, and typecheck and build were clean.

### Next steps

The remaining work runs in parallel waves. Tasks in a wave touch separate files, so each gets its own agent and worktree.

- **The app is usable:** run `npm run studio`. A real short piece was verified end-to-end (real helper, real model, reflection into memory).
- **Running:** P7-T2, split in three: (1) `debug` event + `?debug` panel — merged (open the studio with `?debug`); (2) live tuning runs of the 5 reference prompts via a headless Node harness with real JPEG encoding (uses subscription usage); (3) browser-only checks (kill dev server mid-piece, reload tab, Chrome profile, Firefox export) — a checklist for the owner in `docs/perf/smoke-checklist.md`.
- **Then:** final whole-branch review, then finish the branch.
- **Wave 3:** P6-T4 (gallery, piece detail, memory view).
- **Wave 4:** P7-T2 (live tuning and quality pass), then a final whole-branch review.

Each task: implementer agent → reviewer agent → fix rounds if needed → merge → run the three checks.
