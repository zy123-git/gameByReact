import { useEffect } from 'react'
import useGame from '../stroe/useGame'

// 键盘 1 / 2 / 3（含小键盘）对应道具栏 1 / 2 / 3，与手势点赞 / OK / 摇滚等价
export function slotFromKeyCode(code: string): number {
    switch (code) {
        case 'Digit1':
        case 'Numpad1':
            return 0
        case 'Digit2':
        case 'Numpad2':
            return 1
        case 'Digit3':
        case 'Numpad3':
            return 2
        default:
            return -1
    }
}

export default function useItemHotkeys() {
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
            const slot = slotFromKeyCode(e.code)
            if (slot < 0) return
            if (useGame.getState().phase !== 'playing') return
            useGame.getState().useItem(slot)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [])
}
