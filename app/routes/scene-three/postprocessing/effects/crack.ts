import { uniform } from "three/tsl"
import type { EffectFactory } from "../types"

export const createCrack: EffectFactory = (ctx) => {
    return {
        color: ctx.sceneColor,
        params: [],
        dispose: () => {},
    }

}