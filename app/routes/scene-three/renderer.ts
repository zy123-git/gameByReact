import * as THREE from "three/webgpu"

// WebGPURenderer 的创建与初始化集中在这里，Canvas 只负责挂载
export async function createRenderer(canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGPURenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
    })
    await renderer.init()

    if (import.meta.env.DEV) {
        // 动态导入：避免 SSR 阶段加载依赖 DOM 的调试面板
        const { Inspector } = await import("three/addons/inspector/Inspector.js")
        renderer.inspector = new Inspector()
    }

    return renderer
}
