/**
 * 手势映射功能的静态目录：18 类手势资料、7 个游戏动作、默认映射与参考图元数据。
 * 该文件不依赖 React / DOM，可被 store、界面组件、useGesture 及其他模块直接引用。
 */

export const GESTURE_LABELS = [
    'start',
    'pause',
    'next',
    'vol_up',
    'call',
    'dislike',
    'four',
    'like',
    'mute',
    'ok',
    'palm',
    'peace_inverted',
    'stop',
    'stop_inverted',
    'three',
    'three2',
    'two_up',
    'two_up_inverted',
] as const

export type GestureLabel = (typeof GESTURE_LABELS)[number]

export interface GestureMeta {
    label: GestureLabel
    /** 与 gesture/models/labels.json 一致的官方中文名 */
    name: string
    /** 游戏中更口语化的简称（例如 pause 显示为「握拳」） */
    shortName: string
    /** 手型说明，来自操作手势说明 */
    hand: string
    /** 参考图：优先取测试集中该类别预测正确、清晰可辨的最高置信度样本，按标注框裁剪后的缩略图 */
    image: string
    /** 该参考图在 MobileNetV2 测试集预测中的置信度（0~1） */
    confidence: number
    /** 参考图对应的数据集相对路径，便于追溯 */
    sample: string
}

export const GESTURE_CATALOG: Record<GestureLabel, GestureMeta> = {
    start: {
        label: 'start',
        name: '开始',
        shortName: '开始',
        hand: '伸出一根食指（数字 1）',
        image: '/gesture-covers/start.jpg',
        confidence: 0.9535,
        sample: 'images/start/hagrid_one_41995ce5-801b-4fb4-8b9f-66c0708efa43.jpg',
    },
    pause: {
        label: 'pause',
        name: '暂停',
        shortName: '握拳',
        hand: '握拳（HaGRID fist 并入 pause）',
        // 原最高置信度样本手部区域仅约 28px，放大后过于模糊；改取该类中手部区域清晰的最高置信度候选（原图 640×480、bbox 151×191）
        image: '/gesture-covers/pause.jpg',
        confidence: 0.9241,
        sample: 'images/pause/A-mmd-0010.png',
    },
    next: {
        label: 'next',
        name: '下一首',
        shortName: '下一首',
        hand: '食指 + 中指伸出，V 字（掌心朝镜头）',
        image: '/gesture-covers/next.jpg',
        confidence: 0.9578,
        sample: 'images/next/K-vta-0001.png',
    },
    vol_up: {
        label: 'vol_up',
        name: '音量 +10',
        shortName: '摇滚',
        hand: '食指 + 小指伸出（摇滚 / 角手势）',
        image: '/gesture-covers/vol_up.jpg',
        confidence: 0.9422,
        sample: 'images/vol_up/hagrid_rock_c5d3cdc4-52bd-4977-8def-1fd7a7e1b562.jpg',
    },
    call: {
        label: 'call',
        name: '打电话',
        shortName: '打电话',
        hand: '拇指 + 小指伸出（像数字 6）',
        image: '/gesture-covers/call.jpg',
        confidence: 0.9635,
        sample: 'images/call/hagrid_call_33113171-08e0-451e-a14a-28e9c8b194de.jpg',
    },
    dislike: {
        label: 'dislike',
        name: '拇指向下',
        shortName: '拇指向下',
        hand: '握拳、拇指朝下（倒赞）',
        image: '/gesture-covers/dislike.jpg',
        confidence: 0.9566,
        sample: 'images/dislike/hagrid_dislike_ba6204a2-f26e-4b1f-b399-6bf332a7fc26.jpg',
    },
    four: {
        label: 'four',
        name: '四',
        shortName: '四',
        hand: '四根手指伸出',
        image: '/gesture-covers/four.jpg',
        confidence: 0.9597,
        sample: 'images/four/hagrid_four_989b6837-dc05-4373-8d28-4fe30a458f57.jpg',
    },
    like: {
        label: 'like',
        name: '点赞',
        shortName: '点赞',
        hand: '握拳、拇指朝上',
        image: '/gesture-covers/like.jpg',
        confidence: 0.9475,
        sample: 'images/like/hagrid_like_532fa204-ef53-4a13-8ea0-3d033f834553.jpg',
    },
    mute: {
        label: 'mute',
        name: '静音',
        shortName: '静音',
        hand: '食指竖在嘴前（“嘘”的手势）',
        image: '/gesture-covers/mute.jpg',
        confidence: 0.943,
        sample: 'images/mute/hagrid_mute_2d7479cf-2b38-4983-98ef-4531c8b8bd78.jpg',
    },
    ok: {
        label: 'ok',
        name: 'OK',
        shortName: 'OK',
        hand: '拇指和食指成圈，其余三指伸直',
        image: '/gesture-covers/ok.jpg',
        confidence: 0.95,
        sample: 'images/ok/hagrid_ok_43817c27-18ab-4345-a7ad-e4a706f701a3.jpg',
    },
    palm: {
        label: 'palm',
        name: '张掌',
        shortName: '张掌',
        hand: '五指张开、掌心朝镜头',
        image: '/gesture-covers/palm.jpg',
        confidence: 0.9659,
        sample: 'images/palm/hagrid_palm_12c3a2fd-0e65-4321-9c39-65fccfac769a.jpg',
    },
    peace_inverted: {
        label: 'peace_inverted',
        name: '反手剪刀手',
        shortName: '反手剪刀手',
        hand: '手背朝镜头，食指 + 中指 V 字',
        image: '/gesture-covers/peace_inverted.jpg',
        confidence: 0.9565,
        sample: 'images/peace_inverted/hagrid_peace_inverted_0b968952-6526-48ea-a1f2-099c3ddcd81a.jpg',
    },
    stop: {
        label: 'stop',
        name: '停止',
        shortName: '停止',
        hand: '五指并拢、掌心朝前（停止 / 举手）',
        image: '/gesture-covers/stop.jpg',
        confidence: 0.9447,
        sample: 'images/stop/hagrid_stop_5454b825-5960-4db4-98eb-2b3f5fdd5fe8.jpg',
    },
    stop_inverted: {
        label: 'stop_inverted',
        name: '反手停止',
        shortName: '反手停止',
        hand: '手背朝镜头，五指并拢',
        image: '/gesture-covers/stop_inverted.jpg',
        confidence: 0.9558,
        sample: 'images/stop_inverted/hagrid_stop_inverted_6149a952-df7a-4ba2-bdfe-4ec68025f4ba.jpg',
    },
    three: {
        label: 'three',
        name: '三',
        shortName: '三',
        hand: '三根手指伸出',
        image: '/gesture-covers/three.jpg',
        confidence: 0.9552,
        sample: 'images/three/hagrid_three_74b5f9a1-6d2a-452b-8b53-2804c2cb32b2.jpg',
    },
    three2: {
        label: 'three2',
        name: '三（另一姿势）',
        shortName: '三（另一姿势）',
        hand: '拇指 + 食指 + 中指伸出的另一种「三」',
        image: '/gesture-covers/three2.jpg',
        confidence: 0.9671,
        sample: 'images/three2/hagrid_three2_628cd0d2-1e70-4f71-8db3-872dfb1df17c.jpg',
    },
    two_up: {
        label: 'two_up',
        name: '双指向上',
        shortName: '双指向上',
        hand: '食指 + 中指并拢向上',
        image: '/gesture-covers/two_up.jpg',
        confidence: 0.9582,
        sample: 'images/two_up/hagrid_two_up_5068e2e5-84df-4c6d-a269-49f4a08f7e12.jpg',
    },
    two_up_inverted: {
        label: 'two_up_inverted',
        name: '反手双指向上',
        shortName: '反手双指向上',
        hand: '手背朝镜头，食指 + 中指向上',
        image: '/gesture-covers/two_up_inverted.jpg',
        confidence: 0.9581,
        sample: 'images/two_up_inverted/hagrid_two_up_inverted_4eb28163-ff47-48ea-8a7d-0e70b97f17fc.jpg',
    },
}

