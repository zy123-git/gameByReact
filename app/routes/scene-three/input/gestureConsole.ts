/**
 * 打开独立手势识别控制面板（http://127.0.0.1:8766/）的统一入口。
 *
 * 复用同一个命名窗口：第一次点击打开面板，之后每次点击只会把已有窗口提到前台；
 * 仅当用户已关闭该窗口（或浏览器未保留引用）时才重新打开，避免反复点按钮叠出多个面板。
 */
export const GESTURE_CONSOLE_URL = 'http://127.0.0.1:8766/'

/** 命名窗口标识：同一名字的 window.open 会复用同一个浏览器窗口/标签页 */
export const GESTURE_CONSOLE_WINDOW_NAME = 'gameByReact-gesture-console'

const WINDOW_FEATURES = 'popup=yes,width=1380,height=940,left=160,top=60'

let consoleWindow: Window | null = null

/** 面板是否已经打开（用于其它界面显示状态，可选） */
export function isGestureConsoleOpen(): boolean {
    return !!consoleWindow && !consoleWindow.closed
}

/**
 * 打开或聚焦手势识别控制面板。
 * 可直接作为 onClick 使用：<button onClick={openGestureConsole}>手势面板</button>
 */
export function openGestureConsole(): void {
    // 1) 之前打开过且未关闭：直接聚焦，不再新开
    if (consoleWindow && !consoleWindow.closed) {
        try {
            consoleWindow.focus()
        } catch {
            // 个别浏览器在失焦状态下 focus 被忽略，忽略即可
        }
        return
    }
    // 2) 首次打开（或上次已被关闭）：按固定窗口名打开
    //    浏览器若仍保留同名窗口，会直接聚焦它而不会新建；closed 后则重新创建
    let opened: Window | null = null
    try {
        opened = window.open(GESTURE_CONSOLE_URL, GESTURE_CONSOLE_WINDOW_NAME, WINDOW_FEATURES)
    } catch {
        opened = null
    }
    if (opened) {
        consoleWindow = opened
        try {
            opened.focus()
        } catch {
            // 忽略
        }
        return
    }
    // 3) 被弹窗拦截兜底：用同名 target 的链接触发（仍复用同名窗口，避免叠多个）
    const link = document.createElement('a')
    link.href = GESTURE_CONSOLE_URL
    link.target = GESTURE_CONSOLE_WINDOW_NAME
    link.rel = 'noreferrer'
    link.click()
}
