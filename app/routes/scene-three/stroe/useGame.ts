import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import { ITEM_INFO, type ItemType } from '../block/items/types'
import { DEFAULT_LEVEL_ID, FIXED_LEVELS, RANDOM_LEVEL_ID, resolveLevel, type LevelDef } from '../levels'

export const MAX_HEALTH = 100
export const DAMAGE_AMOUNT = 10
export const HEAL_AMOUNT = 30
export const MAX_ITEMS = 3
export const INVINCIBLE_MS = 3000
export const SPEED_MS = 5000
export const DAMAGE_COOLDOWN_MS = 600
export const IMPACT_DEBOUNCE_MS = 250

export type DamageCause = 'obstacle' | 'fall' | 'trap' | 'projectile' | 'other'
export type ImpactKind = 'obstacle' | 'wall' | 'ground'

export type ImpactOptions = {
    kind: ImpactKind
    damage?: { amount: number; cause: DamageCause }
}

export type GameState = {
    blocksCount: number,
    blocksSeed: number,
    startTime: number,
    endTime: number,
    // 重击演出事件计数；PostFX 订阅它播放碎屏，不承担游戏规则
    hitSeq: number,
    // 扣血事件计数与来源；供 HUD/受击反馈订阅，不触发碎屏
    damageSeq: number,
    lastDamageCause: DamageCause | null,
    // 重击演出防抖时间（250ms）
    lastImpactAt: number,
    // 扣血冷却时间（600ms），与演出防抖互不影响
    lastDamageAt: number,
    // 小球当前速度（单位/秒），供界面实时显示
    speed: number,
    phase: 'menu' | 'playing' | 'ended'
    // 选关界面当前选中的关卡 id 与正在游玩的关卡定义
    selectedLevelId: string
    level: LevelDef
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
    selectLevel: (id: string) => void
    startLevel: (id?: string) => void
    start: () => void
    restart: () => void
    backToMenu: () => void
    end: (reason?: 'fall' | 'finish') => void
    // 逻辑层统一的重击入口：先结算 applyDamage 扣血，扣血成功才发出碎屏演出事件
    resolveImpact: (options: ImpactOptions) => void
    // 通用扣血入口：多种伤害来源复用，不触发碎屏
    applyDamage: (amount: number, cause: DamageCause) => boolean
    fallFail: () => void
    collectItem: (type: ItemType) => boolean
    useItem: (slot: number) => boolean
}

export default create(subscribeWithSelector<GameState>((set, get) => {
    return {
        blocksCount: FIXED_LEVELS[0].count,
        blocksSeed: FIXED_LEVELS[0].seed,
        startTime: 0,
        endTime: 0,
        hitSeq: 0,
        damageSeq: 0,
        lastDamageCause: null,
        lastImpactAt: 0,
        lastDamageAt: 0,
        speed: 0,
        phase: 'menu',
        selectedLevelId: DEFAULT_LEVEL_ID,
        level: FIXED_LEVELS[0],
        endReason: null,
        health: MAX_HEALTH,
        inventory: ['invincible'], // 初始 1 个道具：无敌 3 秒
        invincibleUntil: 0,
        speedUntil: 0,
        obstaclesCleared: false,
        notice: '',
        noticeSeq: 0,
        selectLevel: (id) => { set({ selectedLevelId: id }) },
        // 进入指定关卡；随机关卡每次进入都重新生成 seed，固定关卡地形与道具完全一致
        startLevel: (id) => {
            const level = resolveLevel(id ?? get().selectedLevelId)
            set(() => ({
                phase: 'playing',
                selectedLevelId: level.id,
                level,
                blocksCount: level.count,
                blocksSeed: level.seed,
                startTime: Date.now(),
                endTime: 0,
                endReason: null,
                speed: 0,
                health: MAX_HEALTH,
                inventory: ['invincible'],
                invincibleUntil: 0,
                speedUntil: 0,
                obstaclesCleared: false,
                lastImpactAt: 0,
                lastDamageAt: 0,
                lastDamageCause: null,
                notice: '',
                noticeSeq: 0,
            }))
        },
        // 兼容手势/按键「开始」：仅在选关界面生效，游玩中按键不得重开计时与状态
        start: () => {
            if (get().phase !== 'menu') return
            get().startLevel()
        },
        restart: () => {
            const state = get()
            state.startLevel(state.level.fixed ? state.level.id : RANDOM_LEVEL_ID)
        },
        backToMenu: () => {
            set(() => ({
                phase: 'menu',
                endReason: null,
                speed: 0,
                health: MAX_HEALTH,
                inventory: ['invincible'],
                invincibleUntil: 0,
                speedUntil: 0,
                obstaclesCleared: false,
                lastImpactAt: 0,
                lastDamageAt: 0,
                lastDamageCause: null,
                notice: '',
                noticeSeq: 0,
            }))
        },
        end: (reason = 'finish') => {
            set((state)=>{
                if(state.phase=='playing')
                    return {phase: 'ended', endTime: Date.now(), endReason: reason }

                return {}
            })
        },
        resolveImpact: ({ damage }) => {
            if(!damage) return
            // 先结算扣血：仅在真实扣血成功（非无敌期、不在扣血冷却内、playing 阶段）时播放碎屏演出。
            // applyDamage 内部 600ms 扣血冷却天然大于 250ms 演出防抖，不会出现「有特效不掉血」。
            const applied = get().applyDamage(damage.amount, damage.cause)
            if(!applied) return
            const now = Date.now()
            set((state)=>{
                if(now - state.lastImpactAt < IMPACT_DEBOUNCE_MS) return {}
                return { hitSeq: state.hitSeq + 1, lastImpactAt: now }
            })
        },
        applyDamage: (amount, cause) => {
            let applied = false
            set((state)=>{
                if(state.phase != 'playing') return {}
                if(amount <= 0) return {}
                const now = Date.now()
                if(now < state.invincibleUntil) return {}
                if(now - state.lastDamageAt < DAMAGE_COOLDOWN_MS) return {}

                const health = Math.max(0, state.health - amount)
                applied = true
                return {
                    health,
                    damageSeq: state.damageSeq + 1,
                    lastDamageCause: cause,
                    lastDamageAt: now,
                    ...(health === 0 ? { phase: 'ended' as const, endTime: now, endReason: 'health' as const } : {}),
                }
            })
            return applied
        },
        // 掉入坑洞：血量直接归零并失败，属于另一种扣血形式，不触发碎屏
        fallFail: () => {
            set((state)=>{
                if(state.phase != 'playing') return {}
                const now = Date.now()
                return {
                    health: 0,
                    damageSeq: state.damageSeq + 1,
                    lastDamageCause: 'fall',
                    lastDamageAt: now,
                    phase: 'ended',
                    endTime: now,
                    endReason: 'fall',
                }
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
