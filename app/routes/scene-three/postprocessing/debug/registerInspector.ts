import type * as THREE from "three/webgpu"
import type { Inspector } from "three/addons/inspector/Inspector.js"
import type { ScreenEffect } from "../types"

// 开发环境：按 group 把各特效声明的参数注册到 three Inspector
export function registerInspector(gl: any, effects: ScreenEffect[]) {

    if (!import.meta.env.DEV) return

    const inspector = (gl as THREE.WebGPURenderer).inspector as unknown as Inspector | null
    if (!inspector) return

    const groups = new Map<string, ReturnType<Inspector['createParameters']>>()

    for (const effect of effects) {

        for (const param of effect.params ?? []) {

            let gui = groups.get(param.group)
            if (!gui) {
                gui = inspector.createParameters(param.group)
                groups.set(param.group, gui)
            }

            const item: any = param.min !== undefined && param.max !== undefined
                ? gui.add(param.object, param.property, param.min, param.max, param.step ?? 0.01)
                : gui.add(param.object, param.property)

            if (param.label) item.name(param.label)

        }

    }

}
