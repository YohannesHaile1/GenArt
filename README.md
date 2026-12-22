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
   npm test
   npm run typecheck
   npm run build
   ```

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
| P3-T4 HelperBackend client & live test | 🔵 in progress (restarted 2026-12-21 from `d33f558`) |
| P4-T1 Stores, budgets, schema, validation | ✅ merged |
| P4-T2 Prompts | ✅ merged |
| P4-T3 Director round loop | 🔵 in progress (restarted 2026-12-21 from `d33f558`) |
| P4-T4 Pause, stop, hard stop, reflect hook | ⬜ waiting on P4-T3 |
| P5-T1 PieceStore & MemoryStore | ✅ merged |
| P5-T2 Reflection & memory merge | ⬜ waiting on P4-T4 |
| P5-T3 Export & rerun | ⬜ waiting on P5-T2, P3-T4 |
| P6-T1 App shell, router, settings | ✅ merged |
| P6-T2 Studio idle, header, stage meter, canvas | ⬜ waiting on P4-T3, P5-T3 |
| P6-T3 Journal, filmstrip, overlays | ⬜ waiting on P6-T2, P4-T4 |
| P6-T4 Gallery, piece detail, memory view | ⬜ waiting on P6-T3, P5-T3 |
| P7-T1 Engine benchmarks & optimisation | 🟡 built (commit `55ffa31` on `worktree-agent-a125c312b31994ec6`), in review |
| P7-T2 Live tuning & quality pass | ⬜ waiting on everything |

**20 of 30 merged.** At the last merge (P3-T3), all 611 tests passed, and typecheck and build were clean.

### Next steps

1. When the P7-T1 review comes back: fix any Critical or Important findings, then merge.
2. When P4-T3 and P3-T4 report: review each, fix, merge. After P3-T4 merges, run its live test once (`npm run test:live`; it uses a little subscription usage).
3. Then work through the chain: P4-T4 → P5-T2 → P5-T3 → P6-T2 → P6-T3 → P6-T4 → P7-T2.
