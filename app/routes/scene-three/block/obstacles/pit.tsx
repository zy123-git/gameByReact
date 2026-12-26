import { CuboidCollider } from "@react-three/rapier"
import { HAZARD_GAP, HAZARD_THICKNESS, boxGeometry, createHazardStripGeometry, floorMaterial2, hazardMaterial, pitMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 中央方坑：四周留 1.2 宽边条，中间 1.6×1.6 真实挖空。
// 坑底与坑壁不设碰撞体，球会真实坠入坑内；玩家层检测到下坠后直接判定失败。
const HALF = 2
const PIT_HALF = 0.8
const RIM = HALF - PIT_HALF
const RIM_CENTER = (HALF + PIT_HALF) / 2
const HAZARD_WIDTH = 0.08
const HAZARD_Y = HAZARD_GAP + HAZARD_THICKNESS / 2
const PIT_HAZARD_X = createHazardStripGeometry('x', PIT_HALF * 2, HAZARD_WIDTH, HAZARD_THICKNESS)
// 纵向条缩短一个警示条宽度，刚好抵到横向条内边缘，避免四角顶面重叠产生 z-fighting
const PIT_HAZARD_Z = createHazardStripGeometry('z', PIT_HALF * 2 - HAZARD_WIDTH, HAZARD_WIDTH, HAZARD_THICKNESS)

export default function BlockPit({ position = [0, 0, 0] }: ObstacleProps) {
    return <group position={position}>
        {/* 四周边缘地板 */}
        <mesh geometry={boxGeometry} scale={[4, 0.2, RIM]} material={floorMaterial2} position={[0, -0.1, RIM_CENTER]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[4, 0.2, RIM]} material={floorMaterial2} position={[0, -0.1, -RIM_CENTER]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[RIM, 0.2, PIT_HALF * 2]} material={floorMaterial2} position={[RIM_CENTER, -0.1, 0]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[RIM, 0.2, PIT_HALF * 2]} material={floorMaterial2} position={[-RIM_CENTER, -0.1, 0]} receiveShadow />

        {/* 坑底深色视觉（位于深处，仅作视觉参考，无碰撞体）与坑口警示条 */}
        <mesh geometry={boxGeometry} scale={[PIT_HALF * 2, 0.1, PIT_HALF * 2]} material={pitMaterial} position={[0, -3, 0]} receiveShadow />
        <mesh geometry={PIT_HAZARD_X} material={hazardMaterial} position={[0, HAZARD_Y, PIT_HALF]} receiveShadow />
        <mesh geometry={PIT_HAZARD_X} material={hazardMaterial} position={[0, HAZARD_Y, -PIT_HALF]} receiveShadow />
        <mesh geometry={PIT_HAZARD_Z} material={hazardMaterial} position={[PIT_HALF, HAZARD_Y, 0]} receiveShadow />
        <mesh geometry={PIT_HAZARD_Z} material={hazardMaterial} position={[-PIT_HALF, HAZARD_Y, 0]} receiveShadow />

        {/* 仅四周边缘提供碰撞，坑口完全挖空 */}
        <CuboidCollider args={[2, 0.1, RIM / 2]} position={[0, -0.1, RIM_CENTER]} friction={1} restitution={0.2} />
        <CuboidCollider args={[2, 0.1, RIM / 2]} position={[0, -0.1, -RIM_CENTER]} friction={1} restitution={0.2} />
        <CuboidCollider args={[RIM / 2, 0.1, PIT_HALF]} position={[RIM_CENTER, -0.1, 0]} friction={1} restitution={0.2} />
        <CuboidCollider args={[RIM / 2, 0.1, PIT_HALF]} position={[-RIM_CENTER, -0.1, 0]} friction={1} restitution={0.2} />
    </group>
}
