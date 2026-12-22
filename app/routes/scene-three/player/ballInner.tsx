import * as THREE from "three/webgpu"
import { useEffect, useMemo, useRef } from "react"
import { useFrame } from "@react-three/fiber"
import {
    Fn, cameraPosition, clamp, dFdx, dFdy, dot, float, floor, fract, max, min, mix,
    modelWorldMatrix, normalLocal, positionLocal, pow, select, sin, smoothstep, sqrt,
    sRGBTransferEOTF, uniform, vec2, vec3, vec4
} from "three/tsl"
import { LAVA_COLOR_HEX, LIGHT_BASE_INTENSITY, LIGHT_PULSE_AMPLITUDE, PULSE_SPEED, lavaPulse01 } from "./lava"

// 一维值噪声：平滑连续、无肉眼可辨周期，用来驱动翻滚轴与角速度
const fract0 = (x: number) => x - Math.floor(x)
function hash1(n: number) {
    return fract0(Math.sin(n * 127.1) * 43758.5453123) * 2 - 1
}
function noise1(x: number) {
    const i = Math.floor(x)
    const f = x - i
    const u = f * f * (3 - 2 * f)
    return hash1(i) * (1 - u) + hash1(i + 1) * u
}
function fbm1(x: number) {
    let v = 0
    let a = 0.5
    for (let i = 0; i < 3; i++) {
        v += a * noise1(x)
        x *= 2.03
        a *= 0.5
    }
    return v
}

// ---- TSL：无 sin 哈希 + 3x3x3 细胞噪声（对应原 GLSL voronoiChunk）----
const hash33 = Fn(([p]: [any]) => {
    const h: any = fract(p.mul(vec3(0.1031, 0.1030, 0.0973)))
    const h2: any = h.add(dot(h, h.yxz.add(33.33)))
    return fract(h2.xxy.add(h2.yxx).mul(h2.zyx))
})

export const voronoi = Fn(([p]: [any]) => {
    const ip = floor(p)
    const fp = fract(p)
    const f1 = float(8).toVar()
    const f2 = float(8).toVar()
    for (let x = -1; x <= 1; x++)
        for (let y = -1; y <= 1; y++)
            for (let z = -1; z <= 1; z++) {
                const g = vec3(x, y, z)
                const o = hash33(ip.add(g))
                const r = g.add(o).sub(fp)
                const d = dot(r, r)
                const nd = min(f1, d)
                f2.assign(min(f2, max(f1, d)))
                f1.assign(nd)
            }
    return sqrt(vec2(f1, f2))
})

// 域扭曲：低频正弦位移场，让细胞随时间缓慢变形（只作用于采样坐标，不改几何本身）
const domainWarp = Fn(([p, t]: [any, any]) => vec3(
    sin(p.y.mul(2.1).add(t.mul(0.37))).add(sin(p.z.mul(1.7).add(t.mul(0.23))).mul(0.5)),
    sin(p.z.mul(1.7).add(t.mul(0.29))).add(sin(p.x.mul(1.9).add(t.mul(0.41))).mul(0.5)),
    sin(p.x.mul(1.9).add(t.mul(0.33))).add(sin(p.y.mul(2.1).add(t.mul(0.19))).mul(0.5)),
))

