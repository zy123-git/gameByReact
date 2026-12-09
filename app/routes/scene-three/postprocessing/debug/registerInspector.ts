import type * as THREE from "three/webgpu"
import type { Inspector } from "three/addons/inspector/Inspector.js"
import type { ScreenEffect } from "../types"

// 记录每个 Inspector 实例上一次注册的 effects：
// - 同一份 effects 不重复注册
// - HMR 后 effects 是新数组，先清掉旧分组再重建（否则会残留空分组或旧控件）
const registered = new WeakMap<object, ScreenEffect[]>()

function clearGroups(inspector: Inspector) {

    const parameters: any = (inspector as any).parameters
    if (!parameters || !Array.isArray(parameters.groups)) return

    for (const group of parameters.groups) {
        parameters.paramList.remove(group.paramList)
    }

    parameters.groups.length = 0

}

// 开发环境：按 group 把各特效声明的参数注册到 three Inspector
export function registerInspector(gl: any, effects: ScreenEffect[]) {

    if (!import.meta.env.DEV) return

    const inspector = (gl as THREE.WebGPURenderer).inspector as unknown as Inspector | null
    if (!inspector) return

    if (registered.get(inspector) === effects) return

    clearGroups(inspector)
    registered.set(inspector, effects)

    const groups = new Map<string, ReturnType<Inspector['createParameters']>>()

    for (const effect of effects) {

        for (const param of effect.params ?? []) {

            let gui = groups.get(param.group)
            if (!gui) {
                gui = inspector.createParameters(param.group)
                groups.set(param.group, gui)
            }

            let item: any

            if (param.type === 'color') {
                // Color 是对象，add() 无法识别，必须走 addColor
                item = gui.addColor(param.object, param.property)
            } else {
                item = param.min !== undefined && param.max !== undefined
                    ? gui.add(param.object, param.property, param.min, param.max, param.step ?? 0.01)
                    : gui.add(param.object, param.property)
            }

            // object/property 类型不合法时 add 会返回 null（例如把普通数字当 uniform 传）
            if (item && param.label) item.name(param.label)

        }

    }

}
