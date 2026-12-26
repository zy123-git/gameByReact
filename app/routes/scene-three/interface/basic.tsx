import styles from "./basic.module.css"
import useGame, { MAX_HEALTH, MAX_ITEMS } from "../stroe/useGame"
import { ITEM_INFO, type ItemType } from "../block/items/types"
import { useRef, useEffect, useState } from "react"
import { addEffect } from "@react-three/fiber"
import useItemHotkeys from "../input/useItemHotkeys"
import SignatureForm from "./SignatureForm"
import { GESTURE_CATALOG } from "../gesture-mapping/catalog"
import { useGestureMappingStore } from "../gesture-mapping/store"

// 灰白低多边形爱心：6 个三角切面，灰色阶由浅到深
function LowPolyHeart() {
    return <svg className={styles.heartIcon} viewBox="0 0 32 30" aria-hidden="true">
        <polygon points="16,8 9,3 2,10" fill="#f9fafb" />
        <polygon points="16,8 2,10 8,17" fill="#e5e7eb" />
        <polygon points="16,8 8,17 16,28" fill="#d1d5db" />
        <polygon points="16,8 23,3 30,10" fill="#e5e7eb" />
        <polygon points="16,8 30,10 24,17" fill="#d1d5db" />
        <polygon points="16,8 24,17 16,28" fill="#9ca3af" />
    </svg>
}

