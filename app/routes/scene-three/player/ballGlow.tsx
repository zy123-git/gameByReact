import * as THREE from "three/webgpu"
import { useEffect, useMemo, useRef } from "react"
import type { RefObject } from "react"
import { useFrame } from "@react-three/fiber"
import type { RapierRigidBody } from "@react-three/rapier"
import {
    clamp, dot, float, length, pow, sin, smoothstep, uniform, uv, vec2, vec3, vec4,
} from "three/tsl"
import { voronoi } from "./ballInner"
import { LAVA_TSL_COLOR, PULSE_SPEED } from "./lava"

// 方案 A：地面伪光斑。真实点光穿过透明外球时不会被壳调制，
// 这里用一块贴地的加色平面模拟“光从球壳裂纹漏到地面”，并与球面共用同一套 Voronoi 与行波。
function createGlowMaterial() {
    const uTime = uniform(0)
    const uFade = uniform(1)

    // 平面 UV → [-1, 1] 平面坐标
    const p2 = uv().sub(vec2(0.5, 0.5)).mul(2.0)
    const radial = clamp(length(p2), 0.0, 1.0)
    // 中心亮、边缘迅速衰减
    const falloff = pow(float(1.0).sub(radial), 2.0)

    // 裂纹遮罩：复用球壳的 Voronoi 细胞边界
    const sp = vec3(p2.x.mul(1.4), 0.0, p2.y.mul(1.4))
    const vor = voronoi(sp.mul(3.0))
    const vorDiff = vor.y.sub(vor.x)
    const edge2 = smoothstep(0.0, 0.12, vorDiff)
    const edge = clamp(float(1.0).sub(edge2).sub(0.6).div(0.4), 0.0, 1.0)

    // 与球壳一致的流动方向场与行波速度
    const flowDir = vec3(0.45, 0.8, 0.4).normalize()
    const phase = dot(sp, flowDir).mul(14.0).sub(uTime.mul(2.0))
    const lavaFlow = pow(sin(phase).mul(0.5).add(0.5), 6.0).mul(edge)

    // 与球面、点光同一频率的呼吸
    const pulse = sin(uTime.mul(PULSE_SPEED)).mul(0.2).add(0.8)
    const lavaColor = vec3(LAVA_TSL_COLOR[0], LAVA_TSL_COLOR[1], LAVA_TSL_COLOR[2])
    const intensity = falloff.mul(pulse).mul(lavaFlow.mul(0.7).add(0.12)).mul(uFade)
    const glow = lavaColor.mul(intensity)

    const material = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
    })
    material.colorNode = vec4(glow, 1.0) as any
    material.side = THREE.DoubleSide

    return { material, uTime, uFade }
}

export default function BallGlow({ body }: { body: RefObject<RapierRigidBody | null> }) {
    const meshRef = useRef<THREE.Mesh>(null)
    const { material, uTime, uFade } = useMemo(createGlowMaterial, [])

    useEffect(() => () => material.dispose(), [material])

    useFrame((state) => {
        uTime.value = state.clock.elapsedTime

        const mesh = meshRef.current
        const pos = body.current?.translation()
        if (!mesh || !pos) return

        // 贴地跟随球的水平位置（地板顶面 y=0，抬高一点避免 z-fighting）
        mesh.position.set(pos.x, 0.015, pos.z)

        // 球离地越高光斑越弱；掉出赛道则隐藏
        const fade = THREE.MathUtils.clamp(1 - (pos.y - 0.3) / 1.8, 0, 1)
        uFade.value = fade
        mesh.visible = pos.y > 0.05 && fade > 0.001
    })

    return (
        <mesh ref={meshRef} rotation-x={-Math.PI / 2} renderOrder={2} material={material}>
            <planeGeometry args={[1.9, 1.9]} />
        </mesh>
    )
}
