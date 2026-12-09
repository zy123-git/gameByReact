import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'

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
    start: () => void
    restart: () => void
    end: () => void
    hit: () => void
}

export default create(subscribeWithSelector<GameState>((set) => {
    return {
        blocksCount: 5,
        blocksSeed: 0,
        startTime: 0,
        endTime: 0,
        hitSeq: 0,
        lastHitAt: 0,
        speed: 0,
        phase: 'ready',
        start: () => {
            set((state)=>{
                if(state.phase=='ready')
                    return {phase: 'playing', startTime: Date.now() }

                return {}
            })
        },
        restart: () => {           
            set((state)=>{ 
                if(state.phase=='ended'|| state.phase=='playing')
                    return {phase: 'ready', blocksSeed: Math.random() }

                return {}
            })
        },
        end: () => {
            set((state)=>{ 
                if(state.phase=='playing')
                    return {phase: 'ended',endTime: Date.now() }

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
    }
}))
