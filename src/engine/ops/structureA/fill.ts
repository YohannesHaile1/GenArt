import type { OperationSpec } from "../../registry";

export const fill: OperationSpec<{ color: [number, number, number] }> = {
  name: "fill",
  family: "structure",
  summary: "Flood the region with one flat color.",
  params: { color: { type: "color", default: "#000000", desc: "fill color (#rrggbb or p0..p7)" } },
  cost: "low",
  mode: "paint",
  run(ctx, p) {
    const [r, g, b] = p.color;
    const l = ctx.layer;
    for (let i = 0; i < l.length; i += 4) {
      l[i] = r;
      l[i + 1] = g;
      l[i + 2] = b;
      l[i + 3] = 1;
    }
  },
};
