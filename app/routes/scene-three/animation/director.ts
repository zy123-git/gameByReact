import gsap from "gsap"
import type { AnimationTarget } from "./targets"
import { SEQUENCES } from "./sequences"

// 动画导演：按名字索引动画目标，把序列构建委托给 GSAP timeline。
// 只负责离散演出；球体翻滚、材质脉冲这类连续动画仍由各自模块逐帧驱动。

interface ActiveTimeline {
    sequence: string
    timeline: gsap.core.Timeline
}

export function createDirector(animatedTargets: AnimationTarget[]) {

    // 按 name 索引目标；序列通过 "crack" + "crackProcess" 定位 uniform
    const targets = new Map<string, AnimationTarget>()

    for (const target of animatedTargets) {
        if (target.name) targets.set(target.name, target)
    }

    const active = new Set<ActiveTimeline>()
    let disposed = false

    return {

        // 触发一段编排
        play(sequence: string) {
            if (disposed) return

            const build = SEQUENCES[sequence]
            if (!build) {
                console.warn(`[animation] unknown sequence "${sequence}"`)
                return
            }

            const timeline = build(targets)
            if (!timeline) {
                console.warn(`[animation] sequence "${sequence}" has no matching targets`)
                return
            }

            const entry: ActiveTimeline = { sequence, timeline }
            active.add(entry)
            timeline.eventCallback("onComplete", () => {
                active.delete(entry)
            })

            console.log(`[animation] play "${sequence}"`)
        },

        // 停止指定编排或全部动画（只取消补间，不还原数值）
        stop(sequence?: string) {
            if (disposed) return

            for (const entry of [...active]) {
                if (sequence && entry.sequence !== sequence) continue
                entry.timeline.kill()
                active.delete(entry)
            }

            console.log(`[animation] stop ${sequence ? `"${sequence}"` : "all"}`)
        },

        dispose() {
            if (disposed) return
            disposed = true

            for (const entry of active) entry.timeline.kill()
            active.clear()

            // 目标销毁后不再有补间写 uniform
            for (const target of targets.values()) {
                if (!target.uniforms) continue
                for (const uniform of Object.values(target.uniforms)) {
                    gsap.killTweensOf(uniform)
                }
            }

            console.log("[animation] disposed")
        },

    }

}
