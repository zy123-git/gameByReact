import { Canvas } from '@react-three/fiber'
import type { ReactNode } from 'react'

import { createRenderer } from '../renderer'
import PostFX from '../postprocessing/PostFX'
import { cameraConfig } from './config'
import { RENDER_PROFILES, useRenderTier } from '../config/renderBudget'

// Canvas 的唯一初始化入口：渲染器、相机、后期处理都在这里挂载
export default function GameCanvas({ children }: { children?: ReactNode }) {
    const tier = useRenderTier()
    const profile = RENDER_PROFILES[tier]
    // 不超过设备原生 DPR，避免低分屏被强行超采样
    const nativeDpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
    const dpr = Math.min(nativeDpr, profile.dpr)

    return (
        <Canvas
            shadows
            dpr={dpr}
            gl={({ canvas }) => createRenderer(canvas as HTMLCanvasElement)}
            camera={cameraConfig}
        >
            {children}
            <PostFX />
        </Canvas>
    )
}
