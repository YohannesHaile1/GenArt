import type { OperationSpec } from "../../registry";
import { blur3 } from "../../filters";

export const blur: OperationSpec<{ radius: number }> = {
  name: "blur",
  family: "expression",
  summary: "Soften the region with a Gaussian-like blur.",
  params: { radius: { type: "number", default: 1.5, min: 0.1, max: 15, desc: "blur radius in canvas units" } },
  cost: "medium",
  mode: "filter",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    blur3(ctx.buf.data, layer, w, h, ctx.px(p.radius) * 0.5, ctx.temp(1), ctx.temp(2), ctx.temp(0));
    for (let i = 3; i < layer.length; i += 4) layer[i] = 1;
  },
};
