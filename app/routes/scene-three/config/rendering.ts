// 渲染与光照预算：所有“亮度相关”的默认值集中在这里，
// 灯组和 bloom 引用同一份预算，避免改一处忘另一处。

// 显示器曝光：只影响最终观感，不影响 bloom 阈值（阈值判断发生在色调映射之前）
export const EXPOSURE = 1.4

// 光照预算：白色朝上漫反射面的总亮度 ≈ ambient + hemisphere + directional ≈ 1.0，
// 让非自发光表面落在 bloom 阈值以下
export const LIGHTING = {
    ambient: 0.25,
    hemisphere: 0.25,
    directional: 0.6,
} as const

// 泛光：threshold 锚定在“最亮非自发光表面”之上，只让 HDR 自发光（如裂纹）进入
export const BLOOM = {
    strength: 0.6,
    radius: 0.4,
    threshold: 1.1,
} as const
