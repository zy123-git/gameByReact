import { CuboidCollider, RigidBody } from "@react-three/rapier"
import { HAZARD_GAP, HAZARD_SCALE, HAZARD_THICKNESS, boxGeometry, createHazardStripGeometry, floorGeometry, floorMaterial2, hazardMaterial, obstacleMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 低矮横栏：贴地横杆，可起跳越过，两侧也留出略大于球直径的绕行空间
const BAR_WIDTH = 2.4
const BAR_HEIGHT = 0.35
const BAR_DEPTH = 0.3
const BAR_HAZARD_GEOMETRY = createHazardStripGeometry(
    'x',
    BAR_WIDTH * HAZARD_SCALE,
    BAR_DEPTH * HAZARD_SCALE,
    HAZARD_THICKNESS,
)

export default function BlockLowBar({ position = [0, 0, 0], cleared = false }: ObstacleProps) {
    return <group position={position}>
        <mesh geometry={floorGeometry} material={floorMaterial2} position={[0, -0.1, 0]} receiveShadow />
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />

        {!cleared && <RigidBody
            type="fixed"
            colliders={false}
            userData={{ kind: 'obstacle' }}
            position={[0, BAR_HEIGHT / 2, 0]}
            restitution={0.2}
            friction={0}
        >
            <mesh geometry={boxGeometry} scale={[BAR_WIDTH, BAR_HEIGHT, BAR_DEPTH]} material={obstacleMaterial} castShadow receiveShadow />
            <CuboidCollider args={[BAR_WIDTH / 2, BAR_HEIGHT / 2, BAR_DEPTH / 2]} />
            {/* 顶部警示板：悬空贴在本体顶面上方并内缩，避免与本体侧面/顶面重叠 */}
            <mesh
                geometry={BAR_HAZARD_GEOMETRY}
                material={hazardMaterial}
                position={[0, BAR_HEIGHT / 2 + HAZARD_GAP + HAZARD_THICKNESS / 2, 0]}
                receiveShadow
            />
        </RigidBody>}
    </group>
}
