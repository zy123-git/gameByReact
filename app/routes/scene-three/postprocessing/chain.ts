import type { EffectContext, EffectFactory, ScreenEffect } from "./types"
import { createDoF } from "./effects/dof"
import { createBloom } from "./effects/bloom"
import { createSobel } from "./effects/sobel"
import { createCrack } from "./effects/crack"

// 特效顺序在这里维护：新增特效 = 新建 effects/xxx.ts + 这里加一行
// const FACTORIES: EffectFactory[] = [createDoF, createBloom, createSobel, createCrack]
const FACTORIES: EffectFactory[] = [createCrack, createBloom, createSobel, createDoF]

export function buildChain(ctx: EffectContext) {

    const effects: ScreenEffect[] = []
    let color = ctx.sceneColor

    for (const factory of FACTORIES) {
        const effect = factory({ ...ctx, sceneColor: color })
        color = effect.color
        effects.push(effect)
    }

    return { color, effects }

}
