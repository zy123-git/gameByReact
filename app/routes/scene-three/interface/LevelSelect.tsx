import { useCallback, useEffect, useState } from 'react'
import { FIXED_LEVELS, RANDOM_LEVEL_ID, type LevelDef } from '../levels'
import useGame from '../stroe/useGame'
import { fetchLeaderboards, formatTime, type LeaderboardRecords } from './leaderboard'
import { GESTURE_CATALOG } from '../gesture-mapping/catalog'
import { useGestureGuideUiStore, useGestureMappingStore } from '../gesture-mapping/store'
import styles from './LevelSelect.module.css'

const RANDOM_CARD: LevelDef = {
    id: RANDOM_LEVEL_ID,
    name: '随机关卡',
    subtitle: '每次地形都不同，不计入排行榜',
    seed: 0,
    count: 20,
    difficulty: '随机',
    fixed: false,
}

const CARDS: readonly LevelDef[] = [...FIXED_LEVELS, RANDOM_CARD]

export default function LevelSelect() {
    const selectedLevelId = useGame((state) => state.selectedLevelId)
    const selectLevel = useGame((state) => state.selectLevel)
    const startLevel = useGame((state) => state.startLevel)
    const openGuide = useGestureGuideUiStore((state) => state.openGuide)
    const openSettings = useGestureGuideUiStore((state) => state.openSettings)
    const startGesture = useGestureMappingStore((state) => state.mapping.start)
    const startGestureName = GESTURE_CATALOG[startGesture].shortName

    const [records, setRecords] = useState<LeaderboardRecords>({})
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)

    const reload = useCallback(async () => {
        setLoading(true)
        try {
            const data = await fetchLeaderboards()
            setRecords(data.records ?? {})
            setError('')
        } catch (err) {
            setError(err instanceof Error ? err.message : '排行榜加载失败')
        } finally {
            setLoading(false)
        }
    }, [])

    // 每次进入独立选关界面时从 SQLite 数据库重新读取成绩，保证刚签名的纪录立刻可见
    useEffect(() => { void reload() }, [reload])

    // Enter 快捷开始选中关卡（输入框聚焦时不触发）；不做「任意键开始」，避免方向键浏览时误开局
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.code !== 'Enter') return
            const target = event.target as HTMLElement | null
            if (target?.closest("input, textarea, select, [contenteditable='true']")) return
            event.preventDefault()
            startLevel(useGame.getState().selectedLevelId)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [startLevel])

    const selected = CARDS.find((card) => card.id === selectedLevelId) ?? CARDS[0]
    const selectedIndex = CARDS.findIndex((card) => card.id === selected.id)
    const levelRecords = selected.fixed ? (records[selected.id] ?? []) : []

    return <div className={styles.overlay}>
        <div className={styles.shell}>
            <header className={styles.header}>
                <div className={styles.brand}>
                    <h1 className={styles.title}>手势控制 · 3D 滚球</h1>
                    <p className={styles.subtitle}>选择关卡，点击开始游戏、按 Enter 或做「{startGestureName}」手势出发</p>
                </div>
                <div className={styles.headerActions}>
                    <button
                        type="button"
                        className={styles.toolButton}
                        onClick={(e) => { e.currentTarget.blur(); openGuide() }}
                    >
                        手势指南
                    </button>
                    <button
                        type="button"
                        className={styles.toolButton}
                        onClick={(e) => { e.currentTarget.blur(); openSettings() }}
                    >
                        映射设置
                    </button>
                </div>
            </header>

            <main className={styles.main}>
                <section className={styles.levels}>
                    <div className={styles.sectionHead}>
                        <h2 className={styles.sectionTitle}>关卡选择</h2>
                        <span className={styles.sectionMeta}>5 个固定关卡 · 1 个随机关卡</span>
                    </div>
                    <div className={styles.cards}>
                        {CARDS.map((card, index) => {
                            const active = card.id === selected.id
                            return <button
                                key={card.id}
                                type="button"
                                aria-pressed={active}
                                className={`${styles.card} ${active ? styles.cardActive : ''} ${card.fixed ? '' : styles.cardRandom}`}
                                onClick={(e) => {
                                    e.currentTarget.blur()
                                    selectLevel(card.id)
                                }}
                            >
                                <div className={styles.cardTop}>
                                    <span className={styles.cardIndex}>{card.fixed ? `0${index + 1}` : '∞'}</span>
                                    <span className={styles.cardDifficulty}>{card.difficulty}</span>
                                </div>
                                <div className={styles.cardBody}>
                                    <div className={styles.cardName}>{card.name}</div>
                                    <div className={styles.cardSubtitle}>{card.subtitle}</div>
                                </div>
                                <div className={styles.cardMeta}>{card.fixed ? `${card.count} 格 · 固定地形` : '随机地形 · 不记榜'}</div>
                            </button>
                        })}
                    </div>
                </section>

                <aside className={styles.detail}>
                    <div className={styles.detailHead}>
                        <span className={styles.detailBadge}>
                            {selected.fixed ? `第 ${selectedIndex + 1} 关` : '∞ 随机挑战'}
                        </span>
                        <h2 className={styles.detailName}>{selected.name}</h2>
                        <p className={styles.detailSubtitle}>{selected.subtitle}</p>
                        <div className={styles.detailMeta}>
                            <span>难度 · {selected.difficulty}</span>
                            <span>{selected.count} 格</span>
                            <span>{selected.fixed ? '固定地形' : '随机地形 · 不计榜'}</span>
                        </div>
                    </div>

                    <button
                        type="button"
                        className={styles.startButton}
                        onClick={(e) => { e.currentTarget.blur(); startLevel(selected.id) }}
                    >
                        开始游戏
                        <span className={styles.startLevelName}>{selected.name}</span>
                    </button>
                    <p className={styles.startHint}>按 Enter 或做「{startGestureName}」手势也可开始</p>

                    <div className={styles.divider} />

                    <section className={styles.leaderboard}>
                        <div className={styles.leaderboardHead}>
                            <h2 className={styles.sectionTitle}>
                                {selected.fixed ? `${selected.name} · 排行榜` : '排行榜'}
                            </h2>
                            <button
                                type="button"
                                className={styles.refreshButton}
                                onClick={(e) => { e.currentTarget.blur(); void reload() }}
                                disabled={loading}
                            >
                                {loading ? '刷新中…' : '刷新'}
                            </button>
                        </div>
                        {error && <div className={styles.error}>{error}</div>}
                        {selected.fixed ? (
                            levelRecords.length === 0 ? (
                                <div className={styles.empty}>暂无通关纪录，成为第一个通关的玩家吧！</div>
                            ) : (
                                <div className={styles.tableWrap}>
                                    <table className={styles.table}>
                                        <thead>
                                            <tr>
                                                <th>名次</th>
                                                <th>玩家</th>
                                                <th>通关时间</th>
                                                <th>剩余血量</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {levelRecords.map((entry, i) => (
                                                <tr key={entry.id ?? `${entry.createdAt}-${i}`}>
                                                    <td className={styles.rank}>{i + 1}</td>
                                                    <td>{entry.playerName}</td>
                                                    <td>{formatTime(entry.timeMs)}</td>
                                                    <td>{entry.health}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )
                        ) : (
                            <div className={styles.empty}>随机关卡地形每次都不同，成绩不计入排行榜。<br />选择左侧任意固定关卡查看通关纪录。</div>
                        )}
                    </section>
                </aside>
            </main>

            <footer className={styles.footer}>
                <span>键盘：WASD / 方向键移动、空格跳跃、1 / 2 / 3 使用道具</span>
                <span className={styles.footerSep} aria-hidden="true">·</span>
                <span>手势：张掌移动、握拳跳跃、拇指向下重新开始</span>
            </footer>
        </div>
    </div>
}
