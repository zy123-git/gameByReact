import { CuboidCollider, CylinderCollider, RigidBody } from "@react-three/rapier"
import { bumperMaterial, floorGeometry, floorMaterial2 } from "../assets"
import type { ObstacleProps } from "./types"

// 弹跳柱：中央高弹性立柱，撞上会被弹开，两侧留有通行空间
const BUMPER_HEIGHT = 0.8
const BUMPER_RADIUS = 0.45

export default function BlockBumper({ position = [0, 0, 0], cleared = false }: ObstacleProps) {
    return <group position={position}>
        <mesh geometry={floorGeometry} material={floorMaterial2} position={[0, -0.1, 0]} receiveShadow />
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />

        {!cleared && <RigidBody
            type="fixed"
            colliders={false}
            userData={{ kind: 'obstacle' }}
            restitution={1.0}
            friction={0}
        >
            <mesh material={bumperMaterial} position={[0, BUMPER_HEIGHT / 2, 0]} castShadow>
                <cylinderGeometry args={[BUMPER_RADIUS, BUMPER_RADIUS, BUMPER_HEIGHT, 24]} />
            </mesh>
            <CylinderCollider
                args={[BUMPER_HEIGHT / 2, BUMPER_RADIUS]}
                position={[0, BUMPER_HEIGHT / 2, 0]}
                restitution={1.0}
            />
        </RigidBody>}
    </group>
}
