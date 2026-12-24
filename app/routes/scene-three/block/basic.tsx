import * as THREE from "three"
import { RigidBody, CuboidCollider } from "@react-three/rapier"
import { useMemo, useEffect } from "react"
import { useGLTF, Float, Text } from "@react-three/drei"
import { attachTroikaSdfText } from "../shaders/textSdf"
import { floorGeometry, floorMaterial1, floorMaterial2, wallMaterial, obstacleMaterial } from "./assets"
import { isHazardBlock, pickBlock } from "./blocks"
import ItemPickup from "./items/ItemPickup"
import { ITEM_TYPES, type ItemType } from "./items/types"
import useGame from "../stroe/useGame"
import { useScratchOn } from "./materials/scratch"
import { useWhiteScratchOn } from "./materials/whiteScratch"
import { useGrayRockTileOn } from "./materials/grayRockTile"

function BlockStart({ position = [0, 0, 0] }: { position?: THREE.Vector3Tuple }){
    return <group position={ position }>
        <Float floatIntensity={0.5} rotationIntensity={0.5}>
            <Text
                ref={attachTroikaSdfText}
                font="/fonts/ChillCalligraphyChunQiu_ChenFeng.ttf"
                scale={0.2}
                position={[-0.75,0.65,0]}
                rotation-y={Math.PI-0.25}
            >
                游戏开始
                <meshBasicMaterial toneMapped={false} side={THREE.DoubleSide} />
            </Text>
        </Float>

        <mesh  
          geometry={floorGeometry}
          material={floorMaterial1}
          position={[0, -0.1, 0]}
          receiveShadow={true}

        >

        </mesh>
        {/* 起点地板碰撞体（赛道底板已改为逐格提供，坑洞才能真实挖空） */}
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />
    </group>
}

function BlockEnd({ position = [0, 0, 0] }: { position?: THREE.Vector3Tuple }){
   const hub = useGLTF('/model/magic_book.glb')

   useEffect(() => {
        hub.scene.traverse((obj) => {
            obj.castShadow = true

            const mesh = obj as THREE.Mesh
            if (!mesh.isMesh) return

            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            materials.forEach((mat) => {
                const m = mat as THREE.MeshStandardMaterial

                if (m.emissiveMap) {
                    m.emissiveIntensity = 5   // 1 = 模型原值，0.3~0.6 通常比较自然
                }
            })
        })
   }, [hub])

   return <group position={ position }>
        <Float floatIntensity={0.5} rotationIntensity={0.5}>
            <Text
                ref={attachTroikaSdfText}
                font="/fonts/ChillCalligraphyChunQiu_ChenFeng.ttf"
                scale={0.2}
                position={[-0.75,0.65,0]}
                rotation-y={Math.PI-0.25}
            >
                这里就是终点了
                <meshBasicMaterial toneMapped={false} side={THREE.DoubleSide} />
            </Text>
        </Float>
        <mesh  
          geometry={floorGeometry}
          material={floorMaterial1}
          position={[0, -0.1, 0]}
          receiveShadow={true}
        >
        </mesh>
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />
        <RigidBody 
            type="fixed" 
            position={[0,0.3,0]}
            restitution={0.2} 
            friction={0}
        >
            <group scale={0.5}>
                <primitive
                    object={ hub.scene }
                >
                </primitive>   
            </group>

        </RigidBody>
        
    </group>
}

