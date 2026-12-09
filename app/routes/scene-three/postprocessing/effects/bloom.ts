import { uniform } from "three/tsl"
import { bloom } from "three/addons/tsl/display/BloomNode.js"
import type { EffectFactory } from "../types"
import { BLOOM } from "../../config/rendering"

export const createBloom: EffectFactory = (ctx) => {

    // 0/1 开关，调试面板复选框控制
    const enabled = uniform(1)
    const node: any = bloom(ctx.sceneColor, BLOOM.strength, BLOOM.radius, BLOOM.threshold)

    const switchState = {
        get value() { return enabled.value > 0.5 },
        set value(v: boolean) { enabled.value = v ? 1 : 0 },
    }

    return {
        color: ctx.sceneColor.rgb.add(node.rgb.mul(enabled)),
        params: [
            { group: 'Bloom', object: node.strength, property: 'value', label: 'strength', min: 0, max: 3, step: 0.01 },
            { group: 'Bloom', object: node.radius, property: 'value', label: 'radius', min: 0, max: 1, step: 0.01 },
            { group: 'Bloom', object: node.threshold, property: 'value', label: 'threshold', min: 1, max: 3, step: 0.01 },
            { group: 'Effects', object: switchState, property: 'value', label: 'bloom' },
        ],
        dispose: () => node.dispose(),
    }

}
