import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js"
import type { EffectFactory } from "../types"

// 对应原 <DepthOfField focusDistance={2.5} focusRange={1.5} bokehScale={2} />
export const createDoF: EffectFactory = (ctx) => {

    const node: any = dof(ctx.sceneColor, ctx.viewZ, 2.5, 1.5, 2)

    return {
        color: node,
        dispose: () => node.dispose(),
    }

}
