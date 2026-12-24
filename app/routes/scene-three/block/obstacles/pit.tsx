import { CuboidCollider } from "@react-three/rapier"
import { boxGeometry, floorMaterial2, hazardMaterial, pitMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 中央方坑：四周留 1.2 宽边条，中间 1.6×1.6 真实挖空。
// 坑底与坑壁不设碰撞体，球会真实坠入坑内；玩家层检测到下坠后直接判定失败。
const HALF = 2
const PIT_HALF = 0.8
const RIM = HALF - PIT_HALF
const RIM_CENTER = (HALF + PIT_HALF) / 2

export default function BlockPit({ position = [0, 0, 0] }: ObstacleProps) {
    return <group position={position}>
        {/* 四周边缘地板 */}
        <mesh geometry={boxGeometry} scale={[4, 0.2, RIM]} material={floorMaterial2} position={[0, -0.1, RIM_CENTER]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[4, 0.2, RIM]} material={floorMaterial2} position={[0, -0.1, -RIM_CENTER]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[RIM, 0.2, PIT_HALF * 2]} material={floorMaterial2} position={[RIM_CENTER, -0.1, 0]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[RIM, 0.2, PIT_HALF * 2]} material={floorMaterial2} position={[-RIM_CENTER, -0.1, 0]} receiveShadow />

        {/* 坑底深色视觉（位于深处，仅作视觉参考，无碰撞体）与坑口警示条 */}
        <mesh geometry={boxGeometry} scale={[PIT_HALF * 2, 0.1, PIT_HALF * 2]} material={pitMaterial} position={[0, -3, 0]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[PIT_HALF * 2, 0.04, 0.08]} material={hazardMaterial} position={[0, 0.02, PIT_HALF]} />
        <mesh geometry={boxGeometry} scale={[PIT_HALF * 2, 0.04, 0.08]} material={hazardMaterial} position={[0, 0.02, -PIT_HALF]} />
        <mesh geometry={boxGeometry} scale={[0.08, 0.04, PIT_HALF * 2]} material={hazardMaterial} position={[PIT_HALF, 0.02, 0]} />
        <mesh geometry={boxGeometry} scale={[0.08, 0.04, PIT_HALF * 2]} material={hazardMaterial} position={[-PIT_HALF, 0.02, 0]} />

        {/* 仅四周边缘提供碰撞，坑口完全挖空 */}
        <CuboidCollider args={[2, 0.1, RIM / 2]} position={[0, -0.1, RIM_CENTER]} friction={1} restitution={0.2} />
        <CuboidCollider args={[2, 0.1, RIM / 2]} position={[0, -0.1, -RIM_CENTER]} friction={1} restitution={0.2} />
        <CuboidCollider args={[RIM / 2, 0.1, PIT_HALF]} position={[RIM_CENTER, -0.1, 0]} friction={1} restitution={0.2} />
        <CuboidCollider args={[RIM / 2, 0.1, PIT_HALF]} position={[-RIM_CENTER, -0.1, 0]} friction={1} restitution={0.2} />
    </group>
}
