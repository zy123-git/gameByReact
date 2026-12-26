import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import styles from './gestureMapping.module.css'
import {
    GESTURE_ACTION_BY_ID,
    GESTURE_ACTIONS,
    GESTURE_CATALOG,
    GESTURE_LABELS,
    type GestureLabel,
} from './catalog'
import { useGestureGuideUiStore, useGestureMappingStore } from './store'

/**
 * 手势映射设置弹窗。
 * - 挂载一次即可（已包含在主场景 primary.tsx 中），由 useGestureGuideUiStore.settingsOpen 控制显隐；
 * - 其他界面按钮可调用 `useGestureGuideUiStore.getState().openSettings()` 或 `gestureMappingUi.openSettings()` 打开。
 */
export default function GestureMappingSettings() {
    const open = useGestureGuideUiStore((state) => state.settingsOpen)
    const closeSettings = useGestureGuideUiStore((state) => state.closeSettings)

    const mapping = useGestureMappingStore((state) => state.mapping)
    const hydrate = useGestureMappingStore((state) => state.hydrate)
    const assign = useGestureMappingStore((state) => state.assign)
    const reset = useGestureMappingStore((state) => state.reset)

    const panelRef = useRef<HTMLDivElement>(null)
    const [feedback, setFeedback] = useState<{
        tone: 'swap' | 'updated' | 'reset'
        text: string
    } | null>(null)

    useEffect(() => {
        hydrate()
    }, [hydrate])

    // 关闭弹窗后清空提示，下一次打开时不残留上次操作结果
    useEffect(() => {
        if (!open) setFeedback(null)
    }, [open])

    useEffect(() => {
        if (!open) return
        // 打开后把焦点放到弹窗，确保 Esc 与键盘操作不会落到游戏快捷键上
        const timer = window.setTimeout(() => panelRef.current?.focus(), 0)
        return () => window.clearTimeout(timer)
    }, [open])

    if (!open) return null

    const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        // 弹窗内的键盘事件不冒泡到游戏（避免设置映射时误触「任意键开始 / 空格跳跃」）
        event.stopPropagation()
        if (event.key === 'Escape') {
            event.preventDefault()
            closeSettings()
        }
    }

    const onBackdropMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) closeSettings()
    }

    return (
        <div className={styles.settingsBackdrop} onMouseDown={onBackdropMouseDown} role="presentation">
            <div
                ref={panelRef}
                className={styles.settingsPanel}
                role="dialog"
                aria-modal="true"
                aria-labelledby="gesture-mapping-settings-title"
                tabIndex={-1}
                onKeyDown={onPanelKeyDown}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <header className={styles.panelHeader}>
                    <div className={styles.headerText}>
                        <p className={styles.eyebrow}>手势识别 · 偏好设置</p>
                        <h2 id="gesture-mapping-settings-title" className={styles.title}>
                            手势映射设置
                        </h2>
                        <p className={styles.subtitle}>
                            为 7 个游戏动作指定触发手势，修改即时生效并保存在本机浏览器；若目标手势已被其他动作占用，两者会自动互换。
                        </p>
                    </div>
                    <button
                        type="button"
                        className={styles.closeButton}
                        aria-label="关闭手势映射设置"
                        onClick={(event) => {
                            event.currentTarget.blur()
                            closeSettings()
                        }}
                    >
                        ×
                    </button>
                </header>

                <div className={styles.settingsBody}>
                    {feedback && (
                        <div
                            className={`${styles.feedbackBanner} ${feedback.tone === 'swap' ? styles.feedbackSwap : styles.feedbackInfo}`}
                            role="status"
                            aria-live="polite"
                        >
                            <span className={styles.feedbackTag}>
                                {feedback.tone === 'swap' ? '已互换' : feedback.tone === 'reset' ? '已重置' : '已更新'}
                            </span>
                            <span className={styles.feedbackText}>{feedback.text}</span>
                        </div>
                    )}

                    {GESTURE_ACTIONS.map((action) => {
                        const gesture = mapping[action.id]
                        const gestureMeta = GESTURE_CATALOG[gesture]
                        return (
                            <div key={action.id} className={styles.settingRow} data-action={action.id}>
                                <div className={styles.settingThumb}>
                                    <img
                                        src={gestureMeta.image}
                                        alt={`${gestureMeta.name}手势示例`}
                                        loading="lazy"
                                    />
                                </div>

                                <div className={styles.settingInfo}>
                                    <div className={styles.settingTitleRow}>
                                        <span className={styles.settingName}>{action.name}</span>
                                        <span className={styles.triggerBadge}>{action.trigger}</span>
                                    </div>
                                    <div className={styles.settingDesc}>{action.description}</div>
                                </div>

                                <label className={styles.selectBox}>
                                    <span className={styles.selectLabel}>绑定手势</span>
                                    <select
                                        className={styles.select}
                                        value={gesture}
                                        aria-label={`${action.name} 绑定的手势`}
                                        onChange={(event) => {
                                            const nextGesture = event.target.value as GestureLabel
                                            const nextMeta = GESTURE_CATALOG[nextGesture]
                                            const result = assign(action.id, nextGesture)
                                            event.currentTarget.blur()

                                            if (result.status === 'swapped') {
                                                const other = GESTURE_ACTION_BY_ID[result.swappedActionId]
                                                const previousMeta = GESTURE_CATALOG[result.previousGesture]
                                                setFeedback({
                                                    tone: 'swap',
                                                    text: `「${action.name}」改为「${nextMeta.shortName}」，与「${other.name}」互换：${other.name} 现绑定「${previousMeta.shortName}」。`,
                                                })
                                            } else if (result.status === 'assigned') {
                                                setFeedback({
                                                    tone: 'updated',
                                                    text: `「${action.name}」已绑定为「${nextMeta.shortName}（${nextGesture}）」。`,
                                                })
                                            }
                                        }}
                                    >
                                        {GESTURE_LABELS.map((label) => {
                                            const meta = GESTURE_CATALOG[label]
                                            return (
                                                <option key={label} value={label}>
                                                    {meta.name}（{label}）
                                                </option>
                                            )
                                        })}
                                    </select>
                                </label>
                            </div>
                        )
                    })}

                    <p className={styles.settingNote}>
                        当前参考图来自统一测试集中该手势预测正确、清晰可辨的高置信度样本。未绑定的其余{' '}
                        {GESTURE_LABELS.length - GESTURE_ACTIONS.length} 类手势仍会实时显示在手势 HUD 中，可用于后续扩展。
                    </p>
                </div>

                <footer className={styles.panelFooter}>
                    <div className={styles.footerHint}>
                        默认：<strong>张掌</strong>移动 · <strong>握拳</strong>跳跃 · <strong>拇指向下</strong>重开 ·{' '}
                        <strong>点赞 / OK / 摇滚</strong>使用道具栏
                    </div>
                    <div className={styles.footerActions}>
                        <button
                            type="button"
                            className={styles.ghostButton}
                            onClick={(event) => {
                                event.currentTarget.blur()
                                reset()
                                setFeedback({
                                    tone: 'reset',
                                    text: '已恢复默认手势映射：张掌移动、握拳跳跃、拇指向下重开，点赞 / OK / 摇滚使用道具栏。',
                                })
                            }}
                        >
                            恢复默认
                        </button>
                        <button
                            type="button"
                            className={styles.primaryButton}
                            onClick={(event) => {
                                event.currentTarget.blur()
                                closeSettings()
                            }}
                        >
                            完成
                        </button>
                    </div>
                </footer>
            </div>
        </div>
    )
}
