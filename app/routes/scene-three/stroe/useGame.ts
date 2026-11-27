import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'

export type GameState = {
    blocksCount: number,
    blocksSeed: number,
    startTime: number,
    endTime: number,
    phase: 'ready' | 'playing' | 'ended'
    start: () => void
    restart: () => void
    end: () => void
}

export default create(subscribeWithSelector<GameState>((set) => {
    return {
        blocksCount: 5,
        blocksSeed: 0,
        startTime: 0,
        endTime: 0,
        phase: 'ready',
        start: () => {
            set((state)=>{
                console.log(state.phase)
                if(state.phase=='ready')
                    return {phase: 'playing', startTime: Date.now() }

                return {}
            })
        },
        restart: () => {           
            set((state)=>{ 
                console.log(state.phase)
                if(state.phase=='ended'|| state.phase=='playing')
                    return {phase: 'ready', blocksSeed: Math.random() }

                return {}
            })
        },
        end: () => {
            set((state)=>{ 
                if(state.phase=='playing')
                    return {phase: 'ended',endTime: Date.now() }

                return {}
            })
        },
    }
}))
