import { useCallback, useEffect, useId, useRef, useState } from "react"
import { useFrame } from "@react-three/fiber"
import { BallCollider, RigidBody } from "@react-three/rapier"
import * as THREE from "three"
import useGame from "../../stroe/useGame"
import { checkItemPickups, registerItem } from "./runtime"
import type { ItemType } from "./types"
import {
    clearGemMaterial,
    invincibleGemMaterial,
    lifeGemMaterial,
    propBronzeMaterial,
    propIronMaterial,
    propStoneMaterial,
    speedGemMaterial,
} from "../../materials/special"

// 四种道具各自拥有不同外观与配色，便于在赛道上一眼区分
const COLORS: Record<ItemType, { main: string; glow: string }> = {
    invincible: { main: '#fbbf24', glow: '#f59e0b' }, // 金色护盾
    speed: { main: '#22d3ee', glow: '#06b6d4' },      // 青色闪电箭头
    clear: { main: '#e879f9', glow: '#c026d3' },      // 紫红爆裂星
    life: { main: '#fb7185', glow: '#e11d48' },       // 红色爱心
}

// 共享几何体：低边数、带切面，避免每个道具实例重复创建
const invincibleCoreGeometry = new THREE.OctahedronGeometry(0.23, 0)
const invincibleRingGeometry = new THREE.TorusGeometry(0.33, 0.055, 6, 8)
const speedBaseGeometry = new THREE.CylinderGeometry(0.14, 0.21, 0.1, 8)
const clearCoreGeometry = new THREE.BoxGeometry(0.3, 0.3, 0.3)
const clearShardGeometry = new THREE.TetrahedronGeometry(0.14, 0)

const heartShape = new THREE.Shape()
heartShape.moveTo(0, -0.23)
heartShape.bezierCurveTo(-0.06, -0.17, -0.28, -0.03, -0.28, 0.1)
heartShape.bezierCurveTo(-0.28, 0.23, -0.1, 0.27, 0, 0.15)
heartShape.bezierCurveTo(0.1, 0.27, 0.28, 0.23, 0.28, 0.1)
heartShape.bezierCurveTo(0.28, -0.03, 0.06, -0.17, 0, -0.23)
const heartGeometry = new THREE.ExtrudeGeometry(heartShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.03,
    bevelSegments: 1,
    curveSegments: 4,
})
heartGeometry.translate(0, 0, -0.07)

const boltShape = new THREE.Shape()
boltShape.moveTo(0.1, 0.32)
boltShape.lineTo(-0.2, 0.0)
boltShape.lineTo(-0.03, 0.0)
boltShape.lineTo(-0.12, -0.32)
boltShape.lineTo(0.2, 0.02)
boltShape.lineTo(0.03, 0.02)
boltShape.closePath()
const boltGeometry = new THREE.ExtrudeGeometry(boltShape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 1,
    curveSegments: 1,
})
boltGeometry.translate(0, 0, -0.05)

const CLEAR_SHARDS: {
    position: [number, number, number]
    rotation: [number, number, number]
    scale: number
}[] = [
    { position: [0.27, 0.16, 0.02], rotation: [0.3, 0.4, 0.2], scale: 1.05 },
    { position: [-0.26, 0.14, 0.06], rotation: [0.2, 1.1, -0.3], scale: 0.9 },
    { position: [0.15, -0.22, 0.12], rotation: [0.8, 0.2, 0.5], scale: 0.8 },
    { position: [-0.18, -0.19, -0.1], rotation: [0.5, 0.9, -0.4], scale: 0.95 },
]

function ItemShape({ type }: { type: ItemType }) {
    if (type === 'invincible') {
        // 金色菱形护符核心 + 旧青铜低模护盾环
        return <group>
            <mesh
                geometry={invincibleCoreGeometry}
                material={invincibleGemMaterial}
                castShadow
                receiveShadow
            />
            <mesh
                geometry={invincibleRingGeometry}
                material={propBronzeMaterial}
                rotation={[Math.PI / 2, 0, 0]}
                castShadow
                receiveShadow
            />
        </group>
    }

    if (type === 'speed') {
        // 青色闪电晶体 + 旧铁低模托座
        return <group>
            <mesh
                geometry={speedBaseGeometry}
                material={propIronMaterial}
                position={[0, -0.28, 0]}
                castShadow
                receiveShadow
            />
            <mesh
                geometry={boltGeometry}
                material={speedGemMaterial}
                position={[0, 0.02, 0]}
                scale={[0.85, 0.85, 0.85]}
                castShadow
                receiveShadow
            />
        </group>
    }

    if (type === 'clear') {
        // 深色石质方块 + 四散紫红晶簇：表现“击碎障碍”
        return <group>
            <mesh
                geometry={clearCoreGeometry}
                material={propStoneMaterial}
                rotation={[0.2, 0.35, -0.15]}
                castShadow
                receiveShadow
            />
            {CLEAR_SHARDS.map((shard, index) => (
                <mesh
                    key={index}
                    geometry={clearShardGeometry}
                    material={clearGemMaterial}
                    position={shard.position}
                    rotation={shard.rotation}
                    scale={shard.scale}
                    castShadow
                    receiveShadow
                />
            ))}
        </group>
    }

    // 回血：旧青铜边框 + 低多边形红色晶体爱心
    return <group>
        <mesh
            geometry={heartGeometry}
            material={propBronzeMaterial}
            scale={[1.04, 1.04, 0.72]}
            castShadow
            receiveShadow
        />
        <mesh
            geometry={heartGeometry}
            material={lifeGemMaterial}
            scale={[0.84, 0.84, 1]}
            position={[0, 0, 0.02]}
            castShadow
            receiveShadow
        />
    </group>
}

export default function ItemPickup({ type, position }: { type: ItemType; position: [number, number, number] }) {
    const id = useId()
    const group = useRef<THREE.Group>(null)
    const collectedRef = useRef(false)
    const [collected, setCollected] = useState(false)

    useFrame((state, delta) => {
        const g = group.current
        if (!g) return
        g.rotation.y += delta * 1.6
        g.position.y = Math.sin(state.clock.elapsedTime * 2.5 + position[2]) * 0.1
    })

    const handlePickup = useCallback(() => {
        if (collectedRef.current) return
        const game = useGame.getState()
        if (game.phase !== 'playing') return
        if (game.collectItem(type)) {
            collectedRef.current = true
            setCollected(true)
        }
    }, [type])

    // 注册到距离判定表；拾取/已拾取后注销，避免重复触发
    useEffect(() => {
        if (collected) return
        return registerItem({ id, type, position, onPickup: handlePickup })
    }, [collected, id, type, position, handlePickup])

    if (collected) return null

    return <group position={position}>
        {/* 光环抬高到地板顶面之上，并关闭深度写入，避免与地板共面产生 z-fighting 闪烁 */}
        <mesh position={[0, -0.46, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.26, 0.38, 24]} />
            <meshBasicMaterial
                color={COLORS[type].main}
                transparent
                opacity={0.55}
                side={THREE.DoubleSide}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-2}
                polygonOffsetUnits={-2}
            />
        </mesh>
        <group ref={group} scale={0.85}>
            <ItemShape type={type} />
        </group>
        <RigidBody type="fixed" colliders={false} userData={{ kind: 'item', itemType: type }}>
            <BallCollider
                args={[0.5]}
                sensor
                onIntersectionEnter={handlePickup}
                position={[0, 0, 0]}
            />
        </RigidBody>
    </group>
}
