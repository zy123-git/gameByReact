import * as THREE from "three"
import { Suspense, useEffect } from "react"
import { useTexture } from "@react-three/drei"
import {
    boostMaterial,
    floorMaterial1,
    floorMaterial2,
    obstacleMaterial,
    wallMaterial,
} from "../block/assets"
import {
    MATERIAL_PRESETS,
    MATERIAL_SLOTS,
    getMaterialPreset,
    type MaterialPreset,
    type MaterialSlotId,
    type SolidMaterialPreset,
    type TexturedMaterialPreset,
} from "./catalog"
import { useMaterialLibraryStore } from "./store"

const SLOT_MATERIALS: Record<MaterialSlotId, THREE.MeshStandardMaterial> = {
    startEndFloor: floorMaterial1,
    obstacleFloor: floorMaterial2,
    obstacleBody: obstacleMaterial,
    boostTile: boostMaterial,
    wall: wallMaterial,
}

function TexturedSlotBinder({
    slot,
    preset,
}: {
    slot: MaterialSlotId
    preset: TexturedMaterialPreset
}) {
    const [map, normalMap, roughnessMap] = useTexture([
        preset.baseColorUrl,
        preset.normalUrl,
        preset.roughnessUrl,
    ])

    useEffect(() => {
        map.colorSpace = THREE.SRGBColorSpace
        normalMap.colorSpace = THREE.NoColorSpace
        roughnessMap.colorSpace = THREE.NoColorSpace

        for (const texture of [map, normalMap, roughnessMap]) {
            texture.wrapS = texture.wrapT = THREE.RepeatWrapping
            texture.anisotropy = 8
            texture.needsUpdate = true
        }

        const material = SLOT_MATERIALS[slot]
        material.map = map
        material.normalMap = normalMap
        material.roughnessMap = roughnessMap
        material.color.set("#ffffff")
        material.roughness = 1
        material.metalness = 0
        material.needsUpdate = true
    }, [slot, map, normalMap, roughnessMap])

    return null
}

function SolidSlotBinder({
    slot,
    preset,
}: {
    slot: MaterialSlotId
    preset: SolidMaterialPreset
}) {
    useEffect(() => {
        const material = SLOT_MATERIALS[slot]
        material.map = null
        material.normalMap = null
        material.roughnessMap = null
        material.color.set(preset.color)
        material.roughness = preset.roughness
        material.metalness = preset.metalness
        material.needsUpdate = true
    }, [slot, preset])

    return null
}

function SlotBinder({ slot, preset }: { slot: MaterialSlotId; preset: MaterialPreset }) {
    if (preset.kind === "solid") {
        return <SolidSlotBinder slot={slot} preset={preset} />
    }
    return <TexturedSlotBinder slot={slot} preset={preset} />
}

// 挂在 <Canvas> 内：订阅材质库状态，把选中材质的贴图与参数绑定到 5 个共享材质槽位
export default function MaterialBinder() {
    const assignments = useMaterialLibraryStore((state) => state.assignments)
    const hydrate = useMaterialLibraryStore((state) => state.hydrate)

    useEffect(() => {
        hydrate()
    }, [hydrate])

    // 材质库数量有限，挂载后预热全部贴图，面板切换时尽量立即生效
    useEffect(() => {
        for (const preset of MATERIAL_PRESETS) {
            if (preset.kind !== "textured") continue
            useTexture.preload(preset.baseColorUrl)
            useTexture.preload(preset.normalUrl)
            useTexture.preload(preset.roughnessUrl)
        }
    }, [])

    return (
        <>
            {MATERIAL_SLOTS.map(({ id: slot }) => {
                const preset = getMaterialPreset(assignments[slot])
                return (
                    <Suspense key={slot} fallback={null}>
                        <SlotBinder slot={slot} preset={preset} />
                    </Suspense>
                )
            })}
        </>
    )
}
