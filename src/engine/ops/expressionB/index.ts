import type { OperationSpec } from "../../registry";
import { pixelSort } from "./pixelSort";
import { warp } from "./warp";
import { swirl } from "./swirl";
import { ripple } from "./ripple";
import { blur } from "./blur";
import { glow } from "./glow";
import { smudge } from "./smudge";
import { brushTexture } from "./brushTexture";

export const OPS: OperationSpec[] = [pixelSort, warp, swirl, ripple, blur, glow, smudge, brushTexture] as OperationSpec[];
