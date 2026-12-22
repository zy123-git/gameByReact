import type { ComponentType } from "react"
import { OBSTACLES } from "./obstacles"
import type { ObstacleProps } from "./obstacles/types"
import BoostTile from "./buffs/boostTile"

// 赛道地块注册表：障碍物与增益地块统一在这里配置权重
interface BlockEntry {
    component: ComponentType<ObstacleProps>
    weight: number
}

export const BLOCKS: BlockEntry[] = [
    ...OBSTACLES.map((component) => ({ component, weight: 1 })),
    // 加速地块出现概率约为单个障碍物的一半
    { component: BoostTile, weight: 0.5 },
]

// 按权重随机抽取一种地块
export function pickBlock(): ComponentType<ObstacleProps> {
    const total = BLOCKS.reduce((sum, entry) => sum + entry.weight, 0)
    let roll = Math.random() * total

    for (const entry of BLOCKS) {
        roll -= entry.weight
        if (roll <= 0) return entry.component
    }

    return BLOCKS[BLOCKS.length - 1].component
}
