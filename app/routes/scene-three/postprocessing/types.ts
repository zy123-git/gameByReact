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
    type?: 'color'
    min?: number
    max?: number
    step?: number
}

export interface ScreenEffect {
    color: any
    // 动画系统按 name 定位特效
    name?: string
    // 暴露给动画系统的可驱动值，key 由时间线引用
    uniforms?: Record<string, any>
    params?: EffectParam[]
    dispose(): void
}

export type EffectFactory = (ctx: EffectContext) => ScreenEffect
