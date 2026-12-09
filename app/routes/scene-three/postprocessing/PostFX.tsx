import { useEffect, useMemo } from "react"
import { useFrame, useThree } from "@react-three/fiber"
import * as THREE from "three/webgpu"
import { pass } from "three/tsl"

import { buildChain } from "./chain"
import { createTextOverlay } from "./text/textOverlay"
import { registerInspector } from "./debug/registerInspector"
import { createDirector } from "../animation/director"
import useGame from "../stroe/useGame"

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
        overlay.dispose()
        scenePass.dispose()
        pipeline.dispose()
    },[pipeline, scenePass, effects, overlay])

    // 开发环境注册调试面板（按 Inspector 实例去重，重挂载后会注册到新实例）
    useEffect(()=>{
        registerInspector(gl, effects)
    },[gl, effects])

    // priority > 0 会关闭 R3F 默认渲染：先画文字层，再走后处理管线
    useFrame(()=>{
        overlay.render()
        pipeline.render()
    }, 1)

    return null

}
