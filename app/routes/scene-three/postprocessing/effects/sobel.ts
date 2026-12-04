import { uniform } from "three/tsl"
import { sobel } from "three/examples/jsm/tsl/display/SobelOperatorNode.js"
import type { EffectFactory } from "../types"

export const createSobel: EffectFactory = (ctx) => {

    // 默认关闭，保持原有画面
    const enabled = uniform(0)
    // sobel 的输入必须是纹理节点，PassNode 不满足
    const node: any = sobel(ctx.scenePass.getTextureNode('output') as any)

    const switchState = {
        get value() { return enabled.value > 0.5 },
        set value(v: boolean) { enabled.value = v ? 1 : 0 },
    }

    return {
        color: ctx.sceneColor.rgb.add(node.rgb.mul(enabled)),
        params: [
            { group: 'Effects', object: switchState, property: 'value', label: 'sobel' },
        ],
        dispose: () => node.dispose(),
    }

}
