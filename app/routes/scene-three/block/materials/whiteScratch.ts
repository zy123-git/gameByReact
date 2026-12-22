import * as THREE from "three"
import { useEffect } from "react"
import { useTexture } from "@react-three/drei"
import baseColorUrl from "~/assets/textures/white_scratch/basecolor.webp?url"
import normalUrl from "~/assets/textures/white_scratch/normal.webp?url"
import roughnessUrl from "~/assets/textures/white_scratch/roughness.webp?url"

// 白色刮痕材质：basecolor + normal + roughness 三张贴图组成的 PBR 材质。
// 必须在 <Canvas> 内部调用（依赖 R3F 的 Suspense 与 useTexture 缓存）。
// 把白色刮痕贴图套用到已有材质上（用于模块级共享材质，如 wallMaterial）
export function useWhiteScratchOn(material: THREE.MeshStandardMaterial) {
    const [map, normalMap, roughnessMap] = useTexture([baseColorUrl, normalUrl, roughnessUrl])

    useEffect(() => {
        // 只有颜色贴图需要 sRGB，法线/粗糙度保持线性数据
        map.colorSpace = THREE.SRGBColorSpace
        normalMap.colorSpace = THREE.NoColorSpace
        roughnessMap.colorSpace = THREE.NoColorSpace

        for (const texture of [map, normalMap, roughnessMap]) {
            texture.wrapS = texture.wrapT = THREE.RepeatWrapping
            texture.anisotropy = 8
            texture.needsUpdate = true
        }

        material.map = map
        material.normalMap = normalMap
        material.roughnessMap = roughnessMap
        material.needsUpdate = true

        return () => {
            material.map = null
            material.normalMap = null
            material.roughnessMap = null
            material.needsUpdate = true
        }
    }, [material, map, normalMap, roughnessMap])
}
