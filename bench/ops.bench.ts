import { test } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { listOps } from "../src/engine/registry";
import { callFor, HEAVY, makeCore, p95, PALETTE, type BenchRow } from "./cases";

const runOpts = { time: 300, iterations: 10, warmupIterations: 8, warmupTime: 0, retainSamples: true } as const;

test("every op at 256 and 512", async ({ bench }) => {
  const rows: BenchRow[] = [];
  for (const size of [256, 512] as const) {
    const core = makeCore(size);
    for (const spec of listOps().filter((o) => !o.name.startsWith("test_"))) {
      const variants: [string, Record<string, unknown>][] = [["default", {}]];
      const heavy = HEAVY[spec.name];
      if (heavy) variants.push(["heavy", heavy]);
      for (const [variant, params] of variants) {
        const call = callFor(spec.name, params);
        let round = 1;
        const name = `${spec.name}|${variant}|${size}`;
        const r = await bench(name, () => {
          core.runOps({ round: round++, calls: [call], palette: PALETTE, techniques: [] });
        }).run(runOpts);
        const samples = (r.latency as { samples?: number[] }).samples ?? [];
        rows.push({ name, op: spec.name, variant, size, mean: r.latency.mean, p95: p95(samples), min: r.latency.min, samples: samples.length });
      }
    }
  }
  mkdirSync("bench/out", { recursive: true });
  writeFileSync("bench/out/ops.json", JSON.stringify(rows, null, 1));
}, 600_000);
