import type * as THREE from "three/webgpu"
import type { Inspector } from "three/addons/inspector/Inspector.js"
import type { ScreenEffect } from "../types"

// 记录每个 Inspector 实例上一次注册的 effects：
// - 同一份 effects 不重复注册
// - HMR 后 effects 是新数组，先清掉旧分组再重建（否则会残留空分组或旧控件）
const registered = new WeakMap<object, ScreenEffect[]>()
const localized = new WeakSet<object>()

// 右侧调试面板中文映射（分组名 + 参数名）
const ZH_LABELS: Record<string, string> = {
    // 分组
    Crack: "裂纹",
    Bloom: "泛光",
    Effects: "特效开关",
    // 裂纹参数
    density: "裂纹密度",
    refract: "碎裂进度",
    crackWidth: "裂缝宽度",
    refractStrength: "折射强度",
    crackLength: "裂缝长度",
    crackColor1: "裂缝颜色一",
    crackColor2: "裂缝颜色二",
    glow: "发光强度",
    // 泛光参数
    strength: "泛光强度",
    radius: "泛光半径",
    threshold: "泛光阈值",
    luminanceThreshold: "亮度阈值",
    smoothing: "平滑度",
    // 特效开关
    bloom: "开启泛光",
    sobel: "开启描边",
}

// Inspector 自带界面文字（标签页、表头、按钮）中文映射
const UI_ZH: Record<string, string> = {
    Console: "控制台",
    Memory: "内存",
    Parameters: "参数",
    Performance: "性能",
    Settings: "设置",
    Timeline: "时间轴",
    Viewer: "视图",
    Property: "属性",
    Value: "数值",
    Clear: "清除",
    Close: "关闭",
    Reset: "重置",
}

function translateTextNodes(root: HTMLElement) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = walker.nextNode())) {
        if (localized.has(node)) continue
        const raw = node.nodeValue ?? ""
        const trimmed = raw.trim()
        const zh = UI_ZH[trimmed]
        if (!zh) continue
        localized.add(node)
        node.nodeValue = raw.replace(trimmed, zh)
    }
}

function localizeInspectorUI(inspector: Inspector) {
    const profiler: any = (inspector as any).profiler
    const root: HTMLElement | undefined = profiler?.domElement
    if (!root) return

    translateTextNodes(root)

    // 标签页/数值文本可能延迟创建，观察新增节点并即时翻译
    if (!(inspector as any).__zhObserver) {
        const observer = new MutationObserver(() => translateTextNodes(root))
        observer.observe(root, { childList: true, subtree: true, characterData: true })
        ;(inspector as any).__zhObserver = observer
    }
}

function clearGroups(inspector: Inspector) {

    const parameters: any = (inspector as any).parameters
    if (!parameters || !Array.isArray(parameters.groups)) return

    for (const group of parameters.groups) {
        parameters.paramList.remove(group.paramList)
    }

    parameters.groups.length = 0

}

// 开发环境：按 group 把各特效声明的参数注册到 three Inspector
export function registerInspector(gl: any, effects: ScreenEffect[]) {

    if (!import.meta.env.DEV) return

    const inspector = (gl as THREE.WebGPURenderer).inspector as unknown as Inspector | null
    if (!inspector) return

    localizeInspectorUI(inspector)

    if (registered.get(inspector) === effects) return

    clearGroups(inspector)
    registered.set(inspector, effects)

    const groups = new Map<string, ReturnType<Inspector['createParameters']>>()

    for (const effect of effects) {

        for (const param of effect.params ?? []) {

            const groupName = ZH_LABELS[param.group] ?? param.group
            let gui = groups.get(groupName)
            if (!gui) {
                gui = inspector.createParameters(groupName)
                groups.set(groupName, gui)
            }

            let item: any

            if (param.type === 'color') {
                // Color 是对象，add() 无法识别，必须走 addColor
                item = gui.addColor(param.object, param.property)
            } else {
                item = param.min !== undefined && param.max !== undefined
                    ? gui.add(param.object, param.property, param.min, param.max, param.step ?? 0.01)
                    : gui.add(param.object, param.property)
            }

            // object/property 类型不合法时 add 会返回 null（例如把普通数字当 uniform 传）
            const label = param.label ?? param.property
            if (item) item.name(ZH_LABELS[label] ?? label)

        }

    }

    // Inspector.createParameters 会调用 Tab.show() 自动展开内置迷你面板，
    // 注册完成后收起，确保参数调节面板默认关闭；点击右上角内置参数按钮可再次打开
    const profiler = (inspector as unknown as { profiler?: { hide?: () => void } }).profiler
    profiler?.hide?.()

}
