import * as THREE from "three"
import { useEffect, useMemo, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useGLTF } from "@react-three/drei"
import { CuboidCollider, RapierRigidBody, RigidBody } from "@react-three/rapier"
import type { ObstacleProps } from "./types"
import slopeUrl from "~/assets/models/obstacles/slope.glb?url"
import { floorGeometry, floorMaterial2, obstacleMaterial } from "../assets"
import { useFrame } from "@react-three/fiber"

// 通用“模型障碍物”骨架：默认加载斜坡模型 slope.glb，也可通过 url 换成其他模型。
// 新增模型障碍物的推荐流程：
// 1. 模型放到 app/assets/models/obstacles/<name>/<name>.glb
// 2. 新建 obstacles/<name>.tsx 包装本组件并传入模型地址
// 3. 在 obstacles/index.ts 的 OBSTACLES 里注册
//
// 运动类模型障碍物（旋转/平移）在包装组件内用 useFrame + setNextKinematicTranslation 驱动，
// 不要用父级 group 直接改位置，否则物理体会和视觉错位。

export interface ModelObstacleProps extends ObstacleProps {
    // 通过 import xxx from '...glb?url' 得到的带 hash 的地址；不传则使用默认的斜坡模型
    url?: string
    scale?: number | [number, number, number]
    // 静态凸模型用 hull；复杂静态场景才用 trimesh；需要自定义碰撞时传 false 并自行放 collider
    colliders?: 'hull' | 'trimesh' | 'cuboid' | false
    castShadow?: boolean
    children?: ReactNode
}

export default function ModelObstacle({
    position = [0, 0, 0],
    url = slopeUrl,
    scale = 0.6,
    colliders = 'hull',
    castShadow = true,
    children,
}: ModelObstacleProps) {
    // 在组件内预热默认模型，避免 SSR 阶段就发起资源请求
    useGLTF.preload(slopeUrl)

    const { scene } = useGLTF(url)
    const obstacle = useRef<RapierRigidBody>(null)
    const [speed] = useState(() => (Math.random() + 0.2) * (Math.random() > 0.5 ? 1 : -1))
    const [timeOffset] = useState(() => Math.random() * Math.PI * 2)

    useEffect(() => () => { obstacle.current = null }, [])

    useFrame((state) => {
        const rigidBody = obstacle.current
        if (!rigidBody) return

        const time = state.clock.elapsedTime * speed
        const x = Math.sin(time + timeOffset) * 0.1
        rigidBody.setNextKinematicTranslation({ x: position[0] + x, y: position[1], z: position[2] })
    })

    // useGLTF 返回的是全局缓存对象，每个实例必须克隆，否则多个障碍物会互相串扰
    const model = useMemo(() => {
        const cloned = scene.clone(true)
        cloned.traverse((obj) => {
            const mesh = obj as THREE.Mesh
            if (mesh.isMesh) mesh.material = obstacleMaterial
        })
        return cloned
    }, [scene])

    // 阴影等改动放 effect，避免每次渲染重复执行；克隆体默认共享 geometry/material
    useEffect(() => {
        model.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) obj.castShadow = castShadow
        })
    }, [model, castShadow])

    return<group position={position}>
            <mesh
                geometry={floorGeometry}
                material={floorMaterial2}
                position={[0, -0.1, 0]}
                receiveShadow={true}
            >
            </mesh>
            <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />
            {/* 斜坡属于地形而非障碍物：不扣血，也不被「清除障碍」道具移除 */}
            <RigidBody
                ref={obstacle}
                type="kinematicPosition"
                userData={{ kind: 'ramp' }}
                colliders={colliders}
                restitution={0.2}
                friction={0}
                rotation={[0, Math.PI / 2, 0]}
            >
                <primitive object={model} scale={scale}/>
                {children}
            </RigidBody>
        </group>
}
