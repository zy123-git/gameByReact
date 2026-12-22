import type { BuffEffect, BuffZone } from "./types"

// 模块级注册表：力场区不参与 React 状态，避免每个物理步触发重渲染
const zones = new Map<string, BuffZone>()

// 注册一个力场区，返回注销函数供 useEffect 清理
export function registerZone(zone: BuffZone) {
    zones.set(zone.id, zone)
    return () => {
        zones.delete(zone.id)
    }
}

// 采样某个世界坐标命中的所有增益效果（地块都是轴对齐矩形，AABB 判断足够）
export function sampleZones(position: { x: number; y: number; z: number }): BuffEffect[] {
    const hits: BuffEffect[] = []

    zones.forEach((zone) => {
        const [cx, cy, cz] = zone.center
        const [hx, hy, hz] = zone.halfSize

        if (
            Math.abs(position.x - cx) <= hx &&
            Math.abs(position.y - cy) <= hy &&
            Math.abs(position.z - cz) <= hz
        ) {
            hits.push(zone.effect)
        }
    })

    return hits
}
