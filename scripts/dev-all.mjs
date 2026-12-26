#!/usr/bin/env node
// 一键启动：手势识别 WebSocket 服务 + 游戏开发服务器
// 用法：
//   npm run dev:all       同时启动手势服务与游戏
//   npm run gesture       仅启动手势服务（--gesture-only）

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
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
const gestureOnly = process.argv.includes('--gesture-only')

// 自动探测可用的 Python：项目虚拟环境优先，再扫描常见 conda / Anaconda 环境；
// 只选择已装齐手势识别依赖的解释器（GESTURE_PYTHON 可强制指定）。
function listCandidatePythons() {
    const out = []

    // 项目内虚拟环境优先：.venv-gesture 是本项目使用 GPU 验证的环境
    for (const name of ['.venv-gesture', '.venv']) {
        const candidate = process.platform === 'win32'
            ? path.join(ROOT, name, 'Scripts', 'python.exe')
            : path.join(ROOT, name, 'bin', 'python')
        if (existsSync(candidate)) out.push(candidate)
    }

    if (process.platform === 'win32') {
        const bases = [
            process.env.CONDA_PREFIX,
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Continuum', 'miniconda3'),
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Miniconda3'),
            process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'miniconda3'),
            process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'anaconda3'),
            'C:\\ProgramData\\Anaconda3',
            'C:\\ProgramData\\miniconda3',
            'D:\\Anaconda3',
            'D:\\miniconda3',
        ].filter(Boolean)
        const seen = new Set()
        for (const base of bases) {
            const candidates = [path.join(base, 'python.exe')]
            const envsDir = path.join(base, 'envs')
            if (existsSync(envsDir)) {
                try {
                    for (const name of readdirSync(envsDir)) {
                        candidates.push(path.join(envsDir, name, 'python.exe'))
                    }
                } catch {
                    // 忽略无权限的环境目录
                }
            }
            for (const c of candidates) {
                const key = c.toLowerCase()
                if (!seen.has(key) && existsSync(c)) {
                    seen.add(key)
                    out.push(c)
                }
            }
        }
    }
    out.push(process.platform === 'win32' ? 'python' : 'python3')
    return out
}

function hasGestureDeps(python) {
    const check = spawnSync(
        python,
        ['-c', 'import torch, torchvision, cv2, numpy, websockets, ultralytics'],
        { stdio: 'ignore' },
    )
    return check.status === 0
}

function resolvePython() {
    if (process.env.GESTURE_PYTHON) return process.env.GESTURE_PYTHON
    for (const candidate of listCandidatePythons()) {
        if (hasGestureDeps(candidate)) return candidate
    }
    console.error('[dev:all] 未找到已安装手势识别依赖的 Python 环境。')
    console.error('[dev:all] 请先创建虚拟环境并按 gesture/requirements.txt 安装依赖：')
    console.error('  python -m venv .venv-gesture')
    console.error('  .venv-gesture\\Scripts\\activate   (Linux/macOS: source .venv-gesture/bin/activate)')
    console.error('  pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu   # 有 NVIDIA 显卡可改用 CUDA 源')
    console.error('  pip install -r gesture/requirements.txt')
    console.error('[dev:all] 或使用 GESTURE_PYTHON 指定解释器路径。')
    process.exit(1)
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
                '[dev:all] 请检查：摄像头是否被占用、Python 依赖是否按 gesture/requirements.txt 安装、gesture/models 权重是否完整。',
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
