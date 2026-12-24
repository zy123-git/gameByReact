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

// 以下 5 个材质是材质库的共享槽位，贴图与参数在 Canvas 内由 MaterialBinder 根据用户选择动态挂载
// 开始/终点地板：默认使用白色刮痕贴图
export const floorMaterial1 = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1, envMapIntensity: 2 })
// 障碍物地板：默认使用黑色刮痕贴图
export const floorMaterial2 = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1, envMapIntensity: 1.8 })
// 障碍物本体：默认使用灰色岩石砖块贴图
export const obstacleMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1 })
// 增益地块：默认青色纯色，与普通淡紫地板区分
export const boostMaterial = new THREE.MeshStandardMaterial({ color: '#2fc7b4', metalness: 0, roughness: 0.16, envMapIntensity: 1.8 })
// 四周墙壁：默认使用黑色刮痕贴图
export const wallMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1, envMapIntensity: 1.4 })
