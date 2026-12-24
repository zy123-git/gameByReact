// 道具类型与展示信息
export type ItemType = 'invincible' | 'speed' | 'clear' | 'life'

export const ITEM_TYPES: ItemType[] = ['invincible', 'speed', 'clear', 'life']

export const ITEM_INFO: Record<ItemType, { name: string; short: string; color: string; gesture: string }> = {
    invincible: { name: '无敌 3 秒', short: '无敌', color: '#fbbf24', gesture: '点赞' },
    speed: { name: '极速冲刺', short: '加速', color: '#22d3ee', gesture: 'OK' },
    clear: { name: '清除障碍', short: '清障', color: '#e879f9', gesture: '摇滚' },
    life: { name: '恢复生命', short: '加血', color: '#fb7185', gesture: '' },
}
