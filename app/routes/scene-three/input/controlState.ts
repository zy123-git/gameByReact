import type { ControlInput } from './types'

// 模块级可变输入状态：每帧读写，不走 React setState，避免 60fps 重渲染
// 跳跃缓冲时长：空中按下跳跃时保留请求，落地后立即执行
export const JUMP_BUFFER_MS = 140

export const controlState: ControlInput = {
    moveX: 0,
    moveZ: 0,
    jumpRequested: false,
    jumpRequestedAt: 0,
}

// 手势摇杆写入移动轴（持续控制）
export function setGestureMove(x: number, z: number) {
    controlState.moveX = x
    controlState.moveZ = z
}

// 键盘 / 手势都可调用，记录请求时间供跳跃缓冲使用
export function requestJump() {
    controlState.jumpRequested = true
    controlState.jumpRequestedAt = performance.now()
}

// 物理步检查是否有未过期的跳跃请求；过期自动清除
export function hasBufferedJump(now = performance.now()): boolean {
    if (!controlState.jumpRequested) return false
    if (now - controlState.jumpRequestedAt > JUMP_BUFFER_MS) {
        controlState.jumpRequested = false
        return false
    }
    return true
}

// 成功起跳后清除请求
export function clearJump() {
    controlState.jumpRequested = false
}

export function resetControl() {
    controlState.moveX = 0
    controlState.moveZ = 0
    controlState.jumpRequested = false
    controlState.jumpRequestedAt = 0
}
