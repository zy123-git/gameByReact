import { useEffect, useMemo, useRef } from "react"
import { useFrame, useThree } from "@react-three/fiber"
import * as THREE from "three/webgpu"
import { pass } from "three/tsl"

import { buildChain } from "./chain"
import { registerInspector } from "./debug/registerInspector"
import { createDirector } from "../animation/director"
import useGame from "../stroe/useGame"
import { RENDER_PROFILES, useRenderTier } from "../config/renderBudget"

export default function PostFX(){

    const gl = useThree((state)=>state.gl)
    const scene = useThree((state)=>state.scene)
    const camera = useThree((state)=>state.camera) as THREE.PerspectiveCamera

    const tier = useRenderTier()
    const profile = RENDER_PROFILES[tier]
    const dofEnabled = profile.dof

    const { pipeline, scenePass, effects } = useMemo(()=>{

        const pipeline = new THREE.RenderPipeline(gl as any)

        // 场景先画到 HalfFloat RT，同时得到颜色和 viewZ
        const scenePass = pass(scene, camera)
        const viewZ: any = scenePass.getViewZNode()

        // 场景色 → 特效链（降级档位跳过 DoF）
        const chain = buildChain({
            scenePass,
            sceneColor: scenePass.getTextureNode('output'),
            viewZ,
            camera,
            gl,
        }, { dof: dofEnabled })

        pipeline.outputNode = chain.color

        return { pipeline, scenePass, effects: chain.effects }

    },[gl, scene, camera, dofEnabled])

    // 业务事件 → 动画编排
    useEffect(()=>{
        // 在这里创建而不是 useMemo：Fast Refresh 会让 effect 重新执行，
        // 每次都能拿到当前模块的导演实例，不会遗留已销毁的旧对象
        const director = createDirector(effects)

        const unsubscribePhase = useGame.subscribe(
            (state)=>state.phase,
            (phase)=>{
                if (phase === 'ended') director.play('gameEnd')
                else if (phase === 'ready') director.play('reset')
            }
        )
        const unsubscribeHit = useGame.subscribe(
            (state)=>state.hitSeq,
            ()=>director.play('crackHit')
        )
        return ()=>{
            unsubscribePhase()
            unsubscribeHit()
            director.dispose()
        }
    },[effects])

    useEffect(()=>()=>{
        effects.forEach((effect)=>effect.dispose())
        scenePass.dispose()
        pipeline.dispose()
    },[pipeline, scenePass, effects])

    // 开发环境注册调试面板（按 Inspector 实例去重，重挂载后会注册到新实例）
    useEffect(()=>{
        registerInspector(gl, effects)
    },[gl, effects])

    // 帧率上限与页面隐藏时跳过绘制：手势开启后为识别/预览让出 GPU
    const maxFpsRef = useRef(profile.maxFps)
    maxFpsRef.current = profile.maxFps
    const lastRenderRef = useRef(0)

    // priority > 0 会关闭 R3F 默认渲染：后处理管线接管全部绘制
    useFrame(()=>{
        if (typeof document !== "undefined" && document.hidden) return
        const maxFps = maxFpsRef.current
        if (maxFps > 0) {
            const now = performance.now()
            if (now - lastRenderRef.current < 1000 / maxFps - 2) return
            lastRenderRef.current = now
        }
        pipeline.render()
    }, 1)

    return null

}
