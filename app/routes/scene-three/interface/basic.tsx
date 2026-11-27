import styles from "./basic.module.css"
import useGame from "../stroe/useGame"
import { useRef, useEffect } from "react"
import { addEffect } from "@react-three/fiber"

export default function Interface(){
    const time = useRef<HTMLDivElement>(null)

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
        })

        return ()=>{
            unsubscribeEffect()
        }
    },[])

    return <div className={styles.interface}>
        
        <div ref={time} className={styles.time}>0.00</div>
        { phase=='ended' && <div className={styles.reset} onClick={restart}>再来</div> }
    </div>
}
