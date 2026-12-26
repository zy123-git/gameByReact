import { useState, type FormEvent } from 'react'
import { submitScore } from './leaderboard'
import styles from './basic.module.css'

// 仅记住上次填写的昵称作为输入框默认值，方便连续挑战；不存在“切换用户”概念，
// 每次通关都可以签任意名字，所有成绩统一写入 SQLite 数据库文件。
const LAST_NAME_KEY = 'gesture_roll_last_name'

function readLastName(): string {
    if (typeof window === 'undefined') return ''
    try {
        return window.localStorage.getItem(LAST_NAME_KEY) ?? ''
    } catch {
        return ''
    }
}

type Props = {
    levelId: string
    timeMs: number
    health: number
}

export default function SignatureForm({ levelId, timeMs, health }: Props) {
    const [name, setName] = useState(readLastName)
    const [status, setStatus] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle')
    const [rank, setRank] = useState<number | null>(null)
    const [error, setError] = useState('')

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault()
        const playerName = name.trim()
        if (!playerName || status === 'submitting') return
        setStatus('submitting')
        setError('')
        try {
            const result = await submitScore({ levelId, playerName, timeMs, health })
            setRank(result.rank)
            setStatus('done')
            try {
                window.localStorage.setItem(LAST_NAME_KEY, playerName)
            } catch {
                // 隐私模式下忽略，不影响成绩已写入数据库
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : '签名失败，请重试')
            setStatus('error')
        }
    }

    if (status === 'done') {
        return <div className={styles.signed}>
            {rank ? `签名成功！本关第 ${rank} 名` : '签名成功！成绩已写入数据库（未进前 10）'}
        </div>
    }

    return <form className={styles.signature} onSubmit={handleSubmit}>
        <div className={styles.signatureTitle}>签上你的名字，记录本次通关</div>
        <div className={styles.signatureRow}>
            <input
                className={styles.signatureInput}
                type="text"
                value={name}
                maxLength={16}
                placeholder="输入昵称（最多 16 字）"
                onChange={(e) => setName(e.target.value)}
                aria-label="通关签名"
                autoFocus
            />
            <button
                type="submit"
                className={styles.signatureButton}
                disabled={!name.trim() || status === 'submitting'}
            >
                {status === 'submitting' ? '提交中…' : '签名登榜'}
            </button>
        </div>
        {status === 'error' && <div className={styles.signatureError}>{error}</div>}
    </form>
}
