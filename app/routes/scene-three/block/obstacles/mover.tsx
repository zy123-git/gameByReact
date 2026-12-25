import { useEffect, useRef, useState } from "react"
import { useFrame } from "@react-three/fiber"
import { CuboidCollider, RigidBody } from "@react-three/rapier"
import type { RapierRigidBody } from "@react-three/rapier"
import { HAZARD_GAP, HAZARD_SCALE, HAZARD_THICKNESS, boxGeometry, createHazardStripGeometry, floorGeometry, floorMaterial2, hazardMaterial, obstacleMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 往复滑块：沿 x 轴来回移动的巨大石块，需要看准时机通过
const BLOCK_SIZE: [number, number, number] = [1.1, 0.75, 0.9]
const MOVER_HAZARD_GEOMETRY = createHazardStripGeometry(
    'x',
    BLOCK_SIZE[0] * HAZARD_SCALE,
    BLOCK_SIZE[2] * HAZARD_SCALE,
    HAZARD_THICKNESS,
)

export default function BlockMover({ position = [0, 0, 0], cleared = false }: ObstacleProps) {
    const obstacle = useRef<RapierRigidBody>(null)
    const [speed] = useState(() => (Math.random() * 0.5 + 0.6) * (Math.random() > 0.5 ? 1 : -1))
    const [timeOffset] = useState(() => Math.random() * Math.PI * 2)

    useEffect(() => () => { obstacle.current = null }, [])

    useFrame((state) => {
        if (cleared) return
        const rigidBody = obstacle.current
        if (!rigidBody) return
        // 摆幅收窄，保证滑块到达最远端时两侧仍有可通行的缝隙，不会把赛道完全堵死
        const x = Math.sin(state.clock.elapsedTime * speed + timeOffset) * 0.7
        rigidBody.setNextKinematicTranslation({
            x: position[0] + x,
            y: position[1] + BLOCK_SIZE[1] / 2,
            z: position[2],
        })
    })

    return <group position={position}>
        <mesh geometry={floorGeometry} material={floorMaterial2} position={[0, -0.1, 0]} receiveShadow />
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />

        {!cleared && <RigidBody
            ref={obstacle}
            type="kinematicPosition"
            colliders={false}
            userData={{ kind: 'obstacle' }}
            position={[0, BLOCK_SIZE[1] / 2, 0]}
            restitution={0.2}
            friction={0}
        >
            <mesh geometry={boxGeometry} scale={BLOCK_SIZE} material={obstacleMaterial} castShadow receiveShadow />
            <CuboidCollider args={[BLOCK_SIZE[0] / 2, BLOCK_SIZE[1] / 2, BLOCK_SIZE[2] / 2]} />
            {/* 顶部警示板：悬空贴在本体顶面上方并内缩，避免与本体侧面/顶面重叠 */}
            <mesh
                geometry={MOVER_HAZARD_GEOMETRY}
                material={hazardMaterial}
                position={[0, BLOCK_SIZE[1] / 2 + HAZARD_GAP + HAZARD_THICKNESS / 2, 0]}
                receiveShadow
            />
        </RigidBody>}
    </group>
}
