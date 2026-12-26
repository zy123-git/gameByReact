import { useCallback, useEffect, useRef, useState } from 'react'
import useGame from '../stroe/useGame'
import { requestJump, resetControl, setGestureMove } from './controlState'
import type { GestureHudState, GestureMessage } from './types'
import { useRenderBudget } from '../config/renderBudget'
import { useGestureMappingStore } from '../gesture-mapping/store'

const WS_URL = (import.meta.env.VITE_GESTURE_WS as string | undefined) ?? 'ws://127.0.0.1:8765'

// 状态机参数（手势服务按摄像头新帧推理，最高 60fps；置信度阈值由服务端/独立面板统一控制）
// 全局稳定确认帧数：连续 2 帧同类即更新（原 3 帧），移动 / 开始 / 重开 / 道具响应更快
const CONFIRM_FRAMES = 2
// 跳跃快速通道：服务端平滑后的稳定标签达标即触发；若平滑前的原始 top-1 已是当前跳跃手势且置信度 >= 该值，
// 不等概率 EMA 爬升，当帧立即触发（单帧判定），显著降低起跳延迟
const JUMP_FAST_CONF = 0.8
// 动作与手势的绑定不再写死，统一从 gesture-mapping store 动态读取：
// 默认 张掌=移动、握拳=跳跃、开始=开始游戏、拇指向下=重新开始、点赞/OK/摇滚=道具栏 1/2/3，
// 用户可在界面「手势映射设置」中自由调整并持久化到本机。
// 3/7 分区阈值：画面左/右/上/下 3/7 区域 ⇔ |dx| 或 |dy| ≥ 1/7（dx/dy 为手中心相对画面中心的归一化偏移）
const ZONE_THRESHOLD = 1 / 7

// 预览图走独立订阅通道（二进制 JPEG），不进入 React state，避免识别帧率触发重渲染
type PreviewListener = (data: ArrayBuffer | null) => void
const previewListeners = new Set<PreviewListener>()

export function subscribeGesturePreview(listener: PreviewListener) {
    previewListeners.add(listener)
    return () => {
        previewListeners.delete(listener)
    }
}

function emitPreview(data: ArrayBuffer | null) {
    previewListeners.forEach((listener) => listener(data))
}

const INITIAL_HUD: GestureHudState = {
    enabled: false,
    status: 'idle',
    error: null,
    hand: false,
    label: null,
    labelCn: '未检测到手',
    confidence: 0,
    swipe: null,
    dx: 0,
    dy: 0,
    rulesAvailable: false,
}

