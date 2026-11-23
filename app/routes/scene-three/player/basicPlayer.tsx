import { RigidBody,RapierRigidBody,useRapier } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useKeyboardControls } from "@react-three/drei";
import { useRef, useEffect, useState } from "react";
import * as THREE from "three"

export default function Player(){
    const [subscribeKeys, getKeys] = useKeyboardControls()
    const body = useRef<RapierRigidBody>(null)
    const { rapier, world } = useRapier()
    const [smoothedCameraPosition] = useState(()=>new THREE.Vector3)
    const [smoothedCameraTarget] = useState(()=>new THREE.Vector3)

    const jump = ()=>{
        if (!body.current) return
        const origin = body.current.translation()
        origin.y -= 0.31
        const direction = {x:0,y:-1,z:0}
        const ray = new rapier.Ray(origin,direction)
        const hit = world.castRay(ray,10,true,undefined,undefined,undefined,body.current)

        if(hit && hit.timeOfImpact < 0.15)
            body.current.applyImpulse({x:0,y:0.5,z:0},true)
    }

    useEffect(()=>{
        const unsubscribeJump = subscribeKeys(
        (state)=>{//监听器
            return state.jump
        },
        (value)=>{//响应函数
            if(value)
                jump()
        }) 

        return ()=>{
            unsubscribeJump()
        }
    },[])

    useFrame((state,delta)=>{
        const { forward, backward, leftward, rightward} = getKeys()

        const impulse = {x:0,y:0,z:0}
        const torque = {x:0,y:0,z:0}

        const impulseStrength = delta * 0.6
        const torqueStrength =  delta * 0.2

        if(forward){
            impulse.z += impulseStrength
            torque.x += torqueStrength
        }
        if(rightward){
            impulse.x -= impulseStrength
            torque.z += torqueStrength
        }
        if(backward){
            impulse.z -= impulseStrength
            torque.x -= torqueStrength
        }
        if(leftward){
            impulse.x += impulseStrength
            torque.z -= torqueStrength
        }

        body.current?.applyImpulse(impulse,true)
        body.current?.applyTorqueImpulse(torque,true)

        //相机控制
        if(!body.current) return //判空，如果不做后面所有相关值都要判空
        const bodyPosition = body.current.translation()
        const cameraPosition = new THREE.Vector3(bodyPosition.x,bodyPosition.y+0.65,bodyPosition.z-2.25)
        const cameraTarget = new THREE.Vector3(bodyPosition.x,bodyPosition.y+0.25,bodyPosition.z)

        smoothedCameraPosition.lerp(cameraPosition, delta * 5)
        smoothedCameraTarget.lerp(cameraTarget, delta * 5)

        state.camera.position.copy(smoothedCameraPosition)
        state.camera.lookAt(smoothedCameraTarget)

    })

    return<>
        <RigidBody
            ref={body}
            colliders="ball"
            position={[0,1,0]}
            restitution={0.2}
            friction={1}
            angularDamping={0.5}
            linearDamping={0.5}
        >
            <mesh castShadow>
                <icosahedronGeometry args={[0.3,1]}></icosahedronGeometry>
                <meshStandardMaterial flatShading color="mediumpurple"></meshStandardMaterial>
            </mesh>
        </RigidBody>
            
    </>
}