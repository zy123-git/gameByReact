import type { ComponentType } from "react"
import type { ObstacleProps } from "../obstacles/types"
import BlockAxe from "../obstacles/axe"
import BlockBumper from "../obstacles/bumper"
import BlockGap from "../obstacles/gap"
import BlockLimo from "../obstacles/limo"
import BlockLowBar from "../obstacles/lowBar"
import BlockMover from "../obstacles/mover"
import BlockPillars from "../obstacles/pillars"
import BlockPit from "../obstacles/pit"
import BlockSpinner from "../obstacles/spinner"
import BoostTile from "../buffs/boostTile"

// 道具外观最大半径约 0.38，拾取传感器半径 0.5；
// 统一留出 0.55 的安全间隙，保证视觉和传感器都不与障碍物相交。
const ITEM_SAFE_CLEARANCE = 0.55
// 候选点相对地块中心的偏移范围：避开左右空气墙和相邻地块
const SPAWN_BOUNDS = { x: 1.5, z: 1.3 }
const MAX_SAMPLE_ATTEMPTS = 48

type SpawnExclusion =
    | { type: 'circle'; x: number; z: number; radius: number }
    | { type: 'rect'; x: number; z: number; halfX: number; halfZ: number }

const circle = (x: number, z: number, radius: number): SpawnExclusion => ({
    type: 'circle', x, z, radius,
})

const rect = (x: number, z: number, halfX: number, halfZ: number): SpawnExclusion => ({
    type: 'rect', x, z, halfX, halfZ,
})

// 每种地块声明自身不可生成道具的局部区域（包含运动扫掠范围）。
// 未登记的地块默认不生成道具，新增障碍物时不会因为忘记配置而重新出现穿模。
const ITEM_EXCLUSION_ZONES = new Map<ComponentType<ObstacleProps>, SpawnExclusion[]>([
    // 斧头 x 方向摆动 ±1.15，加上本体半宽 0.75，前方/后方留空
    [BlockAxe, [rect(0, 0, 1.9, 0.15)]],
    // 上下浮动横杆在中心区域上下扫动，前方/后方留空
    [BlockLimo, [rect(0, 0, 1.75, 0.15)]],
    // 左右滑块的往复范围 x±0.7 + 本体半宽 0.55，前后留空
    [BlockMover, [rect(0, 0, 1.25, 0.45)]],
    // 低矮横栏横跨中间
    [BlockLowBar, [rect(0, 0, 1.2, 0.15)]],
    // 弹跳柱是多柱连环弹跳区，整块禁止生成道具，避免道具掉进柱阵难以拾取或穿模
    [BlockBumper, [rect(0, 0, 2, 2)]],
    // 石柱基准位置 ±(1.1, 1.0)，随机抖动 ±0.25 加柱体半径 0.24
    [BlockPillars, [
        circle(-1.1, -1.0, 0.62),
        circle(1.1, -1.0, 0.62),
        circle(-1.1, 1.0, 0.62),
        circle(1.1, 1.0, 0.62),
    ]],
    // 坑洞开口与四周警示条覆盖范围
    [BlockPit, [rect(0, 0, 0.84, 0.84)]],
    // 断桥中央整条深槽不可生成
    [BlockGap, [rect(0, 0, 1.2, 2.0)]],
    // 旋转横杆扫过整块宽度，安全区采样会自动判定无可用位置
    [BlockSpinner, [circle(0, 0, 1.8)]],
    // 加速地块平坦无障碍
    [BoostTile, []],
    // 斜坡模型运动范围不固定，未登记 → 默认跳过
])

function isPositionSafe(x: number, z: number, zones: SpawnExclusion[]) {
    for (const zone of zones) {
        if (zone.type === 'circle') {
            const dx = x - zone.x
            const dz = z - zone.z
            const minDistance = zone.radius + ITEM_SAFE_CLEARANCE
            if (dx * dx + dz * dz < minDistance * minDistance) return false
        } else {
            if (
                Math.abs(x - zone.x) < zone.halfX + ITEM_SAFE_CLEARANCE &&
                Math.abs(z - zone.z) < zone.halfZ + ITEM_SAFE_CLEARANCE
            ) return false
        }
    }
    return true
}

// 返回地块局部坐标 [x, z]；没有安全点或未配置地块类型时返回 null
export function sampleItemSpawnPosition(
    block: ComponentType<ObstacleProps>,
    rng: () => number = Math.random,
): [number, number] | null {
    const zones = ITEM_EXCLUSION_ZONES.get(block)
    if (!zones) return null

    for (let i = 0; i < MAX_SAMPLE_ATTEMPTS; i++) {
        const x = (rng() * 2 - 1) * SPAWN_BOUNDS.x
        const z = (rng() * 2 - 1) * SPAWN_BOUNDS.z
        if (isPositionSafe(x, z, zones)) return [x, z]
    }
    return null
}
