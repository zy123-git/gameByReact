#!/usr/bin/env node
// 一键启动：手势识别 WebSocket 服务 + 游戏开发服务器
// 用法：
//   npm run dev:all       同时启动手势服务与游戏
//   npm run gesture       仅启动手势服务（--gesture-only）

import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const GESTURE_HOST = process.env.GESTURE_HOST ?? '127.0.0.1'
const GESTURE_PORT = Number(process.env.GESTURE_PORT ?? 8765)
const CAMERA_INDEX = process.env.GESTURE_CAMERA ?? '0'
const START_TIMEOUT_MS = Number(process.env.GESTURE_START_TIMEOUT ?? 90000)
// 候选 Python 环境：优先本机可用的手势识别环境，兼容原作者路径
const PYTHON_CANDIDATES = [
    'D:\\Anaconda3\\envs\\gesture14\\python.exe',
    'C:\\Users\\hs\\miniconda3\\envs\\cv\\python.exe',
]
const gestureOnly = process.argv.includes('--gesture-only')

function resolvePython() {
    for (const candidate of [process.env.GESTURE_PYTHON, ...PYTHON_CANDIDATES]) {
        if (candidate && existsSync(candidate)) return candidate
    }
    return process.platform === 'win32' ? 'python' : 'python3'
}

function waitForPort(host, port, timeoutMs, child) {
    const startedAt = Date.now()
    return new Promise((resolve, reject) => {
        let settled = false
        let timer = null
        const finish = (err) => {
            if (settled) return
            settled = true
            if (timer) clearTimeout(timer)
            if (err) reject(err)
            else resolve()
        }
        const attempt = () => {
            if (settled) return
            if (child.exitCode !== null) {
                finish(new Error(`手势服务已退出（退出码 ${child.exitCode}）`))
                return
            }
            const socket = net.connect({ host, port })
            socket.once('connect', () => {
                socket.destroy()
                finish()
            })
            socket.once('error', () => {
                socket.destroy()
                if (Date.now() - startedAt > timeoutMs) {
                    finish(new Error(`等待手势服务就绪超时（${Math.round(timeoutMs / 1000)} 秒）`))
                } else {
                    timer = setTimeout(attempt, 300)
                }
            })
        }
        timer = setTimeout(attempt, 300)
    })
}

function killTree(child) {
    if (!child || child.exitCode !== null) return
    if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
        try {
            child.kill('SIGTERM')
        } catch {
            // 忽略
        }
    }
}

let bridge = null
let vite = null
let shuttingDown = false

function shutdown(code = 0) {
    if (shuttingDown) return
    shuttingDown = true
    killTree(vite)
    killTree(bridge)
    process.exit(code)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

async function main() {
    const python = resolvePython()
    console.log(`[dev:all] Python: ${python}`)
    console.log('[dev:all] 正在启动手势识别服务（首次加载模型约需 20~30 秒）...')

    bridge = spawn(
        python,
        [
            'gesture/bridge_server.py',
            '--host',
            GESTURE_HOST,
            '--port',
            String(GESTURE_PORT),
            '--camera',
            CAMERA_INDEX,
        ],
        { cwd: ROOT, stdio: 'inherit' },
    )
    bridge.on('exit', (code) => {
        if (shuttingDown) return
        console.error(`[dev:all] 手势服务退出（code=${code ?? 'null'}），停止游戏服务器`)
        shutdown(code ?? 1)
    })

    try {
        await waitForPort(GESTURE_HOST, GESTURE_PORT, START_TIMEOUT_MS, bridge)
    } catch (err) {
        if (!shuttingDown) {
            console.error(`[dev:all] ${err.message}`)
            console.error(
                '[dev:all] 请检查：摄像头是否被占用、cv 环境是否已安装依赖（websockets 等）、gesture/models 是否完整。',
            )
            shutdown(1)
        }
        return
    }

    console.log(`[dev:all] 手势服务已就绪: ws://${GESTURE_HOST}:${GESTURE_PORT}`)
    if (gestureOnly) {
        console.log('[dev:all] 仅手势服务模式，按 Ctrl+C 停止')
        return
    }

    console.log('[dev:all] 正在启动游戏开发服务器...')
    // 直接用当前 Node 运行 react-router CLI，避免 Windows 下 .cmd 需要 shell
    const reactRouterBin = path.join(ROOT, 'node_modules', '@react-router', 'dev', 'bin.cjs')
    vite = spawn(process.execPath, [reactRouterBin, 'dev'], {
        cwd: ROOT,
        stdio: 'inherit',
    })
    vite.on('exit', (code) => {
        if (shuttingDown) return
        console.log(`[dev:all] 游戏开发服务器退出（code=${code ?? 'null'}）`)
        shutdown(code ?? 0)
    })
}

main()
