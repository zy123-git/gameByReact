// 统一控制输入：手势只往这里写，Player 在物理步中统一读取，不直接操作刚体
export interface ControlInput {
    moveX: number          // -1 ~ 1，屏幕右为正
    moveZ: number          // -1 ~ 1，前为正（屏幕上方）
    jumpRequested: boolean // 瞬时跳跃请求（带缓冲），物理步成功起跳或超时后清零
    jumpRequestedAt: number // 请求时间戳，用于跳跃缓冲
}

export type GestureStatus = 'idle' | 'connecting' | 'ready' | 'error'

export interface GestureHudState {
    enabled: boolean
    status: GestureStatus
    error: string | null
    hand: boolean
    label: string | null
    labelCn: string
    confidence: number
    swipe: string | null
    dx: number
    dy: number
    rulesAvailable: boolean
}

// 手势服务 WebSocket 推送的消息
export interface GestureMessage {
    type: 'ready' | 'state'
    classes?: string[]
    rules?: boolean
    fps?: number
    hand?: boolean
    bbox?: [number, number, number, number] | null
    label?: string | null
    label_cn?: string
    confidence?: number
    raw_label?: string | null
    raw_confidence?: number
    /** 平滑前的原始 top-1 预测，用于跳跃手势单帧快速触发 */
    instant_label?: string | null
    instant_confidence?: number
    swipe?: string | null
    dx?: number
    dy?: number
    latency_ms?: number
    preview?: string | null
}
