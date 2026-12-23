import * as THREE from "three/webgpu"
import { useEffect, useMemo } from "react"
import {
    cameraPosition, clamp, dot, float, min, mix, normalWorld, positionWorld, pow, vec3, vec4,
} from "three/tsl"

const remap = (x: any, a: number, b: number, c: number, d: number) =>
    clamp(x, Math.min(a, b), Math.max(a, b)).sub(a).div(b - a).mul(d - c).add(c)

function createOuterMaterial() {
    const normal = normalWorld.normalize()
    const viewDir = cameraPosition.sub(positionWorld).normalize()

    // ---- 玻璃：菲涅尔（对应原 outerFragmentShader 的最终输出）----
    const distanceFac0 = float(1.0).sub(clamp(dot(normal, viewDir), 0.0, 1.0))
    const distanceFac1 = remap(distanceFac0, 0.0, 0.94, 0.05, 1.0)
    const distanceFac2 = remap(distanceFac0, 0.94, 1.0, 1.0, 0.0)
    const fresnel = pow(min(distanceFac1, distanceFac2), 2.4)

    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
    // 原 GLSL 最终把颜色写死为白色，只保留菲涅尔透明度

    const color1 = mix(new THREE.Color('#ac2007'),new THREE.Color('#ffc145'),0.5)
    const fresnelColor = mix(color1,vec3(0.5),fresnel)
    material.colorNode = vec4(fresnelColor, fresnel)
    material.toneMapped = false

    return material
}

export default function BallOuter(){
    const material = useMemo(createOuterMaterial, [])

    useEffect(() => () => material.dispose(), [material])

    return (
        <mesh castShadow renderOrder={1} material={material}>
            <icosahedronGeometry args={[0.3,5]}></icosahedronGeometry>
        </mesh>
    )
}
