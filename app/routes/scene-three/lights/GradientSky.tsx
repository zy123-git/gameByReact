import { useEffect, useMemo, useRef } from "react"
import { useFrame } from "@react-three/fiber"
import * as THREE from "three/webgpu"
import { mix, oneMinus, positionLocal, vec3 } from "three/tsl"

// 天空顶部米色，向下过渡到淡紫色
const TOP_COLOR = "#f5f3de"
const BOTTOM_COLOR = "#c9b8e8"
// 必须小于相机的远裁剪面（canvas/config.ts 里 far = 100）
const SKY_RADIUS = 60

// 天空穹顶：一个从内部观看的大球，按视线方向做垂直渐变
export default function GradientSky() {
    const sky = useRef<THREE.Mesh>(null)

    const material = useMemo(() => {
        const top = new THREE.Color(TOP_COLOR)
        const bottom = new THREE.Color(BOTTOM_COLOR)

        // 球面方向：y 从 -1（下）到 1（上），映射到 0~1
        const height = positionLocal.normalize().y.mul(0.5).add(0.5)
        // 顶部保持米色，越往下越快地过渡到淡紫
        const t = oneMinus(height).pow(2)

        const nodeMaterial = new THREE.MeshBasicNodeMaterial({
            side: THREE.BackSide,
            depthWrite: false,
        })

        nodeMaterial.colorNode = mix(
            vec3(top.r, top.g, top.b),
            vec3(bottom.r, bottom.g, bottom.b),
            t
        )

        return nodeMaterial
    }, [])

    useEffect(() => () => material.dispose(), [material])

    // 跟随相机，保证球体始终在近/远裁剪面之间
    useFrame((state) => {
        sky.current?.position.copy(state.camera.position)
    }, 0.5)

    return (
        <mesh ref={sky} material={material} frustumCulled={false} renderOrder={-1}>
            <sphereGeometry args={[SKY_RADIUS, 32, 16]} />
        </mesh>
    )
}
