import * as THREE from "three/webgpu"
import { EXPOSURE } from "./config/rendering"

// WebGPURenderer 的创建与初始化集中在这里，Canvas 只负责挂载
export async function createRenderer(canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGPURenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
    })
    // HDR 高光滚降，避免直接裁剪成纯白；曝光只影响显示，不影响 bloom 阈值
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = EXPOSURE

    await renderer.init()

    if (import.meta.env.DEV) {
        // 动态导入：避免 SSR 阶段加载依赖 DOM 的调试面板
        const { Inspector } = await import("three/addons/inspector/Inspector.js")
        const inspector = new Inspector()

        // Inspector 会从 localStorage 恢复上次的面板展开状态，这里强制默认收起参数面板；
        // 右上角 FPS 胶囊按钮仍保留，用户点击可随时展开
        const profiler = (
            inspector as unknown as {
                profiler?: { panel?: HTMLElement; togglePanel?: () => void }
            }
        ).profiler
        if (profiler?.panel?.classList.contains("visible")) {
            profiler.togglePanel?.()
        }

        renderer.inspector = inspector
    }

    return renderer
}
