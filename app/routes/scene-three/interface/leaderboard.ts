// 排行榜 HTTP API 客户端。
// 默认走同源 /api（由 vite.config.ts 代理到手势服务的控制面板端口，默认 8766）；
// 生产部署到别的地址时，可设置 VITE_LEADERBOARD_API 指向完整 API 基址，例如
// VITE_LEADERBOARD_API=http://127.0.0.1:8766/api
//
// 服务端实现见 gesture/leaderboard_db.py 与 gesture/leaderboard_api.py，
// 数据库文件默认位于 data/leaderboard.sqlite3。

export type LeaderboardEntry = {
    id: number
    levelId: string
    playerName: string
    timeMs: number
    health: number
    createdAt: number
}

export type LeaderboardRecords = Record<string, LeaderboardEntry[]>

export type ScoreSubmission = {
    levelId: string
    playerName: string
    timeMs: number
    health: number
}

const API_BASE = (import.meta.env.VITE_LEADERBOARD_API as string | undefined)?.replace(/\/+$/, '') ?? '/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response
    try {
        response = await fetch(`${API_BASE}${path}`, {
            ...init,
            headers: { 'Content-Type': 'application/json', ...init?.headers },
        })
    } catch {
        throw new Error('排行榜服务未启动，请通过 start.bat 或 npm run dev:all 启动')
    }
    const data = await response.json().catch(() => null)
    if (!response.ok || !data?.ok) {
        throw new Error(data?.error ?? `排行榜请求失败（HTTP ${response.status}）`)
    }
    return data as T
}

export function fetchLeaderboards(): Promise<{ ok: boolean; records: LeaderboardRecords }> {
    return request('/leaderboard')
}

export function submitScore(
    submission: ScoreSubmission,
): Promise<{ ok: boolean; rank: number | null; records: LeaderboardEntry[] }> {
    return request('/leaderboard', {
        method: 'POST',
        body: JSON.stringify(submission),
    })
}

export function formatTime(timeMs: number): string {
    return `${(timeMs / 1000).toFixed(2)} s`
}
