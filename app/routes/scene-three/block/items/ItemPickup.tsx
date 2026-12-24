import { useCallback, useEffect, useId, useRef, useState } from "react"
import { useFrame } from "@react-three/fiber"
import { BallCollider, RigidBody } from "@react-three/rapier"
import * as THREE from "three"
import useGame from "../../stroe/useGame"
import { checkItemPickups, registerItem } from "./runtime"
import type { ItemType } from "./types"

// 四种道具各自拥有不同外观与配色，便于在赛道上一眼区分
const COLORS: Record<ItemType, { main: string; glow: string }> = {
    invincible: { main: '#fbbf24', glow: '#f59e0b' }, // 金色护盾
    speed: { main: '#22d3ee', glow: '#06b6d4' },      // 青色闪电箭头
    clear: { main: '#e879f9', glow: '#c026d3' },      // 紫红爆裂星
    life: { main: '#fb7185', glow: '#e11d48' },       // 红色爱心
}

function ItemShape({ type }: { type: ItemType }) {
    const { main, glow } = COLORS[type]
    const material = (
        <meshStandardMaterial
            color={main}
            emissive={glow}
            emissiveIntensity={1.2}
            metalness={0.25}
            roughness={0.2}
        />
    )

    if (type === 'invincible') {
        // 金色八面体核心 + 旋转护盾环
        return <group>
            <mesh castShadow>
                <octahedronGeometry args={[0.26, 0]} />
                {material}
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.38, 0.04, 10, 28]} />
                {material}
            </mesh>
        </group>
    }

    if (type === 'speed') {
        // 朝前加速的双锥箭头
        return <group rotation={[Math.PI / 2, 0, 0]}>
            <mesh position={[0, 0.12, 0]} castShadow>
                <coneGeometry args={[0.24, 0.42, 6]} />
                {material}
            </mesh>
            <mesh position={[0, -0.2, 0]} castShadow>
                <coneGeometry args={[0.18, 0.26, 6]} />
                {material}
            </mesh>
        </group>
    }

    if (type === 'clear') {
        // 紫红十二面体 + 交叉双环（冲击波）
        return <group>
            <mesh castShadow>
                <dodecahedronGeometry args={[0.25, 0]} />
                {material}
            </mesh>
            <mesh rotation={[0.5, 0.4, 0]}>
                <torusGeometry args={[0.37, 0.03, 8, 24]} />
                {material}
            </mesh>
            <mesh rotation={[-0.6, 0.9, 0]}>
                <torusGeometry args={[0.37, 0.03, 8, 24]} />
                {material}
            </mesh>
        </group>
    }

    // 红色爱心：两颗上球 + 倒锥
    return <group>
        <mesh position={[-0.12, 0.1, 0]} castShadow>
            <sphereGeometry args={[0.15, 16, 12]} />
            {material}
        </mesh>
        <mesh position={[0.12, 0.1, 0]} castShadow>
            <sphereGeometry args={[0.15, 16, 12]} />
            {material}
        </mesh>
        <mesh position={[0, -0.05, 0]} rotation={[0, 0, Math.PI]} castShadow>
            <coneGeometry args={[0.27, 0.36, 16]} />
            {material}
        </mesh>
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
                opacity={0.7}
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
