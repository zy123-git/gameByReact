import gsap from "gsap"
import type { AnimationTarget } from "./targets"

export type TargetMap = Map<string, AnimationTarget>

// 每个序列在 play 时构建一条新的 timeline
export type SequenceBuilder = (targets: TargetMap) => gsap.core.Timeline | null

// 取某个 target 的 uniform 节点；找不到返回 undefined
function uniformOf(targets: TargetMap, targetName: string, key: string) {
    return targets.get(targetName)?.uniforms?.[key]
}

// 编排表：新增演出只在这里加一段
export const SEQUENCES: Record<string, SequenceBuilder> = {

    // 撞到障碍物：0.7s 先慢后快铺开 → 保持 0.2s → 0.35s 先快后慢收回
    crackHit: (targets) => {

        const crackProcess = uniformOf(targets, "crack", "crackProcess")
        if (!crackProcess) return null

        // 重复触发时先杀掉同通道的旧补间，从当前值重新开始
        gsap.killTweensOf(crackProcess)

        return gsap.timeline()
            .to(crackProcess, { value: 1, duration: 0.7, ease: "power2.out" })
            .to(crackProcess, { value: 1, duration: 0.2, ease: "none" })
            .to(crackProcess, { value: 0, duration: 0.35, ease: "power3.out" })
    },

    // 回到准备状态：裂纹收回
    reset: (targets) => {

        const crackProcess = uniformOf(targets, "crack", "crackProcess")
        if (!crackProcess) return null

        gsap.killTweensOf(crackProcess)

        return gsap.timeline({ defaults: { ease: "power3.out" } })
            .to(crackProcess, { value: 0, duration: 0.35 })
    },

    // 结算演出占位；后续往 timeline 里加轨道
    gameEnd: () => gsap.timeline(),

}
