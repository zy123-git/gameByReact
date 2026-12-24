import { CuboidCollider } from "@react-three/rapier"
import { boxGeometry, floorMaterial2, hazardMaterial, pitMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 断桥窄道：左右各留 0.8 宽通道，中间 2.4 宽深槽（真实挖空，掉入直接失败）。
// 贴边通过，或起跳越过中间断口。
const HALF = 2
const SIDE_WIDTH = 0.8
const SIDE_CENTER = HALF - SIDE_WIDTH / 2   // 1.6
const GAP_HALF = HALF - SIDE_WIDTH          // 1.2

export default function BlockGap({ position = [0, 0, 0] }: ObstacleProps) {
    return <group position={position}>
        {/* 左右窄道 */}
        <mesh geometry={boxGeometry} scale={[SIDE_WIDTH, 0.2, 4]} material={floorMaterial2} position={[SIDE_CENTER, -0.1, 0]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[SIDE_WIDTH, 0.2, 4]} material={floorMaterial2} position={[-SIDE_CENTER, -0.1, 0]} receiveShadow />
        {/* 深槽底部视觉 + 边缘警示条 */}
        <mesh geometry={boxGeometry} scale={[GAP_HALF * 2, 0.1, 4]} material={pitMaterial} position={[0, -3, 0]} receiveShadow />
        <mesh geometry={boxGeometry} scale={[0.08, 0.04, 4]} material={hazardMaterial} position={[GAP_HALF, 0.02, 0]} />
        <mesh geometry={boxGeometry} scale={[0.08, 0.04, 4]} material={hazardMaterial} position={[-GAP_HALF, 0.02, 0]} />

        {/* 仅两侧窄道提供碰撞，中间断口完全挖空 */}
        <CuboidCollider args={[SIDE_WIDTH / 2, 0.1, 2]} position={[SIDE_CENTER, -0.1, 0]} friction={1} restitution={0.2} />
        <CuboidCollider args={[SIDE_WIDTH / 2, 0.1, 2]} position={[-SIDE_CENTER, -0.1, 0]} friction={1} restitution={0.2} />
    </group>
}
