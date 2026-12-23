// 增益地块的数据结构：地块只登记“力场区”，由玩家在每个物理步统一采样并施力

export interface BuffEffect {
    // 效果标识，便于后续按类型区分（如 boost / slow）
    id: string
    // 恒定加速度（世界坐标，单位 m/s²），+z 即赛道前进方向
    acceleration: [number, number, number]
    // 沿加速度方向的速度上限，防止长时间加速失控；不填表示不限制
    maxSpeed?: number
}

export interface BuffZone {
    // 区域唯一标识，组件用 useId 生成，卸载时按此注销
    id: string
    // AABB 中心（世界坐标）
    center: [number, number, number]
    // AABB 半尺寸（世界坐标）
    halfSize: [number, number, number]
    effect: BuffEffect
}
