import * as THREE from "three"

// 赛道所有方块共用的基础几何与材质，拆出来供 basic 与 obstacles 共同引用
export const boxGeometry = new THREE.BoxGeometry(1, 1, 1)

// 岩石贴图单个平铺对应的世界尺寸
export const ROCK_TILE_SIZE = 1

// 按真实尺寸创建盒体并按六个面各自的世界尺寸缩放 UV，让共享贴图在不同长宽比下保持一致的密度
export function createTiledBoxGeometry(width: number, height: number, depth: number, tileSize = ROCK_TILE_SIZE) {
    const geometry = new THREE.BoxGeometry(width, height, depth)
    const uv = geometry.attributes.uv

    // BoxGeometry 默认每面 4 个顶点，顺序为 +x, -x, +y, -y, +z, -z
    const repeats: [number, number][] = [
        [depth / tileSize, height / tileSize], // +x
        [depth / tileSize, height / tileSize], // -x
        [width / tileSize, depth / tileSize],  // +y
        [width / tileSize, depth / tileSize],  // -y
        [width / tileSize, height / tileSize], // +z
        [width / tileSize, height / tileSize], // -z
    ]

    repeats.forEach(([repeatU, repeatV], face) => {
        for (let i = 0; i < 4; i++) {
            const index = face * 4 + i
            uv.setXY(index, uv.getX(index) * repeatU, uv.getY(index) * repeatV)
        }
    })
    uv.needsUpdate = true

    return geometry
}

// 障碍物盒体：使用按面平铺的 UV，避免岩石贴图被非等比缩放拉伸
export const obstacleBarGeometry = createTiledBoxGeometry(3.5, 0.3, 0.3)
export const obstacleAxeGeometry = createTiledBoxGeometry(1.5, 1.5, 0.3)
// 障碍物地板：使用按面平铺的 UV，避免刮痕贴图被非等比缩放拉伸
export const floorGeometry = createTiledBoxGeometry(4, 0.2, 4)

// 开始/终点地板：使用白色刮痕贴图（贴图在 Cell 中通过 useWhiteScratchOn 挂载），颜色与粗糙度由贴图决定
export const floorMaterial1 = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1, envMapIntensity: 2 })
// 障碍物地板：使用黑色刮痕贴图（贴图在 Cell 中通过 useScratchOn 挂载），颜色与粗糙度由贴图决定
export const floorMaterial2 = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1, envMapIntensity: 1.8 })
// 障碍物本体：使用灰色岩石砖块贴图（贴图在 Cell 中通过 useGrayRockTileOn 挂载），颜色与粗糙度由贴图决定
export const obstacleMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1 })
// 增益地块：青色，与普通淡紫地板区分
export const boostMaterial = new THREE.MeshStandardMaterial({ color: '#2fc7b4', metalness: 0, roughness: 0.16, envMapIntensity: 1.8 })
// 四周墙壁：使用黑色刮痕贴图（贴图在 Bounds 中通过 useScratchOn 挂载），颜色与粗糙度由贴图决定
export const wallMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1, envMapIntensity: 1.4 })
// 坑洞内壁与坑底：深色岩石，视觉上和正常地板明显区分
export const pitMaterial = new THREE.MeshStandardMaterial({ color: '#2b2233', metalness: 0.05, roughness: 0.95 })
// 危险边缘警示条：橙红自发光，提示前方有坑洞/断桥
export const hazardMaterial = new THREE.MeshStandardMaterial({
    color: '#ff6a2b',
    emissive: '#ff3b00',
    emissiveIntensity: 0.8,
    metalness: 0.1,
    roughness: 0.4,
})
// 弹跳柱：亮青色弹性表面
export const bumperMaterial = new THREE.MeshStandardMaterial({
    color: '#39e0ff',
    emissive: '#0aa8d8',
    emissiveIntensity: 0.45,
    metalness: 0.1,
    roughness: 0.25,
})
