import { uniform } from "three/tsl"
import { bloom } from "three/addons/tsl/display/BloomNode.js"
import type { EffectFactory } from "../types"

// 默认参数：strength 强度 / radius 扩散半径 / threshold 亮度阈值
const BLOOM_STRENGTH = 0.6
const BLOOM_RADIUS = 0.4
const BLOOM_THRESHOLD = 0.9

export const createBloom: EffectFactory = (ctx) => {

    // 0/1 开关，调试面板复选框控制
    const enabled = uniform(1)
    const node: any = bloom(ctx.sceneColor, BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD)

    const switchState = {
        get value() { return enabled.value > 0.5 },
        set value(v: boolean) { enabled.value = v ? 1 : 0 },
    }

    return {
        color: ctx.sceneColor.rgb.add(node.rgb.mul(enabled)),
        params: [
            { group: 'Bloom', object: node.strength, property: 'value', label: 'strength', min: 0, max: 3, step: 0.01 },
            { group: 'Bloom', object: node.radius, property: 'value', label: 'radius', min: 0, max: 1, step: 0.01 },
            { group: 'Bloom', object: node.threshold, property: 'value', label: 'threshold', min: 0, max: 2, step: 0.01 },
            { group: 'Effects', object: switchState, property: 'value', label: 'bloom' },
        ],
        dispose: () => node.dispose(),
    }

}
