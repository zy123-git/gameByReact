import type { ComponentType } from 'react'
import type { ObstacleProps } from './types'
import BlockAxe from './axe'
import BlockBumper from './bumper'
import BlockGap from './gap'
import BlockLimo from './limo'
import BlockLowBar from './lowBar'
import BlockMover from './mover'
import BlockPillars from './pillars'
import BlockPit from './pit'
import BlockSlope from './slope'
import BlockSpinner from './spinner'

// 障碍物注册表：新增障碍物只需加一个组件文件，再在这里追加一项
export const OBSTACLES = [
    BlockSpinner,
    BlockLimo,
    BlockAxe,
    BlockSlope,
    BlockPit,       // 中央坑洞
    BlockGap,       // 断桥窄道
    BlockPillars,   // 石柱阵
    BlockBumper,    // 弹跳柱
    BlockLowBar,    // 低矮横栏
    BlockMover,     // 往复滑块
]

// 高危地块：连续出现会过难，随机生成时避免相邻两块都是坑洞/断桥
export const HAZARD_BLOCKS = new Set<ComponentType<ObstacleProps>>([BlockPit, BlockGap])

export type { ObstacleProps } from './types'
