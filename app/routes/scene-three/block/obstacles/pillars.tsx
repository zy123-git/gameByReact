import { useMemo } from "react"
import { CuboidCollider, CylinderCollider, RigidBody } from "@react-three/rapier"
import { floorGeometry, floorMaterial2, obstacleMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 石柱阵：4 根固定立柱随机排布，需绕行或跳跃通过
const PILLAR_HEIGHT = 0.9
const PILLAR_RADIUS = 0.24

export default function BlockPillars({ position = [0, 0, 0], cleared = false }: ObstacleProps) {
    const pillars = useMemo(() => {
        const spots: [number, number][] = [
            [-1.1, -1.0],
            [1.1, -1.0],
            [-1.1, 1.0],
            [1.1, 1.0],
        ]
        // 每根柱子在小范围内随机偏移，保证每次重开地形都不同
        return spots.map(([bx, bz]) => [
            bx + (Math.random() - 0.5) * 0.5,
            bz + (Math.random() - 0.5) * 0.5,
        ] as [number, number])
    }, [])

    return <group position={position}>
        <mesh geometry={floorGeometry} material={floorMaterial2} position={[0, -0.1, 0]} receiveShadow />
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />

        {!cleared && <RigidBody type="fixed" colliders={false} userData={{ kind: 'obstacle' }} restitution={0.2} friction={0}>
            {pillars.map(([x, z], index) => (
                <group key={index} position={[x, 0, z]}>
                    <mesh
                        material={obstacleMaterial}
                        position={[0, PILLAR_HEIGHT / 2, 0]}
                        castShadow
                    >
                        <cylinderGeometry args={[PILLAR_RADIUS, PILLAR_RADIUS, PILLAR_HEIGHT, 16]} />
                    </mesh>
                    <CylinderCollider
                        args={[PILLAR_HEIGHT / 2, PILLAR_RADIUS]}
                        position={[0, PILLAR_HEIGHT / 2, 0]}
                    />
                </group>
            ))}
        </RigidBody>}
    </group>
}
