import { Canvas } from '@react-three/fiber'
import type { ReactNode } from 'react'

import { createRenderer } from '../renderer'
import PostFX from '../postprocessing/PostFX'
import { cameraConfig } from './config'

// Canvas 的唯一初始化入口：渲染器、相机、后期处理都在这里挂载
export default function GameCanvas({ children }: { children?: ReactNode }) {
    return (
        <Canvas
            shadows
            gl={({ canvas }) => createRenderer(canvas as HTMLCanvasElement)}
            camera={cameraConfig}
        >
            {children}
            <PostFX />
        </Canvas>
    )
}
