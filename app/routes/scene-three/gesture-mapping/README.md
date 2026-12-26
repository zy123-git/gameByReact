# 手势映射模块（gesture-mapping）

开始前手势速览、右下角快捷入口与手势映射设置都在这里。其他界面想接入自己的按钮，只需调用本模块导出的 store / API / 组件，不必重复实现弹窗。

## 目录

| 文件 | 作用 |
|---|---|
| `catalog.ts` | 18 类手势中文名、手型说明、参考图片路径与置信度；7 个动作定义；默认映射（张掌 `palm` 移动、握拳 `pause` 跳跃） |
| `store.ts` | `useGestureMappingStore`（映射持久化，localStorage）、`useGestureGuideUiStore`（弹窗开关）、`gestureMappingUi` 命令式 API |
| `GestureGuide.tsx` | 准备阶段自动弹出的手势功能速览；开始后收起为右下角「手势指南 / 映射设置」入口 |
| `GestureMappingSettings.tsx` | 手势映射设置弹窗（7 个动作 × 18 类手势下拉选择，占用手势自动互换） |
| `triggers.tsx` | 可直接复用的 `GestureGuideButton`、`GestureMappingSettingsButton` |
| `gestureMapping.module.css` | 弹窗、卡片、快捷入口样式（沿用 `--z-tools` / `--hud-radius` 等 HUD 变量） |

## 在界面中挂载（已接入 `primary.tsx`，每个页面挂载一次即可）

```tsx
import GestureGuide from './gesture-mapping/GestureGuide'
import GestureMappingSettings from './gesture-mapping/GestureMappingSettings'

<GestureGuide />
<GestureMappingSettings />
```

行为：
- 默认收起，避免遮挡选关与结算界面；右下角常驻快捷入口（位于手势 HUD 左侧），选关与游玩阶段均可点开查看当前映射与进入映射设置；
- 离开 `playing` 阶段时自动收起速览；
- 支持点击遮罩或按 `Esc` 收起。

## 其他按钮如何调用

方式 1：命令式 API（任意事件回调、工具函数都能用）

```tsx
import { gestureMappingUi } from '../gesture-mapping'

<button onClick={() => gestureMappingUi.openSettings()}>手势映射设置</button>
<button onClick={() => gestureMappingUi.openGuide()}>查看手势指南</button>
// 也提供：closeSettings / toggleSettings / closeGuide / toggleGuide
```

方式 2：现成按钮组件（可传 `className` / `style` 等原生 button 属性）

```tsx
import { GestureMappingSettingsButton, GestureGuideButton } from '../gesture-mapping'

<GestureMappingSettingsButton className={styles.myButton}>自定义手势</GestureMappingSettingsButton>
<GestureGuideButton>手势速览</GestureGuideButton>
```

方式 3：Hook（需要在 React 组件内响应状态）

```tsx
import { useGestureGuideUiStore } from '../gesture-mapping'

const openSettings = useGestureGuideUiStore((state) => state.openSettings)
const settingsOpen = useGestureGuideUiStore((state) => state.settingsOpen)
```

## 运行时读取 / 修改映射

```ts
import {
    getGestureMapping,
    getGestureForAction,
    getActionForGesture,
    useGestureMappingStore,
    GESTURE_CATALOG,
    type GestureActionId,
} from '../gesture-mapping'

// 事件回调 / 非 React 环境
const mapping = getGestureMapping()                 // { move:'pause', jump:'palm', ... }
const moveGesture = getGestureForAction('move')     // 'pause'

// React 组件内响应式读取
const mapping = useGestureMappingStore((state) => state.mapping)

// 修改映射（若目标手势已被占用，会自动与占用者互换）
useGestureMappingStore.getState().assign('jump', 'pause')
useGestureMappingStore.getState().reset()
```

`useGesture.ts` 会在每一帧识别事件中读取最新映射执行移动 / 跳跃 / 开始 / 重开 / 道具栏，所以设置修改后立即生效，无需刷新页面。

## 参考图来源

`public/gesture-covers/<label>.jpg` 共 18 张，来自统一测试集 990 张的 MobileNetV2 预测结果（`手势识别项目/作业提交_手势识别对比实验/04_实验结果/deep/mobilenet_v2/predictions.csv`）：每个类别取**预测正确且置信度最高**的一张，按标注 bbox 裁剪并缩放为 320×320，置信度写入 `GESTURE_CATALOG[label].confidence`。界面卡片右下角角标即为该置信度。

特例：`pause`（握拳）原最高置信度样本 0.9515 的手部区域仅约 28px，放大后过于模糊，因此改取该类中手部清晰可辨的最高置信度候选 `images/pause/A-mmd-0010.png`（置信度 0.9241，原图 640×480），其余 17 类仍为测试集最高置信度样本。