function createInnerMaterial() {
    const uTime = uniform(0)
    const innerColor = new THREE.Color('#ac2007')
    const edgeColor = new THREE.Color('#ffc145')
    const uInnerColor = uniform(new THREE.Vector3(innerColor.r, innerColor.g, innerColor.b))
    const uEdgeColor = uniform(new THREE.Vector3(edgeColor.r, edgeColor.g, edgeColor.b))

    // 扭曲后的采样坐标：图案蠕动 + mesh 随机翻滚，且几何位移与颜色共用同一套采样
    const sp = positionLocal.add(domainWarp(positionLocal, uTime).mul(0.01))

    // 硬化熔岩突出
    const vor = voronoi(sp.mul(6.0))
    const vorDiff = vor.y.sub(vor.x)
    // edge1: 板块内颜色渐变
    const edge1 = pow(smoothstep(0.0, 0.6, vorDiff), 0.2)
    // edge2: 板块界限遮罩
    const edge2 = smoothstep(0.0, 0.12, vorDiff)
    const edge = clamp(float(1.0).sub(edge2).sub(0.6).div(0.4), 0.0, 1.0)

    // 变化的强度与速率（表面怎么变化）
    const changeFac = voronoi(sp.mul(3.0).add(vec3(0.0, uTime.mul(0.1), 0.0)))
    const transforFac = smoothstep(0.0, 1.0, changeFac.y.sub(changeFac.x))
    // 变化的判定（表面是否变化）
    const changeJug = voronoi(sp.mul(3.0).add(vec3(uTime.mul(0.1), 0.0, 0.0)))
    const transforJug = smoothstep(0.0, 1.0, changeJug.y.sub(changeJug.x))

    // 球体形变
    const displaced = positionLocal
        .sub(normalLocal.mul(edge.mul(0.012)))
        .sub(normalLocal.mul(mix(transforFac, transforJug, 0.5).mul(0.06)))

    const worldPosition = modelWorldMatrix.mul(vec4(displaced.toVarying('vBallInnerWorld'), 1.0)).xyz
    const viewDir = cameraPosition.sub(worldPosition).normalize()

    // 屏幕空间导数求位移后的真实面法线
    const faceNormal = dFdx(worldPosition).cross(dFdy(worldPosition)).normalize()
    const normal = faceNormal.mul(select(dot(faceNormal, viewDir).lessThan(0.0), -1.0, 1.0))

    const lightDir = vec3(0.5, 0.85, -0.3).normalize()
    const diffuse = max(dot(normal, lightDir), 0.0)

    // Voronoi 细胞配色
    // const cell = mix(uEdgeColor, uInnerColor, mix(0.0, edge1, edge.oneMinus()))
    const cell = mix(uEdgeColor, uInnerColor, edge.oneMinus())
    const pulse = sin(uTime.mul(PULSE_SPEED)).mul(0.02).add(0.98)
    const baseColor = cell.mul(pulse).mul(diffuse.mul(0.55).add(0.45))
    const heightLight = mix(1.0, 2.0, edge)
    const base = baseColor.mul(heightLight)

    // 流动发光：方向场 + 时间行波，复用 sp / edge，不额外采样噪声
    const flowDir = vec3(0.45, 0.8, 0.4).normalize()
    const phase = dot(sp, flowDir).mul(14.0).sub(uTime.mul(2.0))

    // A. 裂缝熔岩流：削尖成细亮带，只沿细胞边界流动
    const lavaFlow = pow(sin(phase).mul(0.5).add(0.5), 6.0).mul(edge)

    const lavaColor = vec3(1.0, 0.42, 0.08)
    // 发光项保持线性 HDR，不参与 sRGB 解码，才能越过 bloom 阈值
    const emissive = lavaColor.mul(lavaFlow.mul(3.0))

    const material = new THREE.MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = displaced
    // 底色先解码保持原观感，发光项在线性 HDR 空间直接叠加
    const baseDecoded: any = sRGBTransferEOTF(base)
    material.colorNode = vec4(baseDecoded.add(emissive), 1.0)
    material.toneMapped = false

    return { material, uTime }
}

const _axis = new THREE.Vector3()
const _dq = new THREE.Quaternion()

export default function BallInner(){
    const meshRef = useRef<THREE.Mesh>(null)
    const lightRef = useRef<THREE.PointLight>(null)
    const { material, uTime } = useMemo(createInnerMaterial, [])

    useEffect(() => () => material.dispose(), [material])

    useFrame((state, delta) => {
        uTime.value = state.clock.elapsedTime

        const t = state.clock.elapsedTime

        // 熔岩点光随表面脉动同步呼吸（与球面、地面光斑共用 PULSE_SPEED）
        if (lightRef.current) {
            lightRef.current.intensity = LIGHT_BASE_INTENSITY + LIGHT_PULSE_AMPLITUDE * lavaPulse01(t)
        }

        const mesh = meshRef.current
        if (!mesh) return

        // 翻滚轴：三条错开频率的平滑噪声，轴与速度都随时间漂移，看不出单一轴向
        _axis.set(
            fbm1(t * 0.11 + 1.7),
            fbm1(t * 0.177 + 4.3),
            fbm1(t * 0.283 + 2.9),
        )
        if (_axis.lengthSq() < 1e-8) return
        _axis.normalize()
        // 角速度同样被噪声调制，约 0.045 ~ 0.135 rad/s
        const speed = 0.09 + 0.05 * fbm1(t * 0.071 + 8.1)
        // delta 夹住，避免切后台回来后一帧转过大角度
        _dq.setFromAxisAngle(_axis, speed * Math.min(delta, 0.1))
        mesh.quaternion.premultiply(_dq).normalize()
    })

    return (
        <mesh ref={meshRef} castShadow renderOrder={0} material={material}>
            <icosahedronGeometry args={[0.28,40]}></icosahedronGeometry>
            {/* 真实照亮场景：方案 A 降为很弱的中心点光，只给附近物体一点氛围；主光斑由地面贴片负责 */}
            <pointLight ref={lightRef} color={LAVA_COLOR_HEX} intensity={LIGHT_BASE_INTENSITY} distance={3} decay={2} />
        </mesh>
    )
}
