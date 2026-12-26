import * as THREE from "three"

// 低多边形“遗迹机关”风格的共享材质：
// 深色石质 / 旧青铜 / 旧铁做基底，彩色部分只保留在核心和边缘发光层。

function setupTexture(texture: THREE.DataTexture, srgb: boolean) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.magFilter = THREE.LinearFilter
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    texture.needsUpdate = true
    return texture
}

function hash2(x: number, y: number, seed: number) {
    const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123
    return value - Math.floor(value)
}

function smoothstep(edge0: number, edge1: number, x: number) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)
}

function createGrainMaps(seed: number, strength: number) {
    const size = 64
    const heights = new Float32Array(size * size)

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = x / size
            const v = y / size
            // 周期正弦叠加，保证平铺时首尾连续
            heights[y * size + x] =
                Math.sin((u * 2 + v * 1) * Math.PI * 2 + seed * 1.3) * 0.45 +
                Math.sin((u * 1 - v * 3) * Math.PI * 2 + seed * 2.1) * 0.3 +
                Math.sin((u * 5 + v * 4) * Math.PI * 2 + seed * 0.7) * 0.18 +
                Math.sin((u * 7 - v * 6) * Math.PI * 2 + seed * 3.1) * 0.1
        }
    }

    const normalData = new Uint8Array(size * size * 4)
    const roughnessData = new Uint8Array(size * size * 4)

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const idx = y * size + x
            const hL = heights[y * size + ((x - 1 + size) % size)]
            const hR = heights[y * size + ((x + 1) % size)]
            const hU = heights[((y - 1 + size) % size) * size + x]
            const hD = heights[((y + 1) % size) * size + x]

            let nx = -(hR - hL) * strength
            let ny = -(hD - hU) * strength
            let nz = 1
            const len = Math.hypot(nx, ny, nz)
            nx /= len
            ny /= len
            nz /= len

            const n4 = idx * 4
            normalData[n4] = Math.round((nx * 0.5 + 0.5) * 255)
            normalData[n4 + 1] = Math.round((ny * 0.5 + 0.5) * 255)
            normalData[n4 + 2] = Math.round((nz * 0.5 + 0.5) * 255)
            normalData[n4 + 3] = 255

            const h = heights[idx]
            const rough = Math.min(0.88, Math.max(0.28, 0.56 + h * 0.16 + (hash2(x, y, seed) - 0.5) * 0.06))
            const value = Math.round(rough * 255)
            roughnessData[n4] = value
            roughnessData[n4 + 1] = value
            roughnessData[n4 + 2] = value
            roughnessData[n4 + 3] = 255
        }
    }

    return {
        normalMap: setupTexture(new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat), false),
        roughnessMap: setupTexture(new THREE.DataTexture(roughnessData, size, size, THREE.RGBAFormat), false),
    }
}

function createHazardMaps() {
    const size = 64
    const heights = new Float32Array(size * size)
    const baseData = new Uint8Array(size * size * 4)
    const normalData = new Uint8Array(size * size * 4)
    const roughnessData = new Uint8Array(size * size * 4)
    const emissiveData = new Uint8Array(size * size * 4)

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = x / size
            const v = y / size
            const idx = y * size + x
            const n4 = idx * 4
            // 每个 UV 单元是一格：边缘是凸起的发光金属格栅，内部是暗色石质/金属底
            const edgeDist = Math.min(u, 1 - u, v, 1 - v)
            const bar = 1 - smoothstep(0.028, 0.09, edgeDist)
            heights[idx] = bar

            const noise = hash2(x, y, 4.2)
            const base = 30 + noise * 10
            const baseR = base + 4
            const baseG = base - 1
            const baseB = base + 2
            const barR = 94
            const barG = 50
            const barB = 32
            const mix = bar * bar
            baseData[n4] = Math.round(baseR + (barR - baseR) * mix)
            baseData[n4 + 1] = Math.round(baseG + (barG - baseG) * mix)
            baseData[n4 + 2] = Math.round(baseB + (barB - baseB) * mix)
            baseData[n4 + 3] = 255

            const rough = 0.78 - 0.42 * mix + (noise - 0.5) * 0.05
            const roughValue = Math.round(Math.min(0.9, Math.max(0.25, rough)) * 255)
            roughnessData[n4] = roughValue
            roughnessData[n4 + 1] = roughValue
            roughnessData[n4 + 2] = roughValue
            roughnessData[n4 + 3] = 255

            const glow = bar > 0.02 ? 0.45 + 0.55 * bar : 0
            emissiveData[n4] = Math.round(255 * glow)
            emissiveData[n4 + 1] = Math.round(108 * glow)
            emissiveData[n4 + 2] = Math.round(34 * glow)
            emissiveData[n4 + 3] = 255
        }
    }

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const idx = y * size + x
            const n4 = idx * 4
            const hL = heights[y * size + ((x - 1 + size) % size)]
            const hR = heights[y * size + ((x + 1) % size)]
            const hU = heights[((y - 1 + size) % size) * size + x]
            const hD = heights[((y + 1) % size) * size + x]

            let nx = -(hR - hL) * 2.6
            let ny = -(hD - hU) * 2.6
            let nz = 1
            const len = Math.hypot(nx, ny, nz)
            nx /= len
            ny /= len
            nz /= len

            normalData[n4] = Math.round((nx * 0.5 + 0.5) * 255)
            normalData[n4 + 1] = Math.round((ny * 0.5 + 0.5) * 255)
            normalData[n4 + 2] = Math.round((nz * 0.5 + 0.5) * 255)
            normalData[n4 + 3] = 255
        }
    }

    return {
        map: setupTexture(new THREE.DataTexture(baseData, size, size, THREE.RGBAFormat), true),
        normalMap: setupTexture(new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat), false),
        roughnessMap: setupTexture(new THREE.DataTexture(roughnessData, size, size, THREE.RGBAFormat), false),
        emissiveMap: setupTexture(new THREE.DataTexture(emissiveData, size, size, THREE.RGBAFormat), true),
    }
}

