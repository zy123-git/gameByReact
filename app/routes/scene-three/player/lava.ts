// 熔岩球相关的共享常量：让球面呼吸、球内点光、地面光斑使用同一节奏

// 呼吸角频率（弧度/秒）
export const PULSE_SPEED = 1.6

// 球内点光：方案 A 中只保留很弱的真实点光用于附近物体氛围
export const LIGHT_BASE_INTENSITY = 0.03
export const LIGHT_PULSE_AMPLITUDE = 0.03

// 灯光颜色（与实际构造成 TSL 的 lavaColor 近似一致）
export const LAVA_COLOR_HEX = '#ff9b3d'
// TSL 中使用的线性 HDR 熔岩色（与 ballInner 的 emissive 一致）
export const LAVA_TSL_COLOR: [number, number, number] = [1.0, 0.42, 0.08]

// 0~1 的呼吸脉冲，JS 侧（点光强度）与 TSL 侧（sin(uTime * PULSE_SPEED)）对齐
export function lavaPulse01(t: number) {
    return 0.5 + 0.5 * Math.sin(t * PULSE_SPEED)
}
