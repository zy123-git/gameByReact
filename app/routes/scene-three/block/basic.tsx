import * as THREE from "three"
import { RigidBody, CuboidCollider } from "@react-three/rapier"
import { useMemo, useEffect } from "react"
import { useGLTF, Float, Text } from "@react-three/drei"
import { attachTroikaSdfText } from "../shaders/textSdf"
import { floorGeometry, floorMaterial1, floorMaterial2, createTiledBoxGeometry, wallMaterial } from "./assets"
import { isHazardBlock, pickBlock } from "./blocks"
import ItemPickup from "./items/ItemPickup"
import { sampleItemSpawnPosition } from "./items/spawn"
import { ITEM_TYPES, type ItemType } from "./items/types"
import useGame from "../stroe/useGame"
import { createRng } from "../levels"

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
        {/* 终点魔法书仅为装饰模型，不生成碰撞体，避免冲过终点线后被模型碰撞挡住 */}
        <group position={[0,0.3,0]}>
            <group scale={0.5}>
                <primitive
                    object={ hub.scene }
                >
                </primitive>
            </group>
        </group>

    </group>
}

// 四周实体围墙参数：墙内表面与赛道外缘严格齐平，不占用赛道宽度，也不会出现「隐形空气墙」
const WALL_THICKNESS = 0.2
const WALL_HEIGHT = 1.5

function Bounds({length=1}){
    // 赛道地板覆盖 z∈[-2, (length+1)*4+2]，总长 sideLength，中心 centerZ
    const sideLength = (length + 2) * 4
    const centerZ = (length * 2) + 2
    const endEdgeZ = (length + 1) * 4 + 2

    // 端墙宽度盖住两侧墙外缘，四角闭合无缝隙
    const endWallWidth = 4 + WALL_THICKNESS * 2
    const sideWallHalfLength = sideLength / 2
    const endWallHalfWidth = endWallWidth / 2
    const wallHalfHeight = WALL_HEIGHT / 2

    // 墙中心坐标（墙厚一半向外偏移，使墙内表面正好落在 x=±2、z=-2、z=endEdgeZ）
    const sideOffsetX = 2 + WALL_THICKNESS / 2
    const startWallZ = -2 - WALL_THICKNESS / 2
    const finishWallZ = endEdgeZ + WALL_THICKNESS / 2

    const sideWallGeometry = useMemo(
        () => createTiledBoxGeometry(WALL_THICKNESS, WALL_HEIGHT, sideLength),
        [sideLength],
    )
    const endWallGeometry = useMemo(
        () => createTiledBoxGeometry(endWallWidth, WALL_HEIGHT, WALL_THICKNESS),
        [endWallWidth],
    )

    useEffect(() => () => {
        sideWallGeometry.dispose()
        endWallGeometry.dispose()
    }, [sideWallGeometry, endWallGeometry])

    // 可见实体围墙（共享材质槽位 wallMaterial，可在材质面板换肤）+ 固定碰撞体。
    // 不带 obstacle 标记：撞墙只被物理挡回，不触发重击扣血/碎屏。终点判定 z > 4*length+2 早于终点后墙，不影响通关。
    return (
        <RigidBody type="fixed" colliders={false}>
            <mesh geometry={sideWallGeometry} material={wallMaterial} position={[sideOffsetX, wallHalfHeight, centerZ]} castShadow receiveShadow />
            <mesh geometry={sideWallGeometry} material={wallMaterial} position={[-sideOffsetX, wallHalfHeight, centerZ]} castShadow receiveShadow />
            <mesh geometry={endWallGeometry} material={wallMaterial} position={[0, wallHalfHeight, startWallZ]} castShadow receiveShadow />
            <mesh geometry={endWallGeometry} material={wallMaterial} position={[0, wallHalfHeight, finishWallZ]} castShadow receiveShadow />

            <CuboidCollider args={[WALL_THICKNESS / 2, wallHalfHeight, sideWallHalfLength]} position={[sideOffsetX, wallHalfHeight, centerZ]} friction={0.5} restitution={0.2} />
            <CuboidCollider args={[WALL_THICKNESS / 2, wallHalfHeight, sideWallHalfLength]} position={[-sideOffsetX, wallHalfHeight, centerZ]} friction={0.5} restitution={0.2} />
            <CuboidCollider args={[endWallHalfWidth, wallHalfHeight, WALL_THICKNESS / 2]} position={[0, wallHalfHeight, startWallZ]} friction={0.5} restitution={0.2} />
            <CuboidCollider args={[endWallHalfWidth, wallHalfHeight, WALL_THICKNESS / 2]} position={[0, wallHalfHeight, finishWallZ]} friction={0.5} restitution={0.2} />
        </RigidBody>
    )
}

export default function Cell({ count = 8 , seed=0 }){
    const obstaclesCleared = useGame((state)=>state.obstaclesCleared)

    const blocks = useMemo(()=>{
        const blocks = []
        const rng = createRng(seed)

        let prevHazard = false
        for(let i = 0; i < count; i++){
            const type = pickBlock(prevHazard, rng)
            blocks.push(type)
            prevHazard = isHazardBlock(type)
        }

        return blocks
    },[count,seed])

    // 按障碍物禁区采样安全点后刷新道具；使用独立确定性随机流，保证固定关卡每次一致
    const items = useMemo(()=>{
        const spawned: { type: ItemType; position: [number, number, number] }[] = []
        const rng = createRng(seed + 7919)
        blocks.forEach((Block, index)=>{
            if (rng() > 0.4) return
            const spot = sampleItemSpawnPosition(Block, rng)
            if (!spot) return
            const type = ITEM_TYPES[Math.floor(rng() * ITEM_TYPES.length)]
            const [localX, localZ] = spot
            spawned.push({ type, position: [localX, 0.5, (index + 1) * 4 + localZ] })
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
