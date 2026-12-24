import whiteScratchBaseColor from "~/assets/textures/white_scratch/basecolor.webp?url"
import whiteScratchNormal from "~/assets/textures/white_scratch/normal.webp?url"
import whiteScratchRoughness from "~/assets/textures/white_scratch/roughness.webp?url"

import blackScratchBaseColor from "~/assets/textures/black_scratch/basecolor.webp?url"
import blackScratchNormal from "~/assets/textures/black_scratch/normal.webp?url"
import blackScratchRoughness from "~/assets/textures/black_scratch/roughness.webp?url"

import grayRockBaseColor from "~/assets/textures/gray_rock_tile/basecolor.webp?url"
import grayRockNormal from "~/assets/textures/gray_rock_tile/normal.webp?url"
import grayRockRoughness from "~/assets/textures/gray_rock_tile/roughness.webp?url"

import purpleRockBaseColor from "~/assets/textures/purple_rock/basecolor.webp?url"
import purpleRockNormal from "~/assets/textures/purple_rock/normal.webp?url"
import purpleRockRoughness from "~/assets/textures/purple_rock/roughness.webp?url"

import rockTileBaseColor from "~/assets/textures/rock_tile/basecolor.webp?url"
import rockTileNormal from "~/assets/textures/rock_tile/normal.webp?url"
import rockTileRoughness from "~/assets/textures/rock_tile/roughness.webp?url"

export const MATERIAL_SLOTS = [
    { id: "startEndFloor", name: "开始/终点地板" },
    { id: "obstacleFloor", name: "障碍物地板" },
    { id: "obstacleBody", name: "障碍物本体" },
    { id: "boostTile", name: "增益地块" },
    { id: "wall", name: "四周墙壁" },
] as const

export type MaterialSlotId = (typeof MATERIAL_SLOTS)[number]["id"]

export type TexturedMaterialPreset = {
    id: string
    name: string
    kind: "textured"
    baseColorUrl: string
    normalUrl: string
    roughnessUrl: string
}

export type SolidMaterialPreset = {
    id: string
    name: string
    kind: "solid"
    color: string
    roughness: number
    metalness: number
}

export type MaterialPreset = TexturedMaterialPreset | SolidMaterialPreset

export const MATERIAL_PRESETS: MaterialPreset[] = [
    {
        id: "white_scratch",
        name: "白色刮痕",
        kind: "textured",
        baseColorUrl: whiteScratchBaseColor,
        normalUrl: whiteScratchNormal,
        roughnessUrl: whiteScratchRoughness,
    },
    {
        id: "black_scratch",
        name: "黑色刮痕",
        kind: "textured",
        baseColorUrl: blackScratchBaseColor,
        normalUrl: blackScratchNormal,
        roughnessUrl: blackScratchRoughness,
    },
    {
        id: "gray_rock_tile",
        name: "灰色岩石砖",
        kind: "textured",
        baseColorUrl: grayRockBaseColor,
        normalUrl: grayRockNormal,
        roughnessUrl: grayRockRoughness,
    },
    {
        id: "purple_rock",
        name: "紫色岩石",
        kind: "textured",
        baseColorUrl: purpleRockBaseColor,
        normalUrl: purpleRockNormal,
        roughnessUrl: purpleRockRoughness,
    },
    {
        id: "rock_tile",
        name: "岩石砖块",
        kind: "textured",
        baseColorUrl: rockTileBaseColor,
        normalUrl: rockTileNormal,
        roughnessUrl: rockTileRoughness,
    },
    {
        id: "boost_solid",
        name: "青色纯色",
        kind: "solid",
        color: "#2fc7b4",
        roughness: 0.16,
        metalness: 0,
    },
]

export type MaterialPresetId = (typeof MATERIAL_PRESETS)[number]["id"]

export function getMaterialPreset(id: MaterialPresetId): MaterialPreset {
    return MATERIAL_PRESETS.find((preset) => preset.id === id) ?? MATERIAL_PRESETS[0]
}

export function isMaterialPresetId(value: unknown): value is MaterialPresetId {
    return typeof value === "string" && MATERIAL_PRESETS.some((preset) => preset.id === value)
}

export const DEFAULT_ASSIGNMENTS: Record<MaterialSlotId, MaterialPresetId> = {
    startEndFloor: "white_scratch",
    obstacleFloor: "black_scratch",
    obstacleBody: "gray_rock_tile",
    boostTile: "boost_solid",
    wall: "black_scratch",
}
