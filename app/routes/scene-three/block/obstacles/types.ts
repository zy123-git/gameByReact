// 所有障碍物组件的统一 props
export interface ObstacleProps {
    position?: [number, number, number]
    // 「清除障碍」道具生效后，仅隐藏障碍物本体、保留地板
    cleared?: boolean
}