export default function Interface(){
    const time = useRef<HTMLSpanElement>(null)
    const speed = useRef<HTMLSpanElement>(null)

    const restart = useGame((state)=>state.restart)
    const backToMenu = useGame((state)=>state.backToMenu)
    const useItem = useGame((state)=>state.useItem)
    const phase = useGame((state)=>state.phase)
    const level = useGame((state)=>state.level)
    const startTime = useGame((state)=>state.startTime)
    const endTime = useGame((state)=>state.endTime)
    const endReason = useGame((state)=>state.endReason)
    const health = useGame((state)=>state.health)
    const inventory = useGame((state)=>state.inventory)
    const invincibleUntil = useGame((state)=>state.invincibleUntil)
    const speedUntil = useGame((state)=>state.speedUntil)
    const obstaclesCleared = useGame((state)=>state.obstaclesCleared)
    const notice = useGame((state)=>state.notice)
    const noticeSeq = useGame((state)=>state.noticeSeq)
    const mapping = useGestureMappingStore((state)=>state.mapping)
    const slotGestures = [mapping.item1, mapping.item2, mapping.item3].map(
        (label)=>GESTURE_CATALOG[label].shortName,
    )
    const restartGestureName = GESTURE_CATALOG[mapping.restart].shortName

    // 拾取提示短暂显示 1.8 秒
    const [showNotice, setShowNotice] = useState(false)
    useEffect(()=>{
        if(!noticeSeq) return
        setShowNotice(true)
        const timer = window.setTimeout(()=>setShowNotice(false), 1800)
        return ()=>window.clearTimeout(timer)
    },[noticeSeq])

    // 仅在增益生效时以 10Hz 刷新倒计时，避免常态重渲染
    const [now, setNow] = useState(0)
    useEffect(()=>{
        if (!invincibleUntil && !speedUntil) return
        setNow(Date.now())
        const timer = window.setInterval(()=>setNow(Date.now()), 100)
        return ()=>window.clearInterval(timer)
    }, [invincibleUntil, speedUntil])

    useItemHotkeys()

    useEffect(()=>{
        let lastUpdate = 0
        let lastTime = ''
        let lastSpeed = ''

        const unsubscribeEffect = addEffect(()=>{
            // 限制为 10Hz，且值变化时才写 DOM，避免每帧触发布局/重绘
            const now = performance.now()
            if (now - lastUpdate < 100) return
            lastUpdate = now

            const state = useGame.getState()

            let elapsedTime = 0

            if(state.phase === 'playing')
                elapsedTime = Date.now() - state.startTime
            else if(state.phase === 'ended')
                elapsedTime = state.endTime - state.startTime

            elapsedTime/=1000
            const temp  = elapsedTime.toFixed(2)

            if(time.current && temp !== lastTime) {
                time.current.textContent = temp
                lastTime = temp
            }

            const speedText = state.speed.toFixed(2)
            if(speed.current && speedText !== lastSpeed) {
                speed.current.textContent = speedText
                lastSpeed = speedText
            }
        })

        return ()=>{
            unsubscribeEffect()
        }
    },[])

    const invincibleLeft = Math.max(0, (invincibleUntil - now) / 1000)
    const speedLeft = Math.max(0, (speedUntil - now) / 1000)

    const endedText =
        endReason === 'fall' ? '掉出赛道，生命归零' :
        endReason === 'health' ? '生命耗尽，挑战失败' :
        '到达终点，挑战成功'

    return <div className={styles.interface}>
        { phase !== 'menu' && <>
        {/* 左上纵向状态栏：生命值在上，道具栏缩小后紧贴其下 */}
        <div className={styles.statusRail}>
            {/* 生命值：100 滴血，撞击 -10，红色爱心 +30 */}
            <div className={styles.hearts}>
                <div className={styles.vitalsRow}>
                    <LowPolyHeart />
                    <span className={styles.heartsLabel}>生命 {health}/{MAX_HEALTH}</span>
                    <div className={styles.hpBar}>
                        <div className={styles.hpFill} style={{ width: `${(health / MAX_HEALTH) * 100}%` }} />
                    </div>
                </div>
                {/* 增益行固定占位，出现/消失不改变卡片尺寸 */}
                <div className={styles.buffRow}>
                    {invincibleLeft > 0 && <span className={styles.buffInvincible}>无敌 {invincibleLeft.toFixed(1)}s</span>}
                    {speedLeft > 0 && <span className={styles.buffSpeed}>加速 {speedLeft.toFixed(1)}s</span>}
                    {obstaclesCleared && <span className={styles.buffClear}>障碍已清除</span>}
                </div>
            </div>

            {/* 道具栏：最多 3 个，手势或点击使用 */}
            <div className={styles.inventory}>
                <div className={styles.inventoryLabel}>道具栏（{inventory.length}/{MAX_ITEMS}）</div>
                <div className={styles.slots}>
                    {Array.from({ length: MAX_ITEMS }, (_, i) => {
                        const item: ItemType | undefined = inventory[i]
                        const info = item ? ITEM_INFO[item] : null
                        return <button
                            key={i}
                            type="button"
                            className={styles.slot}
                            style={info ? { borderColor: info.color, boxShadow: `0 0 8px ${info.color}55` } : undefined}
                            onClick={(event)=>{
                                event.currentTarget.blur()
                                useItem(i)
                            }}
                            disabled={!item || phase !== 'playing'}
                            title={info ? `${info.name}（按键 ${i + 1} / 手势：${slotGestures[i]}）` : '空道具栏'}
                        >
                            <span className={styles.slotIndex}>{i + 1}</span>
                            <span className={styles.slotDot} style={{ background: info?.color ?? 'transparent' }} />
                            <span className={styles.slotName}>{info?.short ?? '空'}</span>
                            <span className={styles.slotGesture}>{slotGestures[i]}</span>
                        </button>
                    })}
                </div>
            </div>
        </div>

        {/* 顶部居中：计时与速度（恢复原有样式与位置） */}
        <div className={styles.hud}>
            <div className={styles.time}>
                <span ref={time}>0.00</span>
                <span className={styles.unit}>s</span>
            </div>
            <div className={styles.speed}>
                <span ref={speed}>0.00</span>
                <span className={styles.unit}>m/s</span>
            </div>
        </div>
        </> }

        {showNotice && notice && <div className={styles.notice}>{notice}</div>}

        {/* 结算遮罩只在 ended 阶段显示；选关界面由 primary 独立挂载，不再经过本组件 */}
        { phase === 'ended' && <div className={styles.stageMask} /> }

        { phase=='ended' && (
            <div className={styles.reset}>
                <div>{ endedText }</div>
                <div className={styles.resetResult}>
                    {endReason === 'finish'
                        ? `关卡：${level.name} ｜ 用时 ${((endTime - startTime) / 1000).toFixed(2)} s ｜ 剩余血量 ${health}`
                        : `关卡：${level.name}`}
                </div>
                {endReason === 'finish' && level.fixed && (
                    <SignatureForm
                        levelId={level.id}
                        timeMs={Math.max(1, endTime - startTime)}
                        health={health}
                    />
                )}
                <div className={styles.resetActions}>
                    <button type="button" className={styles.resetAction} onClick={(e) => { e.currentTarget.blur(); restart() }}>再玩一次</button>
                    <button type="button" className={styles.resetAction} onClick={(e) => { e.currentTarget.blur(); backToMenu() }}>返回选关</button>
                </div>
                <div className={styles.resetHint}>或做「{restartGestureName}」手势重开本关</div>
            </div>
        ) }
        { phase !== 'menu' && <button
            className={styles.restartButton}
            onClick={(event)=>{
                event.currentTarget.blur()
                restart()
            }}
            type="button"
        >重新开始</button> }
    </div>
}