export default function useGesture() {
    const [enabled, setEnabled] = useState(false)
    const [hud, setHud] = useState<GestureHudState>(INITIAL_HUD)
    const machineRef = useRef({
        pendingClass: 'neutral',
        pendingCount: 0,
        stableClass: 'neutral',
        startArmed: true,
        actionArmed: true,
    })

    // 手势开启期间让游戏渲染主动让出资源；关闭后恢复满档
    useEffect(() => {
        useRenderBudget.getState().setGestureActive(enabled)
        return () => {
            if (enabled) useRenderBudget.getState().setGestureActive(false)
        }
    }, [enabled])

    // 离开 playing 阶段立刻清空控制输入，避免菜单/结算阶段误触发
    useEffect(() => {
        const unsubscribe = useGame.subscribe(
            (state) => state.phase,
            (phase) => {
                if (phase !== 'playing') resetControl()
            },
        )
        return unsubscribe
    }, [])

    useEffect(() => {
        if (!enabled) {
            resetControl()
            return
        }

        let disposed = false
        let ws: WebSocket | null = null
        let retryTimer: number | undefined
        let lastStateAt = 0

        // 每次开启时重置状态机
        const machine = machineRef.current
        machine.pendingClass = 'neutral'
        machine.pendingCount = 0
        machine.stableClass = 'neutral'
        machine.startArmed = true
        machine.actionArmed = true

        const handleState = (msg: GestureMessage) => {
            const now = performance.now()
            // 用状态帧到达间隔衡量识别/主线程是否被挤占，驱动渲染档位自适应
            if (lastStateAt > 0) useRenderBudget.getState().reportStateGap(now - lastStateAt)
            lastStateAt = now
            const hand = Boolean(msg.hand)
            const label = hand && msg.label ? msg.label : null
            const confidence = hand ? Number(msg.confidence ?? 0) : 0
            // 平滑前的原始 top-1（仅用于跳跃快速通道，避免 EMA 带来的多帧延迟）
            const instantLabel = hand && msg.instant_label ? msg.instant_label : null
            const instantConf = hand ? Number(msg.instant_confidence ?? 0) : 0
            const dx = hand ? Number(msg.dx ?? 0) : 0
            const dy = hand ? Number(msg.dy ?? 0) : 0
            const phase = useGame.getState().phase
            const mapping = useGestureMappingStore.getState().mapping
            const m = machineRef.current

            // 1) 稳定类别状态机：服务端已按面板阈值过滤 label，连续 CONFIRM_FRAMES 帧同类才更新
            const rawClass = hand && label ? label : 'neutral'
            if (rawClass === m.pendingClass) {
                m.pendingCount += 1
            } else {
                m.pendingClass = rawClass
                m.pendingCount = 1
            }
            if (m.pendingCount >= CONFIRM_FRAMES && m.pendingClass !== m.stableClass) {
                m.stableClass = m.pendingClass
            }
            // 执行时要求当前原始类别与稳定类别一致：手势一离开立刻停止，避免释放后残留动作
            const active = rawClass === m.stableClass ? m.stableClass : 'neutral'

            // 开始手势解除武装后需离开该手势才能再次触发
            if (rawClass !== mapping.start) m.startArmed = true

            // 四种单次触发手势：离开对应手势后才能再次触发，避免长按刷屏
            const isOneShotGesture =
                rawClass === mapping.restart ||
                rawClass === mapping.item1 ||
                rawClass === mapping.item2 ||
                rawClass === mapping.item3
            if (!isOneShotGesture) m.actionArmed = true
            // 重新开始手势只在游玩/结算阶段生效：独立选关界面做「拇指向下」不应意外开局
            if (m.actionArmed && active === mapping.restart && phase !== 'menu') {
                m.actionArmed = false
                useGame.getState().restart()
            } else if (phase === 'playing' && m.actionArmed) {
                const slot =
                    active === mapping.item1 ? 0 :
                    active === mapping.item2 ? 1 :
                    active === mapping.item3 ? 2 : -1
                if (slot >= 0) {
                    m.actionArmed = false
                    useGame.getState().useItem(slot)
                }
            }

            if (phase === 'menu') {
                // 选关阶段：仅「开始」手势等效点击顶部「开始游戏」按钮

                setGestureMove(0, 0)
                if (active === mapping.start && m.startArmed) {
                    m.startArmed = false
                    useGame.getState().start()
                }
            } else if (phase === 'playing') {
                // 2) 移动：仅当前绑定的移动手势生效，按画面四边 3/7 分区触发，中心区域不移动
                if (active === mapping.move && hand) {
                    // 预览画面已水平镜像：dx 为原始摄像头坐标（右偏为负），对应镜像画面左 3/7 → A，右 3/7 → D
                    const moveX =
                        dx >= ZONE_THRESHOLD ? 1 : dx <= -ZONE_THRESHOLD ? -1 : 0
                    const moveZ =
                        dy >= ZONE_THRESHOLD ? 1 : dy <= -ZONE_THRESHOLD ? -1 : 0 // 上 3/7 → W，下 3/7 → S
                    setGestureMove(moveX, moveZ)
                } else {
                    setGestureMove(0, 0)
                }

                // 3) 跳跃：当前绑定的跳跃手势走快速通道，持续维持等效按住空格。
                //    - 原始 top-1 已是跳跃手势且置信度 >= JUMP_FAST_CONF：当帧立即触发，不等平滑/多次确认；
                //    - 否则等待服务端平滑后的稳定标签达到面板阈值（label === mapping.jump）即触发。
                const instantJump =
                    instantLabel === mapping.jump && instantConf >= JUMP_FAST_CONF
                const jumpValid = hand && (label === mapping.jump || instantJump)
                if (jumpValid) requestJump()
            } else {
                setGestureMove(0, 0)
            }

            // 5) HUD 只在值变化时更新；预览图由独立订阅通道更新 <img>，不进入 state
            const nextLabelCn = hand ? (msg.label_cn ?? '未检测到手') : '未检测到手'
            const roundedConf = Math.round(confidence * 100) / 100
            const roundedDx = Math.round(dx * 20) / 20
            const roundedDy = Math.round(dy * 20) / 20
            setHud((prev) => {
                const sameLabel =
                    prev.hand === hand && prev.label === label && prev.labelCn === nextLabelCn
                const sameConf = prev.confidence === roundedConf
                const sameAxis = prev.dx === roundedDx && prev.dy === roundedDy
                const sameSwipe = prev.swipe === (msg.swipe ?? null)
                if (sameLabel && sameConf && sameAxis && sameSwipe) return prev
                return {
                    ...prev,
                    hand,
                    label,
                    labelCn: nextLabelCn,
                    confidence: roundedConf,
                    swipe: msg.swipe ?? null,
                    dx: roundedDx,
                    dy: roundedDy,
                }
            })
        }

        const connect = () => {
            if (disposed) return
            setHud((prev) => ({ ...prev, status: 'connecting', error: null }))
            try {
                ws = new WebSocket(WS_URL)
                ws.binaryType = 'arraybuffer'
            } catch {
                setHud((prev) => ({ ...prev, status: 'error', error: '无法创建 WebSocket 连接' }))
                retryTimer = window.setTimeout(connect, 1500)
                return
            }
            ws.onopen = () => {
                if (disposed) return
                setHud((prev) => ({ ...prev, status: 'ready', error: null }))
                // 订阅摄像头预览，仅在游戏内小窗口显示
                ws?.send(JSON.stringify({ type: 'subscribe', preview: true, role: 'game' }))
            }
            ws.onmessage = (event) => {
                if (disposed) return
                if (event.data instanceof ArrayBuffer) {
                    emitPreview(event.data)
                    return
                }
                try {
                    const msg = JSON.parse(String(event.data)) as GestureMessage
                    if (msg.type === 'ready') {
                        setHud((prev) => ({
                            ...prev,
                            rulesAvailable: Boolean(msg.rules),
                            status: 'ready',
                        }))
                    } else if (msg.type === 'state') {
                        handleState(msg)
                    }
                } catch {
                    // 忽略非法消息
                }
            }
            ws.onclose = () => {
                if (disposed) return
                resetControl()
                emitPreview(null)
                setHud((prev) => ({
                    ...prev,
                    status: 'error',
                    error: '手势服务未连接，请确认已通过 start.bat 启动',
                    hand: false,
                    label: null,
                    labelCn: '未检测到手',
                    confidence: 0,
                    dx: 0,
                    dy: 0,
                    swipe: null,
                }))
                retryTimer = window.setTimeout(connect, 1500)
            }
        }
        connect()

        return () => {
            disposed = true
            if (retryTimer !== undefined) window.clearTimeout(retryTimer)
            if (ws) {
                ws.onopen = null
                ws.onmessage = null
                ws.onclose = null
                ws.close()
            }
            emitPreview(null)
            resetControl()
        }
    }, [enabled])

    useEffect(() => {
        return () => {
            resetControl()
        }
    }, [])

    const setGestureEnabled = useCallback((value: boolean) => {
        setEnabled(value)
        setHud((prev) =>
            value
                ? { ...prev, enabled: true }
                : {
                      ...prev,
                      enabled: false,
                      status: 'idle',
                      error: null,
                      hand: false,
                      label: null,
                      labelCn: '未检测到手',
                      confidence: 0,
                      swipe: null,
                      dx: 0,
                      dy: 0,
                  },
        )
    }, [])

    const toggle = useCallback(() => {
        setGestureEnabled(!enabled)
    }, [enabled, setGestureEnabled])

    return { ...hud, toggle, setEnabled: setGestureEnabled }
}
