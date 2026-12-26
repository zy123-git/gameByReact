import { useEffect, useRef, type CSSProperties } from 'react'
import useGame from '../stroe/useGame'
import useGesture, { subscribeGesturePreview } from './useGesture'
import { openGestureConsole } from './gestureConsole'
import { GESTURE_CATALOG, type GestureLabel } from '../gesture-mapping/catalog'
import { useGestureMappingStore } from '../gesture-mapping/store'

const panelStyle: CSSProperties = {
    position: 'fixed',
    right: 16,
    bottom: 16,
    width: 'clamp(168px, 15vw, 196px)',
    padding: 12,
    borderRadius: 'var(--hud-radius, 14px)',
    background: 'var(--hud-surface, rgba(0, 0, 0, 0.12))',
    border: 'none',
    color: '#e5e7eb',
    fontFamily: '"ChillCalligraphy", "Microsoft YaHei", sans-serif',
    fontSize: 12,
    lineHeight: 1.5,
    zIndex: 'var(--z-gesture, 20)',
}

const headerStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
}

const buttonStyle: CSSProperties = {
    cursor: 'pointer',
    border: 'none',
    borderRadius: 8,
    padding: '4px 10px',
    fontSize: 12,
    fontWeight: 600,
    color: '#06231c',
    background: 'linear-gradient(135deg, #5eead4, #34d399)',
}

const linkStyle: CSSProperties = {
    display: 'block',
    width: '100%',
    marginTop: 6,
    padding: '4px 8px',
    borderRadius: 8,
    border: '1px solid rgba(94, 234, 212, 0.35)',
    background: 'rgba(94, 234, 212, 0.06)',
    color: '#5eead4',
    textAlign: 'center',
    textDecoration: 'none',
    fontFamily: 'inherit',
    fontSize: 11,
    cursor: 'pointer',
}

const barTrackStyle: CSSProperties = {
    height: 4,
    borderRadius: 2,
    background: 'rgba(255, 255, 255, 0.12)',
    overflow: 'hidden',
    marginTop: 4,
}

const resultRowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
}

const coordStyle: CSSProperties = {
    color: '#9ca3af',
    fontSize: 11,
    lineHeight: 1.5,
}

const detailsStyle: CSSProperties = {
    marginTop: 8,
    color: '#9ca3af',
    fontSize: 11,
}

const summaryStyle: CSSProperties = {
    cursor: 'pointer',
    color: '#cbd5e1',
    fontSize: 11,
    userSelect: 'none',
}

const hintStyle: CSSProperties = {
    marginTop: 6,
    lineHeight: 1.6,
}

const padStyle: CSSProperties = {
    position: 'relative',
    width: 44,
    height: 44,
    borderRadius: 8,
    background: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    flexShrink: 0,
}

const padDotStyle: CSSProperties = {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: '#5eead4',
    boxShadow: '0 0 8px rgba(94, 234, 212, 0.8)',
    transform: 'translate(-50%, -50%)',
}

const previewWrapStyle: CSSProperties = {
    position: 'relative',
    width: '100%',
    aspectRatio: '4 / 3',
    borderRadius: 8,
    overflow: 'hidden',
    background: '#0b1020',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    marginBottom: 6,
}

const previewCanvasStyle: CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: 'contain',
    display: 'none',
}

const previewPlaceholderStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#6b7280',
    fontSize: 11,
}

const STATUS_COLOR = {
    idle: '#9ca3af',
    connecting: '#fbbf24',
    ready: '#34d399',
    error: '#f87171',
} as const

type Props = {
    /** 选关页面隐藏手势控制面板，但保持组件挂载以避免 WebSocket 断开重连 */
    visible?: boolean
}

