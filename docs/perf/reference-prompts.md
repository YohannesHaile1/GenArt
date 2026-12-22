# Reference prompts (P7-T2)

The five prompts used for live profiling, tuning and the quality pass. Use them verbatim.
`scripts/liveRun.ts` has the same list (`--prompt 1..5`).

1. "Create a surreal, dreamlike landscape with strange organic structures, deep blues, glowing pinks, and unexpected patterns. Make it feel mysterious and slightly alien."
2. "A fox reading a book by lamplight in a dark forest."
3. "A lighthouse on a cliff during a violent storm at night."
4. "A quiet kitchen at dawn, sunlight through a window onto a table with a bowl of fruit."
5. "A lone figure in a red coat walking through a snowy city street."

What each one covers: 1 is the spec's surreal-landscape example, 2 a specific creature with a prop, 3 a building in weather, 4 an interior, 5 a figure.

How to run one (spends real subscription usage, one piece per process, fresh in-memory IndexedDB):

```sh
npx tsx scripts/liveRun.ts piece --prompt 2 --label p2-try [--seed 1234] [--canvas 512] [--effort low]
```

Metrics print as one `METRICS {...}` line. The final-canvas thumbnail goes to `docs/perf/thumbs/<label>.png`, and the full journal goes to the scratch `--out` directory.
