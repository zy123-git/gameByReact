// 关卡定义与确定性随机数。
// 固定关卡使用固定 seed + 固定格数，任何电脑进入同一关都会得到完全一致的地形与道具分布；
// 随机关卡每次进入时重新抽取 seed 与长度，且不计入排行榜。

export type LevelDef = {
    id: string
    name: string
    subtitle: string
    seed: number
    count: number
    difficulty: string
    fixed: boolean
}

export const RANDOM_LEVEL_ID = 'random'

export const FIXED_LEVELS: readonly LevelDef[] = [
    { id: 'level-1', name: '第 1 关 · 初入遗迹', subtitle: '短赛道，熟悉移动与跳跃', seed: 1013, count: 12, difficulty: '入门', fixed: true },
    { id: 'level-2', name: '第 2 关 · 坑洞试炼', subtitle: '注意地面缺口，掉入即失败', seed: 2027, count: 15, difficulty: '简单', fixed: true },
    { id: 'level-3', name: '第 3 关 · 机关回廊', subtitle: '摆锤、滑块与低栏交替出现', seed: 3041, count: 18, difficulty: '中等', fixed: true },
    { id: 'level-4', name: '第 4 关 · 断桥疾行', subtitle: '更长赛道与连续高危地块', seed: 4057, count: 21, difficulty: '较难', fixed: true },
    { id: 'level-5', name: '第 5 关 · 终极挑战', subtitle: '全机关长跑，冲击最快纪录', seed: 5077, count: 25, difficulty: '困难', fixed: true },
]

export const DEFAULT_LEVEL_ID = FIXED_LEVELS[0].id

export function getFixedLevel(id: string): LevelDef | undefined {
    return FIXED_LEVELS.find((level) => level.id === id)
}

export function makeRandomLevel(): LevelDef {
    return {
        id: RANDOM_LEVEL_ID,
        name: '随机关卡',
        subtitle: '每次地形都不同，不计入排行榜',
        seed: Math.random(),
        count: 18 + Math.floor(Math.random() * 5), // 18 ~ 22 格
        difficulty: '随机',
        fixed: false,
    }
}

export function resolveLevel(id: string): LevelDef {
    return getFixedLevel(id) ?? makeRandomLevel()
}

// mulberry32：轻量确定性 PRNG，输入相同 seed 时输出序列一致
export function createRng(seed: number): () => number {
    let a = (Math.floor(seed * 100000) >>> 0) || 0x6d2b79f5
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
