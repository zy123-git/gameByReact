import type { ComponentType } from "react"
import { HAZARD_BLOCKS, OBSTACLES } from "./obstacles"
import type { ObstacleProps } from "./obstacles/types"
import BoostTile from "./buffs/boostTile"

// 赛道地块注册表：障碍物与增益地块统一在这里配置权重
interface BlockEntry {
    component: ComponentType<ObstacleProps>
    weight: number
}

export const BLOCKS: BlockEntry[] = [
    ...OBSTACLES.map((component) => ({
        component,
        // 坑洞/断桥略低于普通障碍，避免赛道过难
        weight: HAZARD_BLOCKS.has(component) ? 0.75 : 1,
    })),
    // 加速地块出现概率约为单个普通障碍物的一半
    { component: BoostTile, weight: 0.5 },
]

export function isHazardBlock(component: ComponentType<ObstacleProps>) {
    return HAZARD_BLOCKS.has(component)
}

// 按权重随机抽取一种地块；avoidHazard=true 时排除坑洞/断桥（避免连续高危地块）
export function pickBlock(avoidHazard = false, rng: () => number = Math.random): ComponentType<ObstacleProps> {
    const pool = avoidHazard ? BLOCKS.filter((entry) => !isHazardBlock(entry.component)) : BLOCKS
    const total = pool.reduce((sum, entry) => sum + entry.weight, 0)
    let roll = rng() * total

    for (const entry of pool) {
        roll -= entry.weight
        if (roll <= 0) return entry.component
    }

    return pool[pool.length - 1].component
}
