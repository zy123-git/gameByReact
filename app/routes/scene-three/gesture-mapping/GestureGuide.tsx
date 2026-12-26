import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import styles from './gestureMapping.module.css'
import {
    GESTURE_ACTIONS,
    GESTURE_CATALOG,
    formatGestureConfidence,
} from './catalog'
import {
    useGestureGuideUiStore,
    useGestureMappingStore,
} from './store'
import useGame from '../stroe/useGame'

/**
 * 手势功能速览（默认收起为右下角快捷入口，点击可随时打开查看当前映射）。
 * - 挂载一次即可（primary.tsx 中已挂载）；
 * - 离开游玩阶段自动收起，避免遮挡选关/结算界面；
 * - 其他按钮可调用 `gestureMappingUi.openGuide()` / `gestureMappingUi.toggleGuide()` 控制。
 */
export default function GestureGuide() {
    const phase = useGame((state) => state.phase)
    const guideOpen = useGestureGuideUiStore((state) => state.guideOpen)
    const openGuide = useGestureGuideUiStore((state) => state.openGuide)
    const closeGuide = useGestureGuideUiStore((state) => state.closeGuide)
    const openSettings = useGestureGuideUiStore((state) => state.openSettings)

    const mapping = useGestureMappingStore((state) => state.mapping)
    const hydrate = useGestureMappingStore((state) => state.hydrate)

    const panelRef = useRef<HTMLElement>(null)

    useEffect(() => {
        hydrate()
    }, [hydrate])

    // 离开游玩阶段（选关 / 结算）时自动收起速览，避免遮挡选关与结算界面；游玩中可通过右下角入口随时打开
    useEffect(() => {
        if (phase !== 'playing') closeGuide()
    }, [phase, closeGuide])

    useEffect(() => {
        if (!guideOpen) return
        // 让面板接管焦点，Esc 可以收起而不触发游戏快捷键
        const timer = window.setTimeout(() => panelRef.current?.focus({ preventScroll: true }), 0)
        return () => window.clearTimeout(timer)
    }, [guideOpen, phase])

    // 选关页面通过顶部按钮打开（不显示右下角浮动入口）；游玩/结算阶段由右下角入口打开

    const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        closeGuide()
    }

    const onBackdropMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) closeGuide()
    }

    return (
        <>
            {!guideOpen && phase !== 'menu' && (
                <div className={styles.dock} role="group" aria-label="手势指南与映射设置快捷入口">
                    <button
                        type="button"
                        className={`${styles.dockButton} ${styles.dockButtonPrimary}`}
                        onClick={(event) => {
                            event.currentTarget.blur()
                            openGuide()
                        }}
                    >
                        <span className={styles.dockDot} aria-hidden="true" />
                        手势指南
                    </button>
                    <button
                        type="button"
                        className={styles.dockButton}
                        onClick={(event) => {
                            event.currentTarget.blur()
                            openSettings()
                        }}
                    >
                        映射设置
                    </button>
                </div>
            )}

            {guideOpen && (
                <div
                    className={styles.backdrop}
                    role="presentation"
                    onMouseDown={onBackdropMouseDown}
                >
                    <section
                        ref={panelRef}
                        className={`${styles.guidePanel} ${styles.guidePanelFloating}`}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="gesture-guide-title"
                        tabIndex={-1}
                        onKeyDown={onPanelKeyDown}
                        onMouseDown={(event) => event.stopPropagation()}
                    >
                        <header className={styles.panelHeader}>
                            <div className={styles.headerText}>
                                <p className={styles.eyebrow}>手势功能一览</p>
                                <h2 id="gesture-guide-title" className={styles.title}>
                                    当前手势映射
                                </h2>
                                <p className={styles.subtitle}>
                                    每个手势旁的图片优先取自统一测试集中该手势<strong>预测正确、清晰可辨的最高置信度样本</strong>，角标为置信度；
                                    映射可在「手势映射设置」中随时调整，修改立即生效。
                                </p>
                            </div>
                            <button
                                type="button"
                                className={styles.closeButton}
                                aria-label="收起手势速览"
                                onClick={(event) => {
                                    event.currentTarget.blur()
                                    closeGuide()
                                }}
                            >
                                ×
                            </button>
                        </header>

                        <div className={styles.guideBody}>
                            <div className={styles.guideGrid}>
                                {GESTURE_ACTIONS.map((action) => {
                                    const gesture = mapping[action.id]
                                    const meta = GESTURE_CATALOG[gesture]
                                    return (
                                        <article
                                            key={action.id}
                                            className={styles.guideCard}
                                            data-action={action.id}
                                            data-gesture={gesture}
                                        >
                                            <div
                                                className={styles.guideCardImage}
                                                title={`${meta.name}（${gesture}）\n数据集样本：${meta.sample}\n测试集预测置信度：${formatGestureConfidence(meta.confidence)}`}
                                            >
                                                <img
                                                    src={meta.image}
                                                    alt={`${meta.name}手势示例`}
                                                    loading="lazy"
                                                />
                                                <span className={styles.confidenceBadge}>
                                                    {formatGestureConfidence(meta.confidence)}
                                                </span>
                                            </div>

                                            <div className={styles.guideCardBody}>
                                                <div className={styles.guideGestureRow}>
                                                    <span className={styles.guideGestureName}>
                                                        {meta.shortName}
                                                    </span>
                                                    <span className={styles.gestureTag}>{gesture}</span>
                                                </div>
                                                <div className={styles.guideActionRow}>
                                                    <span className={styles.guideActionName}>
                                                        {action.name}
                                                    </span>
                                                    <span className={styles.triggerBadge}>
                                                        {action.trigger}
                                                    </span>
                                                </div>
                                                <p className={styles.guideDesc}>{action.description}</p>
                                            </div>
                                        </article>
                                    )
                                })}
                            </div>
                        </div>

                        <footer className={styles.panelFooter}>
                            <div className={styles.footerHint}>
                                共 <strong>{GESTURE_ACTIONS.length}</strong> 项动作 ·
                                图片角标为该手势样本的模型置信度
                            </div>
                            <div className={styles.footerActions}>
                                <button
                                    type="button"
                                    className={styles.secondaryButton}
                                    onClick={(event) => {
                                        event.currentTarget.blur()
                                        openSettings()
                                    }}
                                >
                                    自定义手势映射
                                </button>
                                <button
                                    type="button"
                                    className={styles.primaryButton}
                                    onClick={(event) => {
                                        event.currentTarget.blur()
                                        closeGuide()
                                    }}
                                >
                                    收起
                                </button>
                            </div>
                        </footer>
                    </section>
                </div>
            )}
        </>
    )
}
