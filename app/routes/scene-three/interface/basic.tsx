import styles from "./basic.module.css"
import useGame from "../stroe/useGame"
import { useRef, useEffect } from "react"
import { addEffect } from "@react-three/fiber"

export default function Interface(){
    const time = useRef<HTMLSpanElement>(null)
    const speed = useRef<HTMLSpanElement>(null)

    const restart = useGame((state)=>state.restart)
    const start = useGame((state)=>state.start)
    const phase = useGame((state)=>state.phase)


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

    return <div className={styles.interface}>
        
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
        { phase=='ready' && (
            <div className={styles.start} onClick={start}>
                点击开始
                <div className={styles.startHint}>或按任意键（WASD / 方向键 / 空格）</div>
            </div>
        ) }
        { phase=='ended' && <div className={styles.reset} onClick={restart}>再来</div> }
    </div>
}
