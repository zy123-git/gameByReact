import {
    Fn, TWO_PI, clamp, dot, float, floor, fract, max, min, mix, mx_noise_float, oneMinus,
    screenUV, select, smoothstep, sqrt, step, uniform, vec2, vec3
} from "three/tsl"
import type { EffectFactory } from "../types"
import * as THREE from "three/webgpu"

// 与 ballInner 同款的 sin-free 哈希，2D 输入借用 vec3 的 xy
const hash33 = Fn(([p]: [any]) => {
    const h: any = fract(p.mul(vec3(0.1031, 0.1030, 0.0973)))
    const h2: any = h.add(dot(h, h.yxz.add(33.33)))
    return fract(h2.xxy.add(h2.yxx).mul(h2.zyx))
})

// 3x3 Voronoi：返回 vec3(F1, F2, 最近细胞 id)
// F2 - F1 用来画裂缝线；id 是该碎片的随机身份，用来做每块不同的偏移
const voronoiShards = Fn(([p]: [any]) => {
    const ip = floor(p)
    const fp = fract(p)
    const f1 = float(8).toVar()
    const f2 = float(8).toVar()
    const id = float(0).toVar()

    for (let x = -1; x <= 1; x++)
        for (let y = -1; y <= 1; y++) {
            const g = vec2(x, y)
            const cellPos = ip.add(g)
            const hash: any = hash33(vec3(cellPos, 0.0))
            const r = g.add(hash.xy).sub(fp)
            const d = dot(r, r)
            const nd = min(f1, d)

            // 最近特征点变化时切换碎片 id（必须在更新 f1 之前判断）
            id.assign(select(d.lessThan(f1), hash.x, id))

            f2.assign(min(f2, max(f1, d)))
            f1.assign(nd)
        }

    return vec3(sqrt(f1), sqrt(f2), id)
})

export const createCrack: EffectFactory = (ctx) => {
    const density = uniform(5)
    const crackProcess = uniform(0)
    const crackWidth = uniform(0.02)
    const refractStrength = uniform(0.03)
    const crackColor1 = uniform(new THREE.Color('#cd0c0c'))
    const crackColor2 = uniform(new THREE.Color('#fe7825'))
    // 把裂隙颜色抬到 HDR（>1），高于 bloom 阈值才会被泛光采集
    const crackGlow = uniform(6)

    const p = screenUV.mul(density)
    const v: any = voronoiShards(p)

    // 细胞边界：0 在裂缝上，向细胞内部增大
    const edge = v.y.sub(v.x)
    const crackNoise = mx_noise_float(screenUV.mul(5))
    const crackLineMask = oneMinus(step(crackWidth.sub(crackNoise.remapClamp(-1, 1, 0, 0.03)).mul(crackProcess), edge))

    // 每块碎片一个随机偏移：方向、幅度都由 id 派生，跨过裂缝时才跳变
    const id = v.z
    const goldenRatio = sqrt(5).add(1).div(2)
    const goldenAngle = goldenRatio.mul(TWO_PI)
    const angle = id.mul(goldenAngle)
    const offset = vec2(angle.cos(), angle.sin()).mul(refractStrength).mul(crackProcess)

    // 用偏移后的 UV 重新采样场景，形成玻璃碎片折射
    const sceneTex: any = ctx.scenePass.getTextureNode('output')
    const refracted: any = sceneTex.sample(clamp(screenUV.add(offset), 0.0, 1.0))

    //空隙颜色
    const finalCrackColor = mix(crackColor1, crackColor2, crackNoise.remap(-1, 1, 0, 1).pow(1.4)).mul(crackGlow)

    // 裂缝处叠白色高光
    const finalColor = mix(refracted.rgb, finalCrackColor, crackLineMask)

    return {
        color: finalColor,
        name: 'crack',
        uniforms: { crackProcess, crackGlow },
        params: [
            { group: 'Crack', object: density, property: 'value', label: 'density', min: 1, max: 20, step: 0.1 },
            { group: 'Crack', object: crackProcess, property: 'value', label: 'refract', min: 0, max: 1.0, step: 0.01 },
            { group: 'Crack', object: crackWidth, property: 'value', label: 'crackWidth', min: 0, max: 0.2, step: 0.002 },
            { group: 'Crack', object: refractStrength, property: 'value', label: 'refractStrength', min: 0, max: 0.05, step: 0.001 },
            { group: 'Crack', object: crackColor1, property: 'value', label: 'crackColor1', type: 'color' },
            { group: 'Crack', object: crackColor2, property: 'value', label: 'crackColor2', type: 'color' },
            { group: 'Crack', object: crackGlow, property: 'value', label: 'glow', min: 0, max: 20, step: 0.1 },
        ],
        dispose: () => {},
    }

}