export function isGestureLabel(value: unknown): value is GestureLabel {
    return typeof value === 'string' && (GESTURE_LABELS as readonly string[]).includes(value)
}

export const GESTURE_ACTION_IDS = ['move', 'jump', 'start', 'restart', 'item1', 'item2', 'item3'] as const
export type GestureActionId = (typeof GESTURE_ACTION_IDS)[number]

export interface GestureActionDef {
    id: GestureActionId
    name: string
    /** 触发方式短语，例如「3/7 分区持续」「单次触发」 */
    trigger: string
    description: string
}

export const GESTURE_ACTIONS: readonly GestureActionDef[] = [
    {
        id: 'move',
        name: '移动',
        trigger: '3/7 分区持续',
        description: '手势位于画面四边 3/7 区域时控制小球前后左右移动，位于中心区域不移动。',
    },
    {
        id: 'jump',
        name: '跳跃',
        trigger: '按住持续',
        description: '持续保持该手势等效按住空格，落地后继续起跳；手势离开立刻停止。',
    },
    {
        id: 'start',
        name: '开始游戏',
        trigger: '单次触发',
        description: '在选关界面稳定识别后触发一次，进入当前选中关卡，等效点击「开始游戏」。',
    },
    {
        id: 'restart',
        name: '重新开始',
        trigger: '单次触发',
        description: '游玩或结算阶段触发一次，重新开始当前关卡；需离开手势后才能再次触发。',
    },
    {
        id: 'item1',
        name: '道具栏 1',
        trigger: '单次触发',
        description: '使用第 1 格道具，等同于键盘 1 / 小键盘 1。',
    },
    {
        id: 'item2',
        name: '道具栏 2',
        trigger: '单次触发',
        description: '使用第 2 格道具，等同于键盘 2 / 小键盘 2。',
    },
    {
        id: 'item3',
        name: '道具栏 3',
        trigger: '单次触发',
        description: '使用第 3 格道具，等同于键盘 3 / 小键盘 3。',
    },
] as const

export const GESTURE_ACTION_BY_ID: Record<GestureActionId, GestureActionDef> = Object.fromEntries(
    GESTURE_ACTIONS.map((action) => [action.id, action]),
) as Record<GestureActionId, GestureActionDef>

export type GestureMapping = Record<GestureActionId, GestureLabel>

/** 当前版本默认映射：张掌移动、握拳（暂停）跳跃、开始/拇指向下、点赞/OK/摇滚对应道具栏 1/2/3 */
export const DEFAULT_GESTURE_MAPPING: GestureMapping = {
    move: 'palm',
    jump: 'pause',
    start: 'start',
    restart: 'dislike',
    item1: 'like',
    item2: 'ok',
    item3: 'vol_up',
}

/** 把 0~1 的置信度格式化为 1 位小数的百分比文本 */
export function formatGestureConfidence(confidence: number): string {
    return `${(confidence * 100).toFixed(1)}%`
}