// 按真实尺寸创建盒体，并按六个面各自对应的世界尺寸缩放 UV，
// 让共享的墙面材质在不同长宽比下保持一致的岩石平铺密度
function createTiledBox(width: number, height: number, depth: number, tileSize: number) {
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

function Bounds({length=1}){
    // 给共享的墙壁材质挂上黑色刮痕贴图
    useScratchOn(wallMaterial)

    const wallWidth = 0.3
    const wallHeight = 1.5
    const tileSize = 1.5
    const sideLength = (length + 2) * 4

    // 赛道范围：起点格 z=-2，终点格 z=(length+1)*4+2
    const startZ = -2
    const endZ = (length + 1) * 4 + 2
    const centerZ = (startZ + endZ) / 2
    const halfDepth = (endZ - startZ) / 2
    // 空气墙高度：覆盖坑洞深度到跳跃最高点之上，防止球飞出赛道两侧
    const airWallBottom = -3
    const airWallHeight = 10
    const airWallCenterY = airWallBottom + airWallHeight / 2

    const { sideGeometry, backGeometry } = useMemo(() => ({
        sideGeometry: createTiledBox(wallWidth, wallHeight, sideLength, tileSize),
        backGeometry: createTiledBox(4, wallHeight, wallWidth, tileSize),
    }), [sideLength])

    useEffect(() => () => {
        sideGeometry.dispose()
        backGeometry.dispose()
    }, [sideGeometry, backGeometry])

    return<>
        {/* 可见矮墙：保留原有视觉风格 */}
        <RigidBody type="fixed" restitution={0.2} friction={0}>
            <mesh
                position={[2.15,0.75,(length*2)+2]}
                geometry={sideGeometry}
                material={wallMaterial}
                castShadow={true}            
            ></mesh>
            <mesh
                position={[-2.15,0.75,(length*2)+2]}
                geometry={sideGeometry}
                material={wallMaterial}
                receiveShadow={true}
            ></mesh>
            <mesh
                position={[0,0.75,(length+2)*4-2]}
                geometry={backGeometry}
                material={wallMaterial}
                receiveShadow={true}
            ></mesh>
        </RigidBody>

        {/* 不可见空气墙：左右高护栏 + 起点/终点封口。
            地板碰撞逐格提供，坑洞真实挖空；不设底部兜底网，掉入坑洞会直接判定失败。 */}
        <RigidBody type="fixed" colliders={false} restitution={0.2} friction={0.4}>
            <CuboidCollider args={[0.25, airWallHeight / 2, halfDepth]} position={[2.25, airWallCenterY, centerZ]} />
            <CuboidCollider args={[0.25, airWallHeight / 2, halfDepth]} position={[-2.25, airWallCenterY, centerZ]} />
            <CuboidCollider args={[2.5, airWallHeight / 2, 0.25]} position={[0, airWallCenterY, startZ - 0.25]} />
            <CuboidCollider args={[2.5, airWallHeight / 2, 0.25]} position={[0, airWallCenterY, endZ + 0.25]} />
        </RigidBody>
    </>
}

export default function Cell({ count = 8 , seed=0 }){
    // 给共享的障碍物材质挂上灰色岩石砖块贴图，地板分别挂上白色/黑色刮痕贴图
    useGrayRockTileOn(obstacleMaterial)
    useWhiteScratchOn(floorMaterial1)
    useScratchOn(floorMaterial2)

    const obstaclesCleared = useGame((state)=>state.obstaclesCleared)

    const blocks = useMemo(()=>{
        const blocks = []

        let prevHazard = false
        for(let i = 0; i < count; i++){
            const type = pickBlock(prevHazard)
            blocks.push(type)
            prevHazard = isHazardBlock(type)
        }

        return blocks
    },[count,seed])

    // 在非坑洞/断桥地块上随机刷新道具，重开（seed 变化）时重新生成
    const items = useMemo(()=>{
        const spawned: { type: ItemType; position: [number, number, number] }[] = []
        blocks.forEach((Block, index)=>{
            if (isHazardBlock(Block)) return
            if (Math.random() > 0.4) return
            const type = ITEM_TYPES[Math.floor(Math.random() * ITEM_TYPES.length)]
            const x = (Math.random() - 0.5) * 2.6
            const z = (index + 1) * 4 + (Math.random() - 0.5) * 1.6
            spawned.push({ type, position: [x, 0.5, z] })
        })
        return spawned
    },[blocks,seed])

    return <>
        <BlockStart position={[0,0,0]}></BlockStart>
        { blocks.map((Block, index)=>(
            <Block
                key={index}
                position={[0,0,(index+1)*4]}
                cleared={obstaclesCleared}
            />
        ))}
        { items.map((item, index)=>(
            <ItemPickup key={index} type={item.type} position={item.position} />
        ))}
        <BlockEnd position={[0,0,(count+1)*4]}></BlockEnd>
        <Bounds length={count}></Bounds>
    </>
}