export default function GestureHud({ visible = true }: Props) {
    // 手势状态只保存在 HUD 这个叶子组件内，避免每次识别结果更新都重渲染整个 3D 场景
    const {
        enabled,
        status,
        error,
        hand,
        labelCn,
        confidence,
        dx,
        dy,
        toggle,
    } = useGesture()
    const phase = useGame((state) => state.phase)
    const mapping = useGestureMappingStore((state) => state.mapping)
    const gestureName = (label: GestureLabel) => GESTURE_CATALOG[label].shortName
    const previewRef = useRef<HTMLCanvasElement>(null)
    const placeholderRef = useRef<HTMLDivElement>(null)

    // 预览帧用 createImageBitmap 在后台线程解码后画到 canvas，不经过 React state
    useEffect(() => {
        if (!enabled) return
        const canvas = previewRef.current
        if (!canvas) return
        canvas.style.display = 'none'
        if (placeholderRef.current) placeholderRef.current.style.display = 'flex'

        let cancelled = false
        let busy = false
        let pending: ArrayBuffer | null = null

        const draw = async (buffer: ArrayBuffer) => {
            if (busy) {
                pending = buffer
                return
            }
            busy = true
            try {
                const bitmap = await createImageBitmap(new Blob([buffer], { type: 'image/jpeg' }))
                const el = previewRef.current
                if (el && !cancelled) {
                    if (el.width !== bitmap.width || el.height !== bitmap.height) {
                        el.width = bitmap.width
                        el.height = bitmap.height
                    }
                    el.getContext('2d')?.drawImage(bitmap, 0, 0)
                    el.style.display = 'block'
                    if (placeholderRef.current) placeholderRef.current.style.display = 'none'
                }
                bitmap.close()
            } catch {
                // 忽略单帧解码失败
            } finally {
                busy = false
                if (pending && !cancelled) {
                    const next = pending
                    pending = null
                    void draw(next)
                }
            }
        }

        const unsubscribe = subscribeGesturePreview((data) => {
            if (cancelled) return
            if (!data) {
                const el = previewRef.current
                if (el) el.style.display = 'none'
                if (placeholderRef.current) placeholderRef.current.style.display = 'flex'
                return
            }
            void draw(data)
        })

        return () => {
            cancelled = true
            unsubscribe()
        }
    }, [enabled])

    const showResult = enabled && status === 'ready'
    const dotLeft = `${50 + Math.max(-1, Math.min(1, dx)) * 42}%`
    const dotTop = `${50 - Math.max(-1, Math.min(1, dy)) * 42}%`

    return (
        <div
            style={visible ? panelStyle : { ...panelStyle, display: 'none' }}
            aria-hidden={!visible}
        >
            <div style={headerStyle}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>手势控制</span>
                <button type="button" style={buttonStyle} onClick={toggle}>
                    {enabled ? '关闭' : '开启'}
                </button>
            </div>

            {enabled && (
                <>
                    {status === 'error' && error && (
                        <div style={{ color: STATUS_COLOR.error, marginTop: 4, fontSize: 11 }}>
                            {error}
                        </div>
                    )}

                    {status !== 'error' && (
                        <>
                            <div style={previewWrapStyle}>
                                <canvas
                                    ref={previewRef}
                                    style={previewCanvasStyle}
                                />
                                <div ref={placeholderRef} style={previewPlaceholderStyle}>
                                    {status === 'ready' ? '等待画面…' : '连接手势服务中…'}
                                </div>
                            </div>
                            <div style={resultRowStyle}>
                                <span style={{ fontWeight: 600 }}>
                                    {showResult ? (hand ? labelCn : '未检测到手') : '连接手势服务中…'}
                                </span>
                                <span style={{ color: STATUS_COLOR[status] }}>
                                    {showResult && hand ? `${Math.round(confidence * 100)}%` : ''}
                                </span>
                            </div>
                            <div style={barTrackStyle}>
                                <div
                                    style={{
                                        height: '100%',
                                        width: `${showResult && hand ? Math.round(confidence * 100) : 0}%`,
                                        borderRadius: 2,
                                        background: 'linear-gradient(90deg, #34d399, #5eead4)',
                                        transition: 'width 0.12s linear',
                                    }}
                                />
                            </div>

                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 10,
                                    marginTop: 8,
                                }}
                            >
                                <div style={padStyle}>
                                    <div style={{ ...padDotStyle, left: dotLeft, top: dotTop }} />
                                </div>
                                <div style={coordStyle}>
                                    <div>移动 X {dx.toFixed(2)}</div>
                                    <div>移动 Z {dy.toFixed(2)}</div>
                                </div>
                            </div>

                            <details style={detailsStyle}>
                                <summary style={summaryStyle}>手势说明</summary>
                                <div style={hintStyle}>
                                    {phase === 'playing' ? (
                                        <>
                                            移动：{gestureName(mapping.move)}（四边 3/7 区域）｜跳跃：{gestureName(mapping.jump)}
                                            <br />
                                            重新开始：{gestureName(mapping.restart)}
                                            <br />
                                            道具栏 1 / 2 / 3：{gestureName(mapping.item1)} / {gestureName(mapping.item2)} / {gestureName(mapping.item3)}（或按键 1 / 2 / 3）
                                        </>
                                    ) : phase === 'menu' ? (
                                        <span style={{ color: '#fbbf24' }}>
                                            做「{gestureName(mapping.start)}」手势，或在选关界面点「开始游戏」进入当前关卡
                                        </span>
                                    ) : (
                                        <span style={{ color: '#fbbf24' }}>
                                            本局已结束，点击「重新开始」或做「{gestureName(mapping.restart)}」手势
                                        </span>
                                    )}
                                </div>
                            </details>
                        </>
                    )}

                    <button
                        type="button"
                        onClick={openGestureConsole}
                        title="同一窗口复用：多次点击只会聚焦已打开的手势面板"
                        style={linkStyle}
                    >
                        打开手势面板（预览 / 换模型 / 调阈值）
                    </button>
                </>
            )}

            {!enabled && (
                <div style={{ color: '#9ca3af', fontSize: 11 }}>
                    点击「开启」后连接本地手势服务；键盘仍可正常使用。
                    <button
                        type="button"
                        onClick={openGestureConsole}
                        title="同一窗口复用：多次点击只会聚焦已打开的手势面板"
                        style={linkStyle}
                    >
                        打开独立手势面板
                    </button>
                </div>
            )}
        </div>
    )
}
