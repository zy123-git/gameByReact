import { create } from 'zustand'
import {
    DEFAULT_GESTURE_MAPPING,
    GESTURE_ACTION_IDS,
    GESTURE_LABELS,
    isGestureLabel,
    type GestureActionId,
    type GestureLabel,
    type GestureMapping,
} from './catalog'

const MAPPING_STORAGE_KEY = 'scene-three:gesture-mapping:v1'

function sanitizeMapping(raw: unknown): GestureMapping {
    const candidate =
        raw && typeof raw === 'object' ? (raw as Partial<Record<GestureActionId, unknown>>) : {}
    const next = {} as GestureMapping
    const used = new Set<GestureLabel>()

    for (const actionId of GESTURE_ACTION_IDS) {
        let gesture = candidate[actionId]
        if (!isGestureLabel(gesture) || used.has(gesture)) {
            gesture = DEFAULT_GESTURE_MAPPING[actionId]
        }
        if (used.has(gesture as GestureLabel)) {
            gesture = GESTURE_LABELS.find((label) => !used.has(label)) ?? gesture
        }
        next[actionId] = gesture as GestureLabel
        used.add(next[actionId])
    }
    return next
}

function loadMappingFromStorage(): GestureMapping {
    if (typeof window === 'undefined') return { ...DEFAULT_GESTURE_MAPPING }
    try {
        const raw = window.localStorage.getItem(MAPPING_STORAGE_KEY)
        if (!raw) return { ...DEFAULT_GESTURE_MAPPING }
        return sanitizeMapping(JSON.parse(raw))
    } catch {
        return { ...DEFAULT_GESTURE_MAPPING }
    }
}

function saveMappingToStorage(mapping: GestureMapping) {
    if (typeof window === 'undefined') return
    try {
        window.localStorage.setItem(MAPPING_STORAGE_KEY, JSON.stringify(mapping))
    } catch {
        // 隐私模式或存储空间不足时忽略持久化失败，内存态仍生效
    }
}

export type GestureAssignResult =
    | { status: 'unchanged' }
    | { status: 'assigned'; actionId: GestureActionId; gesture: GestureLabel }
    | {
          status: 'swapped'
          actionId: GestureActionId
          gesture: GestureLabel
          /** 被占用后换走的旧手势（已转交给另一个动作） */
          previousGesture: GestureLabel
          /** 与当前动作互换的另一个动作 */
          swappedActionId: GestureActionId
      }

export interface GestureMappingState {
    mapping: GestureMapping
    hydrated: boolean
    /** 从 localStorage 读取用户映射（幂等，仅客户端生效） */
    hydrate: () => void
    /**
     * 把某个动作重新绑定到指定手势。
     * 若该手势已被其他动作占用，两者会自动互换，保证 7 个动作始终绑定不同手势。
     * 返回本次操作结果（是否发生互换等），便于界面给出提示。
     */
    assign: (actionId: GestureActionId, gesture: GestureLabel) => GestureAssignResult
    /** 恢复默认映射并清除本地存储 */
    reset: () => void
}

export const useGestureMappingStore = create<GestureMappingState>((set, get) => ({
    mapping: { ...DEFAULT_GESTURE_MAPPING },
    hydrated: false,
    hydrate: () => {
        if (get().hydrated || typeof window === 'undefined') return
        set({ mapping: loadMappingFromStorage(), hydrated: true })
    },
    assign: (actionId, gesture) => {
        const current = get().mapping
        const previousGesture = current[actionId]
        if (previousGesture === gesture) return { status: 'unchanged' }

        const occupiedBy = GESTURE_ACTION_IDS.find(
            (id) => id !== actionId && current[id] === gesture,
        )
        const next: GestureMapping = { ...current, [actionId]: gesture }
        if (occupiedBy) next[occupiedBy] = previousGesture

        saveMappingToStorage(next)
        set({ mapping: next, hydrated: true })

        if (occupiedBy) {
            return {
                status: 'swapped',
                actionId,
                gesture,
                previousGesture,
                swappedActionId: occupiedBy,
            }
        }
        return { status: 'assigned', actionId, gesture }
    },
    reset: () => {
        const next = { ...DEFAULT_GESTURE_MAPPING }
        if (typeof window !== 'undefined') {
            try {
                window.localStorage.removeItem(MAPPING_STORAGE_KEY)
            } catch {
                // ignore
            }
        }
        set({ mapping: next, hydrated: true })
    },
}))

/* -------------------------------------------------------------------------- */
/* 便捷读取 API：非 React 环境（事件回调 / 工具函数）可直接调用，不需要 Hook       */
/* -------------------------------------------------------------------------- */

export function getGestureMapping(): GestureMapping {
    return useGestureMappingStore.getState().mapping
}

export function getGestureForAction(actionId: GestureActionId): GestureLabel {
    return getGestureMapping()[actionId]
}

export function getActionForGesture(gesture: GestureLabel): GestureActionId | undefined {
    const mapping = getGestureMapping()
    return GESTURE_ACTION_IDS.find((id) => mapping[id] === gesture)
}

/** 读取映射并返回「手势标签 → 动作」的只读查询表，方便单次事件处理内复用 */
export function getActionLookup(): Record<GestureLabel, GestureActionId | undefined> {
    const mapping = getGestureMapping()
    const lookup = {} as Record<GestureLabel, GestureActionId | undefined>
    for (const actionId of GESTURE_ACTION_IDS) {
        lookup[mapping[actionId]] = actionId
    }
    return lookup
}

/* -------------------------------------------------------------------------- */
/* 界面开关：其他按钮 / 面板可通过 gestureMappingUi 或 useGestureGuideUiStore 调用 */
/* -------------------------------------------------------------------------- */

export interface GestureGuideUiState {
    /** 手势映射设置弹窗是否打开 */
    settingsOpen: boolean
    /** 手势功能速览是否处于展开状态 */
    guideOpen: boolean
    openSettings: () => void
    closeSettings: () => void
    toggleSettings: () => void
    openGuide: () => void
    closeGuide: () => void
    toggleGuide: () => void
}

export const useGestureGuideUiStore = create<GestureGuideUiState>((set, get) => ({
    settingsOpen: false,
    // 初始进入游戏时为 ready 阶段，默认展开速览，由 GestureGuide 按阶段自动收起/展开
    guideOpen: true,
    openSettings: () => set({ settingsOpen: true }),
    closeSettings: () => set({ settingsOpen: false }),
    toggleSettings: () => set({ settingsOpen: !get().settingsOpen }),
    openGuide: () => set({ guideOpen: true }),
    closeGuide: () => set({ guideOpen: false }),
    toggleGuide: () => set({ guideOpen: !get().guideOpen }),
}))

/**
 * 命令式调用入口，方便任意界面按钮直接接入：
 *   import { gestureMappingUi } from '../gesture-mapping'
 *   <button onClick={() => gestureMappingUi.openSettings()}>手势映射</button>
 *   <button onClick={() => gestureMappingUi.openGuide()}>查看手势</button>
 */
export const gestureMappingUi = {
    openSettings: () => useGestureGuideUiStore.getState().openSettings(),
    closeSettings: () => useGestureGuideUiStore.getState().closeSettings(),
    toggleSettings: () => useGestureGuideUiStore.getState().toggleSettings(),
    openGuide: () => useGestureGuideUiStore.getState().openGuide(),
    closeGuide: () => useGestureGuideUiStore.getState().closeGuide(),
    toggleGuide: () => useGestureGuideUiStore.getState().toggleGuide(),
}
