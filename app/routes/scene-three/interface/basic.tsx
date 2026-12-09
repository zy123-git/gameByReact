import styles from "./basic.module.css"
import useGame from "../stroe/useGame"
import { useRef, useEffect } from "react"
import { addEffect } from "@react-three/fiber"

export default function Interface(){
    const time = useRef<HTMLSpanElement>(null)
    const speed = useRef<HTMLSpanElement>(null)

    const restart = useGame((state)=>state.restart)
    const phase = useGame((state)=>state.phase)


    useEffect(()=>{
        const unsubscribeEffect = addEffect(()=>{
            const state = useGame.getState()

            let elapsedTime = 0

            if(state.phase === 'playing')
                elapsedTime = Date.now() - state.startTime
            else if(state.phase === 'ended')
                elapsedTime = state.endTime - state.startTime

            elapsedTime/=1000
            const temp  = elapsedTime.toFixed(2)

            if(time.current)
                time.current.textContent = temp

            if(speed.current)
                speed.current.textContent = state.speed.toFixed(2)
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
        { phase=='ended' && <div className={styles.reset} onClick={restart}>再来</div> }
    </div>
}
