import * as THREE from "three"

// 赛道所有方块共用的基础几何与材质，拆出来供 basic 与 obstacles 共同引用
export const boxGeometry = new THREE.BoxGeometry(1, 1, 1)

// 开始/终点地板：紫金色（紫底 + 暖色天空反射出的金色高光）
export const floorMaterial1 = new THREE.MeshStandardMaterial({ color: '#8e34ed', metalness: 0, roughness: 0.12, envMapIntensity: 2 })
// 障碍物地板：淡紫色
export const floorMaterial2 = new THREE.MeshStandardMaterial({ color: '#ab84f2', metalness: 0, roughness: 0.18, envMapIntensity: 1.8 })
// 障碍物本体保持橙色
export const obstacleMaterial = new THREE.MeshStandardMaterial({ color: 'orangered', metalness: 0, roughness: 0.1 })
// 四周墙壁：深紫，保留一定粗糙度让反射更柔和
export const wallMaterial = new THREE.MeshStandardMaterial({ color: '#8c54d6', metalness: 0, roughness: 0.22, envMapIntensity: 1.4 })
