import { useEffect, useMemo, useRef } from "react"
import { useFrame, useThree } from "@react-three/fiber"
import * as THREE from "three/webgpu"
import { pass } from "three/tsl"

import { buildChain } from "./chain"
import { createTextOverlay } from "./text/textOverlay"
import { registerInspector } from "./debug/registerInspector"

export default function PostFX(){

    const gl = useThree((state)=>state.gl)
    const scene = useThree((state)=>state.scene)
    const camera = useThree((state)=>state.camera) as THREE.PerspectiveCamera

    const { pipeline, scenePass, effects, overlay } = useMemo(()=>{

        const pipeline = new THREE.RenderPipeline(gl as any)

        // 场景先画到 HalfFloat RT，同时得到颜色和 viewZ
        const scenePass = pass(scene, camera)
        const viewZ: any = scenePass.getViewZNode()

        // 场景色 → 特效链 → 文字叠加
        const chain = buildChain({
            scenePass,
            sceneColor: scenePass.getTextureNode('output'),
            viewZ,
            camera,
            gl,
        })
        const overlay = createTextOverlay({ gl, scene, camera, color: chain.color, viewZ })

        pipeline.outputNode = overlay.color

        return { pipeline, scenePass, effects: chain.effects, overlay }

    },[gl, scene, camera])

    useEffect(()=>()=>{
        effects.forEach((effect)=>effect.dispose())
        overlay.dispose()
        scenePass.dispose()
        pipeline.dispose()
    },[pipeline, scenePass, effects, overlay])

    // 开发环境注册调试面板，只执行一次，避免严格模式重复创建分组
    const guiCreated = useRef(false)
    useEffect(()=>{
        if (guiCreated.current) return
        registerInspector(gl, effects)
        guiCreated.current = true
    },[gl, effects])

    // priority > 0 会关闭 R3F 默认渲染：先画文字层，再走后处理管线
    useFrame(()=>{
        overlay.render()
        pipeline.render()
    }, 1)

    return null

}
