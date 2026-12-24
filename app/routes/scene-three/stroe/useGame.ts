import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import { ITEM_INFO, type ItemType } from '../block/items/types'

export const MAX_HEALTH = 100
export const DAMAGE_AMOUNT = 10
export const HEAL_AMOUNT = 30
export const MAX_ITEMS = 3
export const INVINCIBLE_MS = 3000
export const SPEED_MS = 5000
export const DAMAGE_COOLDOWN_MS = 600

export type GameState = {
    blocksCount: number,
    blocksSeed: number,
    startTime: number,
    endTime: number,
    // 受击事件计数；动画层通过订阅它的变化来播放演出
    hitSeq: number,
    // 上次受击时间，用于节流
    lastHitAt: number,
    // 小球当前速度（单位/秒），供界面实时显示
    speed: number,
    phase: 'ready' | 'playing' | 'ended'
    // 结束原因：掉入坑洞 / 生命耗尽 / 到达终点
    endReason: 'fall' | 'health' | 'finish' | null
    // 生命值与道具栏
    health: number,
    inventory: ItemType[],
    // 增益生效截止时间戳（ms），0 表示未生效
    invincibleUntil: number,
    speedUntil: number,
    // 是否已使用「清除障碍」道具
    obstaclesCleared: boolean,
    // 拾取道具等事件提示（noticeSeq 变化触发界面短暂显示）
    notice: string,
    noticeSeq: number,
    start: () => void
    restart: () => void
    end: (reason?: 'fall' | 'finish') => void
    hit: () => void
    damage: () => void
    fallFail: () => void
    collectItem: (type: ItemType) => boolean
    useItem: (slot: number) => boolean
}

export default create(subscribeWithSelector<GameState>((set) => {
    return {
        blocksCount: 20,
        blocksSeed: 0,
        startTime: 0,
        endTime: 0,
        hitSeq: 0,
        lastHitAt: 0,
        speed: 0,
        phase: 'ready',
        endReason: null,
        health: MAX_HEALTH,
        inventory: ['invincible'], // 初始 1 个道具：无敌 3 秒
        invincibleUntil: 0,
        speedUntil: 0,
        obstaclesCleared: false,
        notice: '',
        noticeSeq: 0,
        start: () => {
            set((state)=>{
                if(state.phase=='ready')
                    return {phase: 'playing', startTime: Date.now(), endReason: null }

                return {}
            })
        },
        restart: () => {
            set(()=>{
                // 任何阶段都可重新开始，并重新随机生成地形与道具
                return {
                    phase: 'ready',
                    blocksSeed: Math.random(),
                    endReason: null,
                    speed: 0,
                    health: MAX_HEALTH,
                    inventory: ['invincible'],
                    invincibleUntil: 0,
                    speedUntil: 0,
                    obstaclesCleared: false,
                    lastHitAt: 0,
                    notice: '',
                    noticeSeq: 0,
                }
            })
        },
        end: (reason = 'finish') => {
            set((state)=>{
                if(state.phase=='playing')
                    return {phase: 'ended', endTime: Date.now(), endReason: reason }

                return {}
            })
        },
        hit: () => {
            set((state)=>{
                // 只在游戏进行中触发；250ms 内的连续碰撞合并为一次，避免弹跳刷屏
                if(state.phase != 'playing') return {}

                const now = Date.now()
                if(now - state.lastHitAt < 250) return {}

                return { hitSeq: state.hitSeq + 1, lastHitAt: now }
            })
        },
        // 撞到障碍物：无敌期间免疫，冷却 600ms 后扣 10 滴血，归零则失败
        damage: () => {
            set((state)=>{
                if(state.phase != 'playing') return {}
                const now = Date.now()
                if(now < state.invincibleUntil) return {}
                if(now - state.lastHitAt < DAMAGE_COOLDOWN_MS) return {}

                const health = Math.max(0, state.health - DAMAGE_AMOUNT)
                return {
                    health,
                    hitSeq: state.hitSeq + 1,
                    lastHitAt: now,
                    ...(health === 0 ? { phase: 'ended' as const, endTime: now, endReason: 'health' as const } : {}),
                }
            })
        },
        // 掉入坑洞：血量直接归零并失败
        fallFail: () => {
            set((state)=>{
                if(state.phase != 'playing') return {}
                return { health: 0, phase: 'ended', endTime: Date.now(), endReason: 'fall' }
            })
        },
        collectItem: (type) => {
            let ok = false
            set((state)=>{
                if(state.phase != 'playing') return {}
                ok = true

                // 红色爱心：受伤时直接回血 30，不占用道具栏，避免满栏时加血道具捡不起来
                if(type === 'life' && state.health < MAX_HEALTH) {
                    return {
                        health: Math.min(MAX_HEALTH, state.health + HEAL_AMOUNT),
                        notice: `♥ 生命 +${HEAL_AMOUNT}`,
                        noticeSeq: state.noticeSeq + 1,
                    }
                }

                if(state.inventory.length < MAX_ITEMS) {
                    return {
                        inventory: [...state.inventory, type],
                        notice: `获得 ${ITEM_INFO[type].name}`,
                        noticeSeq: state.noticeSeq + 1,
                    }
                }

                // 道具栏已满：满血时爱心直接消耗，其余道具替换最早的一格（FIFO），
                // 保证赛道上的道具总能被拾取，不会出现「贴脸却捡不起来」
                if(type === 'life') {
                    return {
                        notice: '生命已满',
                        noticeSeq: state.noticeSeq + 1,
                    }
                }
                const replaced = state.inventory[0]
                return {
                    inventory: [...state.inventory.slice(1), type],
                    notice: `道具栏已满：${ITEM_INFO[type].name} 替换了 ${ITEM_INFO[replaced].name}`,
                    noticeSeq: state.noticeSeq + 1,
                }
            })
            return ok
        },
        useItem: (slot) => {
            let ok = false
            set((state)=>{
                if(state.phase != 'playing') return {}
                const item = state.inventory[slot]
                if(!item) return {}
                ok = true
                const inventory = state.inventory.filter((_, i) => i !== slot)
                const now = Date.now()
                switch(item){
                    case 'invincible':
                        return { inventory, invincibleUntil: now + INVINCIBLE_MS }
                    case 'speed':
                        return { inventory, speedUntil: now + SPEED_MS }
                    case 'clear':
                        return { inventory, obstaclesCleared: true }
                    case 'life':
                        return { inventory, health: Math.min(MAX_HEALTH, state.health + HEAL_AMOUNT) }
                }
            })
            return ok
        },
    }
}))
