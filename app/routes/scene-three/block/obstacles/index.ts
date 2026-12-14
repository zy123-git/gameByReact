import BlockAxe from './axe'
import BlockLimo from './limo'
import BlockSpinner from './spinner'
import BlockSlope from './slope'

// 障碍物注册表：新增障碍物只需加一个组件文件，再在这里追加一项
export const OBSTACLES = [BlockSpinner, BlockLimo, BlockAxe, BlockSlope]

export type { ObstacleProps } from './types'
