import { create } from 'zustand'

// 渲染预算档位：手势开启后游戏主动让出资源，识别/预览延迟升高时进一步降级
export type RenderTier = 'normal' | 'balanced' | 'degraded'

export interface RenderProfile {
    dpr: number
    maxFps: number // 0 表示不限制
    dof: boolean
}

export const RENDER_PROFILES: Record<RenderTier, RenderProfile> = {
    normal: { dpr: 1.5, maxFps: 0, dof: true },
    balanced: { dpr: 1.25, maxFps: 90, dof: true },
    degraded: { dpr: 1, maxFps: 30, dof: false },
}

interface RenderBudgetState {
    gestureActive: boolean
    degraded: boolean
    setGestureActive: (active: boolean) => void
    reportStateGap: (gapMs: number) => void
}

// 滞回计数：连续变慢才降级，连续恢复才回到均衡，避免档位频繁抖动
let slowStreak = 0
let fastStreak = 0

export const useRenderBudget = create<RenderBudgetState>((set, get) => ({
    gestureActive: false,
    degraded: false,
    setGestureActive: (active) => {
        slowStreak = 0
        fastStreak = 0
        set({ gestureActive: active, degraded: active ? get().degraded : false })
    },
    reportStateGap: (gapMs) => {
        if (!get().gestureActive) return
        if (gapMs > 200) {
            slowStreak += 1
            fastStreak = 0
            if (slowStreak >= 4 && !get().degraded) {
                slowStreak = 0
                set({ degraded: true })
            }
        } else if (gapMs < 140) {
            fastStreak += 1
            slowStreak = 0
            if (fastStreak >= 20 && get().degraded) {
                fastStreak = 0
                set({ degraded: false })
            }
        }
    },
}))

export function selectRenderTier(state: Pick<RenderBudgetState, 'gestureActive' | 'degraded'>): RenderTier {
    if (!state.gestureActive) return 'normal'
    return state.degraded ? 'degraded' : 'balanced'
}

export function useRenderTier(): RenderTier {
    return useRenderBudget(selectRenderTier)
}
