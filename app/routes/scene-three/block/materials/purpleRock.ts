import * as THREE from "three"
import { useEffect, useMemo } from "react"
import { useTexture } from "@react-three/drei"
import baseColorUrl from "~/assets/textures/purple_rock/basecolor.webp?url"
import normalUrl from "~/assets/textures/purple_rock/normal.webp?url"
import roughnessUrl from "~/assets/textures/purple_rock/roughness.webp?url"

// 紫色岩石：basecolor + normal + roughness 三张贴图组成的 PBR 材质。
// 必须在 <Canvas> 内部调用（依赖 R3F 的 Suspense 与 useTexture 缓存）。
export function usePurpleRockMaterial() {
    const [map, normalMap, roughnessMap] = useTexture([baseColorUrl, normalUrl, roughnessUrl])

    const material = useMemo(() => {
        // 只有颜色贴图需要 sRGB，法线/粗糙度保持线性数据
        map.colorSpace = THREE.SRGBColorSpace
        normalMap.colorSpace = THREE.NoColorSpace
        roughnessMap.colorSpace = THREE.NoColorSpace

        for (const texture of [map, normalMap, roughnessMap]) {
            texture.wrapS = texture.wrapT = THREE.RepeatWrapping
            texture.anisotropy = 8
            texture.needsUpdate = true
        }

        return new THREE.MeshStandardMaterial({
            map,
            normalMap,
            roughnessMap,
            // 贴图里已是完整粗糙度，factor 设为 1 避免二次相乘
            roughness: 1,
            metalness: 0,
        })
    }, [map, normalMap, roughnessMap])

    // 材质按实例持有，卸载时释放；贴图由 drei 缓存统一管理，不要 dispose
    useEffect(() => () => material.dispose(), [material])

    return material
}

// 把紫色岩石贴图套用到已有材质上（用于模块级共享材质，如 wallMaterial）
export function usePurpleRockOn(material: THREE.MeshStandardMaterial) {
    const [map, normalMap, roughnessMap] = useTexture([baseColorUrl, normalUrl, roughnessUrl])

    useEffect(() => {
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