const grain = createGrainMaps(1.7, 1.35)
grain.normalMap.repeat.set(2, 2)
grain.roughnessMap.repeat.set(2, 2)

const hazard = createHazardMaps()
hazard.map.anisotropy = 4
hazard.normalMap.anisotropy = 4
hazard.roughnessMap.anisotropy = 4
hazard.emissiveMap.anisotropy = 4

// 石质基底：深色低饱和，作为道具与机关底座
export const propStoneMaterial = new THREE.MeshStandardMaterial({
    color: "#65585a",
    metalness: 0.06,
    roughness: 1,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: grain.roughnessMap,
    flatShading: true,
})

// 旧青铜：护符边框、道具底座
export const propBronzeMaterial = new THREE.MeshStandardMaterial({
    color: "#ad7838",
    metalness: 0.38,
    roughness: 1,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: grain.roughnessMap,
    flatShading: true,
})

// 旧铁：弹跳柱包边、道具托座
export const propIronMaterial = new THREE.MeshStandardMaterial({
    color: "#4a4350",
    metalness: 0.32,
    roughness: 1,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: grain.roughnessMap,
    flatShading: true,
})

// 道具核心：保留原有的金 / 青 / 紫红 / 红识别色，但只让核心和倒角发光
export const invincibleGemMaterial = new THREE.MeshStandardMaterial({
    color: "#ffd15c",
    emissive: "#f59e0b",
    emissiveIntensity: 0.72,
    metalness: 0.12,
    roughness: 0.34,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    flatShading: true,
})

export const speedGemMaterial = new THREE.MeshStandardMaterial({
    color: "#35dff2",
    emissive: "#06b6d4",
    emissiveIntensity: 0.78,
    metalness: 0.1,
    roughness: 0.32,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    flatShading: true,
})

export const clearGemMaterial = new THREE.MeshStandardMaterial({
    color: "#e879f9",
    emissive: "#c026d3",
    emissiveIntensity: 0.72,
    metalness: 0.1,
    roughness: 0.34,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    flatShading: true,
})

export const lifeGemMaterial = new THREE.MeshStandardMaterial({
    color: "#ff6b81",
    emissive: "#e11d48",
    emissiveIntensity: 0.68,
    metalness: 0.08,
    roughness: 0.36,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    flatShading: true,
})

// 危险边缘：暗色金属格栅 + 橙色发光网格线
export const hazardMaterial = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    map: hazard.map,
    normalMap: hazard.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 1,
    roughnessMap: hazard.roughnessMap,
    metalness: 0.32,
    emissive: "#ffffff",
    emissiveMap: hazard.emissiveMap,
    emissiveIntensity: 1.15,
})

// 弹跳柱主体：深青色旧橡胶/矿石质感，不整体自发光，只靠 PBR 受光与阴影表现体积
export const bumperMaterial = new THREE.MeshStandardMaterial({
    color: "#1a4a52",
    metalness: 0.18,
    roughness: 1,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: grain.roughnessMap,
    flatShading: true,
})

// 弹跳柱细箍：仅窄环使用青色自发光，减少大面积纯色发光
export const bumperGlowMaterial = new THREE.MeshStandardMaterial({
    color: "#187b86",
    emissive: "#22d3ee",
    emissiveIntensity: 0.8,
    metalness: 0.1,
    roughness: 0.35,
    flatShading: true,
})

// 坑洞/断桥底部：深色岩石质感，取代原本的纯深紫平面
export const pitMaterial = new THREE.MeshStandardMaterial({
    color: "#352c3d",
    metalness: 0.12,
    roughness: 1,
    normalMap: grain.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: grain.roughnessMap,
    flatShading: true,
})
