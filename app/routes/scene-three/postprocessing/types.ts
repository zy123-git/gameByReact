import type * as THREE from "three/webgpu"

// 每个特效工厂拿到的上下文；sceneColor 是上一环的输出
export interface EffectContext {
    scenePass: any
    sceneColor: any
    viewZ: any
    camera: THREE.PerspectiveCamera
    gl: any
}

// 调试面板中的一项；group 决定它挂在哪个分组下
export interface EffectParam {
    group: string
    property: string
    object: any
    label?: string
    min?: number
    max?: number
    step?: number
}

export interface ScreenEffect {
    color: any
    params?: EffectParam[]
    dispose(): void
}

export type EffectFactory = (ctx: EffectContext) => ScreenEffect
