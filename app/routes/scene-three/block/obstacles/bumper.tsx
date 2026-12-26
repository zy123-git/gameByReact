import { CuboidCollider, CylinderCollider, RigidBody } from "@react-three/rapier"
import { CoefficientCombineRule } from "@dimforge/rapier3d-compat"
import { floorGeometry, floorMaterial2 } from "../assets"
import { bumperGlowMaterial, bumperMaterial, propIronMaterial } from "../../materials/special"
import type { ObstacleProps } from "./types"

// 弹跳柱地块：5 根小型弹跳柱组成弹珠台式阵列，小球高速进入时会连续碰撞再离开
type BumperSpec = {
    x: number
    z: number
    radius: number
}

const BUMPER_LAYOUT: readonly BumperSpec[] = [
    // 入口两侧：外移到 ±1.28 并加大到 0.26，使柱外缘(1.54)到墙面(2.0)净宽 0.46 < 小球直径 0.6，
    // 堵死贴墙绕行通道，同时保留 0.14 的安全余量防止高速下挤过
    { x: -1.28, z: -1.02, radius: 0.26 },
    { x: 1.28, z: -1.02, radius: 0.26 },
    // 中央主柱
    { x: 0, z: 0, radius: 0.25 },
    // 出口两侧
    { x: -1.28, z: 1.02, radius: 0.26 },
    { x: 1.28, z: 1.02, radius: 0.26 },
]

const BUMPER_HEIGHT = 0.5
const BASE_HEIGHT = 0.08
const CAP_HEIGHT = 0.06
const BAND_HEIGHT = BUMPER_HEIGHT - BASE_HEIGHT - CAP_HEIGHT
const GLOW_RING_HEIGHT = 0.016
const GLOW_RING_OFFSET = 0.004
const BUMPER_SEGMENTS = 10
const GLOW_RING_T = [0.32, 0.68]

// 弹力带是上窄下宽的圆台，细箍半径按高度贴合带面并略微外扩，避免重叠闪烁
function bandRadiusAt(y: number, radius: number) {
    const t = (y - BASE_HEIGHT) / BAND_HEIGHT
    return radius - 0.03 * t + GLOW_RING_OFFSET
}

function BumperPost({ x, z, radius }: BumperSpec) {
    const bandTopRadius = radius - 0.03
    const baseBottomRadius = radius + 0.015
    const capTopRadius = radius - 0.07
    const glowRings = GLOW_RING_T.map((t) => {
        const y = BASE_HEIGHT + BAND_HEIGHT * t
        return {
            y,
            radiusTop: bandRadiusAt(y + GLOW_RING_HEIGHT / 2, radius),
            radiusBottom: bandRadiusAt(y - GLOW_RING_HEIGHT / 2, radius),
        }
    })

    return <RigidBody
        type="fixed"
        colliders={false}
        position={[x, 0, z]}
        userData={{ kind: 'obstacle', obstacleType: 'bumper' }}
        // 用 Max 合并恢复系数，使小球撞弹跳柱的有效弹性为 1.0（其他物体仍为 0.2）
        restitution={1.0}
        restitutionCombineRule={CoefficientCombineRule.Max}
        friction={0}
    >
        <mesh material={propIronMaterial} position={[0, BASE_HEIGHT / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[radius, baseBottomRadius, BASE_HEIGHT, BUMPER_SEGMENTS]} />
        </mesh>
        <mesh material={bumperMaterial} position={[0, BASE_HEIGHT + BAND_HEIGHT / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[bandTopRadius, radius, BAND_HEIGHT, BUMPER_SEGMENTS]} />
        </mesh>
        {/* 两道细发光箍作为识别色，其余主体保持深色受光材质 */}
        {glowRings.map((ring, index) => (
            <mesh key={index} material={bumperGlowMaterial} position={[0, ring.y, 0]}>
                <cylinderGeometry args={[ring.radiusTop, ring.radiusBottom, GLOW_RING_HEIGHT, BUMPER_SEGMENTS, 1, true]} />
            </mesh>
        ))}
        <mesh material={propIronMaterial} position={[0, BUMPER_HEIGHT - CAP_HEIGHT / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[capTopRadius, bandTopRadius, CAP_HEIGHT, BUMPER_SEGMENTS]} />
        </mesh>
        <CylinderCollider
            args={[BUMPER_HEIGHT / 2, radius]}
            position={[0, BUMPER_HEIGHT / 2, 0]}
            restitution={1.0}
            restitutionCombineRule={CoefficientCombineRule.Max}
        />
    </RigidBody>
}

export default function BlockBumper({ position = [0, 0, 0], cleared = false }: ObstacleProps) {
    return <group position={position}>
        <mesh geometry={floorGeometry} material={floorMaterial2} position={[0, -0.1, 0]} receiveShadow />
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />

        {/* 每根柱子独立刚体，主动弹开逻辑在 player/basicPlayer.tsx 的碰撞回调里按速度施加 */}
        {!cleared && BUMPER_LAYOUT.map((bumper) => (
            <BumperPost key={`${bumper.x}-${bumper.z}`} {...bumper} />
        ))}
    </group>
}
