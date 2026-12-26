import { create } from "zustand"
import {
    DEFAULT_ASSIGNMENTS,
    MATERIAL_SLOTS,
    isMaterialPresetId,
    type MaterialPresetId,
    type MaterialSlotId,
} from "./catalog"

export type MaterialAssignments = Record<MaterialSlotId, MaterialPresetId>

export type MaterialLibraryState = {
    assignments: MaterialAssignments
    hydrated: boolean
    hydrate: () => void
    assign: (slot: MaterialSlotId, presetId: MaterialPresetId) => void
    reset: () => void
}

const STORAGE_KEY = "scene-three:material-library:v1"

function saveAssignments(assignments: MaterialAssignments) {
    if (typeof window === "undefined") return
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(assignments))
    } catch {
        // 隐私模式或存储不可用时忽略持久化失败
    }
}

function loadAssignments(): MaterialAssignments {
    const assignments: MaterialAssignments = { ...DEFAULT_ASSIGNMENTS }
    if (typeof window === "undefined") return assignments

    try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (!raw) return assignments

        const parsed = JSON.parse(raw) as Record<string, unknown>
        for (const slot of MATERIAL_SLOTS) {
            const value = parsed[slot.id]
            if (isMaterialPresetId(value)) assignments[slot.id] = value
        }
    } catch {
        // 损坏的本地数据直接回退到默认值
    }
    return assignments
}

export const useMaterialLibraryStore = create<MaterialLibraryState>()((set, get) => ({
    assignments: { ...DEFAULT_ASSIGNMENTS },
    hydrated: false,
    hydrate: () => {
        if (get().hydrated) return
        set({ assignments: loadAssignments(), hydrated: true })
    },
    assign: (slot, presetId) => {
        const assignments = { ...get().assignments, [slot]: presetId }
        set({ assignments })
        saveAssignments(assignments)
    },
    reset: () => {
        const assignments = { ...DEFAULT_ASSIGNMENTS }
        set({ assignments })
        if (typeof window !== "undefined") {
            try {
                window.localStorage.removeItem(STORAGE_KEY)
            } catch {
                // ignore
            }
        }
    },
}))
