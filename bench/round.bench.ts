import { test } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { makeCore, p95, PALETTE, worstRound, type BenchRow } from "./cases";

test("worst-case round at 256", async ({ bench }) => {
  const core = makeCore(256);
  const calls = worstRound();
  let round = 1;
  const name = "worst-round|8 ops (3 high)|256";
  const r = await bench(name, () => {
    core.runOps({ round: round++, calls, palette: PALETTE, techniques: [] });
  }).run({ time: 500, iterations: 10, warmupIterations: 8, warmupTime: 0, retainSamples: true });
  const samples = (r.latency as { samples?: number[] }).samples ?? [];
  const row: BenchRow = { name, op: "worst-round", variant: "8 ops (3 high)", size: 256, mean: r.latency.mean, p95: p95(samples), min: r.latency.min, samples: samples.length };
  mkdirSync("bench/out", { recursive: true });
  writeFileSync("bench/out/round.json", JSON.stringify([row], null, 1));
}, 120_000);
