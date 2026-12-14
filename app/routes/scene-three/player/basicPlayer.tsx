import { RigidBody,RapierRigidBody,useRapier,BallCollider,useBeforePhysicsStep} from "@react-three/rapier";
import type { CollisionEnterPayload } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useKeyboardControls } from "@react-three/drei";
import { useRef, useEffect, useState, use } from "react";
import * as THREE from "three"
import useGame from "../stroe/useGame";
import Ball from "./ball";

// 撞击速度门槛：达到即进入角度判定
const IMPACT_SPEED_THRESHOLD = 6
// 正面撞击判定：相对速度与表面外法线夹角需 > 170°（等价余弦阈值）
const HEAD_ON_COS = Math.cos(THREE.MathUtils.degToRad(150))

// 碰撞回调复用的临时向量，避免每帧分配
const _normal = new THREE.Vector3()
const _contact = new THREE.Vector3()
const _ballCenter = new THREE.Vector3()
const _delta = new THREE.Vector3()
const _relative = new THREE.Vector3()
const _otherVel = new THREE.Vector3()

export default function Player(){
    const [subscribeKeys, getKeys] = useKeyboardControls()
    const body = useRef<RapierRigidBody>(null)
    const { rapier, world } = useRapier()
    const [smoothedCameraPosition] = useState(()=>new THREE.Vector3)
    const [smoothedCameraTarget] = useState(()=>new THREE.Vector3)

    const start = useGame((state)=>state.start)
    const end = useGame((state)=>state.end)
    const restart = useGame((state)=>state.restart)
    const blocksCount = useGame((state)=>state.blocksCount)
    const hit = useGame((state)=>state.hit)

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

    // 碰撞前速度缓存：事件在物理解算之后派发，此时 linvel 已被撞击改变
    const velocity = useRef(new THREE.Vector3())

    useBeforePhysicsStep(()=>{
        const v = body.current?.linvel()
        if (!v) return
        velocity.current.set(v.x, v.y, v.z)
        // 供界面读取；界面不走 React 订阅，不会引起重渲染
        useGame.setState({ speed: velocity.current.length() })
    })

    // 地面、墙壁、障碍物都参与判定：速度达到门槛，且相对速度与表面法线夹角 > 170° 才触发
    const collisionEnter = ({ manifold, other }: CollisionEnterPayload)=>{
        if (velocity.current.length() < IMPACT_SPEED_THRESHOLD) return
        if (manifold.numSolverContacts() === 0) return

        const n = manifold.normal()
        _normal.set(n.x, n.y, n.z)
        if (_normal.lengthSq() === 0) return
        _normal.normalize()

        // 用「球心 - 接触点」把法线校正为指向小球一侧，规避 manifold / flipped 的方向约定
        const contact = manifold.solverContactPoint(0)
        _contact.set(contact.x, contact.y, contact.z)
        const center = body.current?.translation()
        if (!center) return
        _ballCenter.set(center.x, center.y, center.z)
        _delta.subVectors(_ballCenter, _contact)
        if (_delta.dot(_normal) < 0) _normal.negate()

        // 相对速度：小球速度 - 对方刚体速度（墙/地面为 0，移动障碍物取该步速度）
        _relative.copy(velocity.current)
        const otherVel = other.rigidBody?.linvel()
        if (otherVel) {
            _otherVel.set(otherVel.x, otherVel.y, otherVel.z)
            _relative.sub(_otherVel)
        }
        const relativeSpeed = _relative.length()
        if (relativeSpeed < 1e-6) return

        // 夹角 > 170° ⇔ cos < cos(170°)
        if (_relative.dot(_normal) / relativeSpeed > HEAD_ON_COS) return

        hit()
    }

    const reset = ()=>{
        body.current?.setTranslation({x:0,y:0,z:0},true)
        body.current?.setLinvel({x:0,y:0,z:0},true)
        body.current?.setAngvel({x:0,y:0,z:0},true)
    }

    useEffect(()=>{
        const unsubscribeRestart = useGame.subscribe(
            (state)=>{
                return state.phase
            },
            (value)=>{
                if(value=='ready')
                    reset()
            }
        )

        const unsubscribeJump = subscribeKeys(
            (state)=>{//监听器
                return state.jump
            },
            (value)=>{//响应函数
                if(value)
                    jump()
            }
        ) 

        const unsubscribeKeys = subscribeKeys(
            ()=>{
                start()
            }
        )

        return ()=>{
            unsubscribeJump()
            unsubscribeKeys()
            unsubscribeRestart()
        }
    },[])

    useFrame((state,delta)=>{
        const { forward, backward, leftward, rightward} = getKeys()

        const impulse = {x:0,y:0,z:0}
        const torque = {x:0,y:0,z:0}

        const impulseStrength = delta * 0.6
        const torqueStrength =  delta * 0.1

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

        //终点检测
        if(bodyPosition.z > blocksCount*4+2) 
            end()

        //掉落检测
        if(bodyPosition.y < -4)
            end()
    })

    return<>
        <RigidBody
            ref={body}
            colliders={false}
            position={[0,1,0]}
            restitution={0.2}
            friction={1}
            angularDamping={0.5}
            linearDamping={0.5}
            onCollisionEnter={collisionEnter}
        >
            <BallCollider args={[0.3]} restitution={0.2} friction={1}></BallCollider>
            <Ball />
        </RigidBody>
            
    </>
}