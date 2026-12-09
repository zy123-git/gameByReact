import * as THREE from "three";
import { RigidBody, CuboidCollider } from "@react-three/rapier"
import type { RapierRigidBody } from "@react-three/rapier";
import { useRef, useState, useMemo, useEffect } from "react"
import { useFrame } from "@react-three/fiber"
import { useGLTF, Float, Text } from "@react-three/drei";
import { attachTroikaSdfText } from "../shaders/textSdf";

const boxGeometry = new THREE.BoxGeometry(1,1,1)

// 开始/终点地板：紫金色（紫底 + 暖色天空反射出的金色高光）
const floorMaterial1 = new THREE.MeshStandardMaterial({ color: '#e2a406ff', metalness:0.9, roughness:0.12, envMapIntensity:2})
// 障碍物地板：淡紫色
const floorMaterial2 = new THREE.MeshStandardMaterial({ color: '#cfbcf3ff', metalness:0.75, roughness:0.18, envMapIntensity:1.8})
// 障碍物本体保持橙色
const obstacleMaterial = new THREE.MeshStandardMaterial({ color: 'orangered', metalness:0, roughness:0.1})
// 四周墙壁：深紫，保留一定粗糙度让反射更柔和
const wallMaterial = new THREE.MeshStandardMaterial({ color: '#946ec6ff', metalness:0.7, roughness:0.22, envMapIntensity:1.4})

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
          geometry={boxGeometry}
          scale={[4,0.2,4]}
          material={floorMaterial1}
          position={[0, -0.1, 0]}
          receiveShadow={true}

        >

        </mesh>    
    </group>
}

function BlockSpinner({ position = [0, 0, 0] }: { position?: THREE.Vector3Tuple }){
    const obstacle = useRef<RapierRigidBody>(null)
    const [ speed ] = useState(()=>(Math.random() + 0.2)*(Math.random()>0.5?1:-1))

    useFrame((state)=>{
        const rigidBody = obstacle.current;
        if (!rigidBody) return;

        const angle = state.clock.elapsedTime * speed;
        rigidBody.setNextKinematicRotation(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle),
    );

    })

    return <group position={ position }>
        <mesh  
          geometry={boxGeometry}
          scale={[4,0.2,4]}
          material={floorMaterial2}
          position={[0, -0.1, 0]}
          receiveShadow={true}

        >
        </mesh>
        <RigidBody
          ref={obstacle}
          type="kinematicPosition"
          userData={{ kind: 'obstacle' }}
          position={[0, 0.3, 0]}
          restitution={0.2}
          friction={0}   
        >
            <mesh  
                geometry={boxGeometry}
                scale={[3.5,0.3,0.3]}
                material={obstacleMaterial}
                position={[0, 0, 0]}
                castShadow={true}

                >
            </mesh>    
        </RigidBody>
        
    </group>
}

function BlockLimo({ position = [0, 0, 0] }: { position?: THREE.Vector3Tuple }){
    const obstacle = useRef<RapierRigidBody>(null)
    const [ speed ] = useState(()=>(Math.random() + 0.2)*(Math.random()>0.5?1:-1))
    const [timeOffset] = useState(()=>Math.random()*Math.PI*2)

    useFrame((state)=>{
        const rigidBody = obstacle.current;
        if (!rigidBody) return;

        const time = state.clock.elapsedTime * speed;
        const y = Math.sin(time+timeOffset) + 1.15
        obstacle.current?.setNextKinematicTranslation({ x: position[0], y: position[1] + y, z: position[2] })

    })

    return <group position={ position }>
        <mesh  
          geometry={boxGeometry}
          scale={[4,0.2,4]}
          material={floorMaterial2}
          position={[0, -0.1, 0]}
          receiveShadow={true}

        >
        </mesh>
        <RigidBody
          ref={obstacle}
          type="kinematicPosition"
          userData={{ kind: 'obstacle' }}
          position={[0, 0.3, 0]}
          restitution={0.2}
          friction={0}   
        >
            <mesh  
                geometry={boxGeometry}
                scale={[3.5,0.3,0.3]}
                material={obstacleMaterial}
                position={[0, 0, 0]}
                castShadow={true}

                >
            </mesh>    
        </RigidBody>
        
    </group>
}

function BlockAxe({ position = [0, 0, 0] }: { position?: THREE.Vector3Tuple }){
    const obstacle = useRef<RapierRigidBody>(null)
    const [ speed ] = useState(()=>(Math.random() + 0.2)*(Math.random()>0.5?1:-1))
    const [timeOffset] = useState(()=>Math.random()*Math.PI*2)

    useFrame((state)=>{
        const rigidBody = obstacle.current;
        if (!rigidBody) return;

        const time = state.clock.elapsedTime * speed;
        const x = Math.sin(time+timeOffset)*1.15
        obstacle.current?.setNextKinematicTranslation({ x: position[0] + x, y: position[1] + 0.75, z: position[2]})

    })

    return <group position={ position }>
        <mesh  
          geometry={boxGeometry}
          scale={[4,0.2,4]}
          material={floorMaterial2}
          position={[0, -0.1, 0]}
          receiveShadow={true}

        >
        </mesh>
        <RigidBody
          ref={obstacle}
          type="kinematicPosition"
          userData={{ kind: 'obstacle' }}
          position={[0, 0.3, 0]}
          restitution={0.2}
          friction={0}   
        >
            <mesh  
                geometry={boxGeometry}
                scale={[1.5,1.5,0.3]}
                material={obstacleMaterial}
                position={[0, 0, 0]}
                castShadow={true}

                >
            </mesh>    
        </RigidBody>
        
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
          geometry={boxGeometry}
          scale={[4,0.2,4]}
          material={floorMaterial1}
          position={[0, 0, 0]}
          receiveShadow={true}
        >
        </mesh>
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

function Bounds({length=1}){
    return<>
        <RigidBody type="fixed" restitution={0.2} friction={0}>
            <mesh
                position={[2.15,0.75,(length*2)+2]}
                geometry={boxGeometry}
                material={wallMaterial}
                scale={[0.3,1.5,(length+2)*4]}
                castShadow={true}            
            ></mesh>
            <mesh
                position={[-2.15,0.75,(length*2)+2]}
                geometry={boxGeometry}
                material={wallMaterial}
                scale={[0.3,1.5,(length+2)*4]}
                receiveShadow={true}
            ></mesh>
            <mesh
                position={[0,0.75,(length+2)*4-2]}
                geometry={boxGeometry}
                material={wallMaterial}
                scale={[4,1.5,0.3]}
                receiveShadow={true}
            ></mesh>
        </RigidBody>
        <CuboidCollider
            args={[2,0.1,(length+2)*2]}
            position={[0,-0.1,(length+2)*2-2]}
            restitution={0.2}
            friction={1}
        ></CuboidCollider>
    </>
}

export default function Cell({ count = 5 , seed=0}){
    const types = [ BlockSpinner, BlockLimo, BlockAxe ]

    const blocks = useMemo(()=>{
        const blocks = []

        for(let i = 0; i < count; i++){
            const type = types[Math.floor(Math.random()*types.length)]
            blocks.push(type)
        }

        return blocks
    },[count,types,seed])

    return <>
        <BlockStart position={[0,0,0]}></BlockStart>
        { blocks.map((Block, index)=>(
            <Block
                key={index}
                position={[0,0,(index+1)*4]}
            />
        ))}
        <BlockEnd position={[0,0,(count+1)*4]}></BlockEnd>
        <Bounds length={count}></Bounds>
    </>
}