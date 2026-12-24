import type { ItemType } from './types'

// 道具拾取采用「距离判定为主、Rapier 传感器为辅」的双保险：
// 传感器 intersection 事件在部分刚体/碰撞组合下可能不触发，
// 这里在物理步里按球心与道具中心的距离直接判定，保证道具稳定可拾取。
const PICKUP_RADIUS = 0.85
const PICKUP_RADIUS_SQ = PICKUP_RADIUS * PICKUP_RADIUS

export interface ItemEntry {
    id: string
    type: ItemType
    position: [number, number, number]
    onPickup: () => void
}

const items = new Map<string, ItemEntry>()

export function registerItem(entry: ItemEntry) {
    items.set(entry.id, entry)
    return () => {
        items.delete(entry.id)
    }
}

export function checkItemPickups(position: { x: number; y: number; z: number }) {
    items.forEach((item) => {
        const dx = position.x - item.position[0]
        const dy = position.y - item.position[1]
        const dz = position.z - item.position[2]
        if (dx * dx + dy * dy + dz * dz <= PICKUP_RADIUS_SQ) {
            item.onPickup()
        }
    })
}
