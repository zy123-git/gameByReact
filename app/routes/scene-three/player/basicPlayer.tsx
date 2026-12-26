import { RigidBody,RapierRigidBody,useRapier,BallCollider,useBeforePhysicsStep} from "@react-three/rapier";
import type { CollisionEnterPayload } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useKeyboardControls } from "@react-three/drei";
import { useRef, useEffect, useState, use } from "react";
import * as THREE from "three"
import useGame, { DAMAGE_AMOUNT } from "../stroe/useGame";
import Ball from "./ball";
import BallGlow from "./ballGlow";
import { sampleZones } from "../block/buffs/runtime"
import { checkItemPickups } from "../block/items/runtime";
import { clearJump, controlState, hasBufferedJump, requestJump, resetControl } from "../input/controlState";

// 撞击速度门槛：达到即进入角度判定
const IMPACT_SPEED_THRESHOLD = 6
// 正面撞击判定：相对速度与表面外法线夹角需 > 170°（等价余弦阈值）
const HEAD_ON_COS = Math.cos(THREE.MathUtils.degToRad(150))
// 键盘/手势移动：与增益地块统一为「加速度 × 质量 × 物理步长」的冲量换算
const MOVE_ACCELERATION = 4.2       // m/s²（较原先 5.5 下调约 24%，配合阻尼提升后最高速约降 35%）
const MOVE_TORQUE_PER_SECOND = 0.08 // 每秒角冲量，按物理步长缩放
// 起跳锁：成功起跳后短时间内忽略新的跳跃请求，避免连续冲量叠加导致跳得过高
const JUMP_LOCK_MS = 250
// 弹跳柱主动弹开参数：速度越高触发越强，避免所有速度都变成同样弹跳
const BUMPER_MIN_SPEED = 2.0        // 低于此速度只保留被动弹性
const BUMPER_KICK_FACTOR = 0.35     // 按入射法向速度的比例追加弹开速度
const BUMPER_MAX_KICK = 2.4         // 单次主动加速上限（m/s）
const BUMPER_MAX_SPEED = 11.0       // 连环碰撞时的水平速度上限（m/s）
const BUMPER_COOLDOWN_MS = 150      // 同一根柱子的重复触发冷却
const BUMPER_FORWARD_BIAS = 0.15    // 主动踢出时轻微向出口 +z 引导
const BUMPER_CHAIN_WINDOW_MS = 1500 // 连击保护时间窗口
const BUMPER_MAX_CHAIN_HITS = 10    // 窗口内主动弹开次数上限，超过后仅保留被动弹性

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
    const resolveImpact = useGame((state)=>state.resolveImpact)
    const fallFail = useGame((state)=>state.fallFail)
    const shieldRef = useRef<THREE.Mesh>(null)

    // 上次成功起跳时间，用于起跳锁
    const lastJumpAt = useRef(0)

    const jump = (): boolean =>{
        if (!body.current) return false
        const now = performance.now()
        if (now - lastJumpAt.current < JUMP_LOCK_MS) return false
        const origin = body.current.translation()
        origin.y -= 0.31
        const direction = {x:0,y:-1,z:0}
        const ray = new rapier.Ray(origin,direction)
        const hit = world.castRay(ray,10,true,undefined,undefined,undefined,body.current)

        if(hit && hit.timeOfImpact < 0.15) {
            body.current.applyImpulse({x:0,y:0.5,z:0},true)
            lastJumpAt.current = now
            return true
        }
        return false
    }

    // 碰撞前速度缓存：事件在物理解算之后派发，此时 linvel 已被撞击改变
    const velocity = useRef(new THREE.Vector3())
    // 每根弹跳柱独立的触发冷却，key 为柱子 RigidBody handle
    const bumperCooldowns = useRef(new Map<number, number>())
    // 连击保护：短时间内触发次数过多时停止主动注入能量
    const bumperChainHits = useRef(0)
    const bumperLastHitAt = useRef(-Infinity)

    useBeforePhysicsStep((world)=>{
        const rigidBody = body.current
        if (!rigidBody) return

        const v = rigidBody.linvel()
        velocity.current.set(v.x, v.y, v.z)
        // 供界面读取；界面不走 React 订阅，不会引起重渲染
        useGame.setState({ speed: velocity.current.length() })

        // 跳跃缓冲：空中按下的请求保留 140ms，落地后立即起跳；成功起跳后清除
        if (hasBufferedJump() && jump()) clearJump()

        // 所有线性冲量统一按「加速度 × 质量 × 物理步长」计算，与帧率无关
        const mass = rigidBody.mass()
        const dt = world.timestep

        // 输入层：手势非中性时覆盖键盘移动轴，否则回退键盘
        // 60fps 与 144fps 下每秒冲量一致
        const keys = getKeys()
        let moveX = controlState.moveX // 屏幕右为正
        let moveZ = controlState.moveZ // 前为正
        if (moveX === 0 && moveZ === 0) {
            if (keys.forward) moveZ += 1
            if (keys.backward) moveZ -= 1
            if (keys.rightward) moveX += 1
            if (keys.leftward) moveX -= 1
        }

        // 相机看向 +z：屏幕右 = 世界 -x
        const ax = -moveX
        const az = moveZ
        const torqueX = az * MOVE_TORQUE_PER_SECOND
        const torqueZ = -ax * MOVE_TORQUE_PER_SECOND

        if (ax !== 0 || az !== 0) {
            // 低速/贴住障碍时额外助推，避免静摩擦把小球锁死在障碍物前
            const boost = velocity.current.length() < 0.8 ? 1.8 : 1
            const scale = MOVE_ACCELERATION * mass * dt * boost
            rigidBody.applyImpulse({ x: ax * scale, y: 0, z: az * scale }, true)
        }
        if (torqueX !== 0 || torqueZ !== 0) {
            rigidBody.applyTorqueImpulse({ x: torqueX * dt, y: 0, z: torqueZ * dt }, true)
        }

        // 增益地块只在比赛进行中生效，避免菜单/结算阶段被推动
        const game = useGame.getState()
        if (game.phase !== 'playing') return

        // 「加速」道具：5 秒内持续向前推进（随基础移速同步下调）
        if (Date.now() < game.speedUntil) {
            rigidBody.applyImpulse({ x: 0, y: 0, z: 4.5 * mass * dt }, true)
        }

        const effects = sampleZones(rigidBody.translation())
        if (effects.length === 0) return

        for (const effect of effects) {
            const [eax, eay, eaz] = effect.acceleration
            const magnitude = Math.hypot(eax, eay, eaz)
            if (magnitude < 1e-6) continue

            // 沿力方向速度达到上限后不再施加，避免无限加速
            if (effect.maxSpeed !== undefined) {
                const along = (v.x * eax + v.y * eay + v.z * eaz) / magnitude
                if (along >= effect.maxSpeed) continue
            }

            const scale = mass * dt
            rigidBody.applyImpulse({ x: eax * scale, y: eay * scale, z: eaz * scale }, true)
        }
    })

    // 弹跳柱命中处理：被动弹性由 Rapier 提供，这里按入射速度追加主动弹开冲量
    const handleBumperImpact = (bumperBody: RapierRigidBody | null | undefined) => {
        const rigidBody = body.current
        if (!rigidBody || !bumperBody) return

        const ballPos = rigidBody.translation()
        const bumperPos = bumperBody.translation()
        const dx = ballPos.x - bumperPos.x
        const dz = ballPos.z - bumperPos.z
        const distanceSq = dx * dx + dz * dz
        if (distanceSq < 1e-8) return

        const invDistance = 1 / Math.sqrt(distanceSq)
        const nx = dx * invDistance
        const nz = dz * invDistance

        // 碰撞事件在物理解算之后派发，入射速度使用物理步开始前缓存的速度
        const incoming = Math.max(0, -(velocity.current.x * nx + velocity.current.z * nz))
        if (incoming < BUMPER_MIN_SPEED) return

        const now = performance.now()
        const lastHit = bumperCooldowns.current.get(bumperBody.handle) ?? -Infinity
        if (now - lastHit < BUMPER_COOLDOWN_MS) return
        bumperCooldowns.current.set(bumperBody.handle, now)

        // 连击保护：短时间内触发次数超过上限后只保留被动弹性
        if (now - bumperLastHitAt.current > BUMPER_CHAIN_WINDOW_MS) {
            bumperChainHits.current = 0
        }
        bumperLastHitAt.current = now
        bumperChainHits.current += 1
        if (bumperChainHits.current > BUMPER_MAX_CHAIN_HITS) return

        // 主动踢出方向：沿柱心指向球心，并轻微向 +z 出口引导，避免原路弹回锁死
        let dirX = nx
        let dirZ = nz
        if (dirZ < BUMPER_FORWARD_BIAS) dirZ = BUMPER_FORWARD_BIAS
        const dirLength = Math.hypot(dirX, dirZ)

        const kick = Math.min(BUMPER_MAX_KICK, incoming * BUMPER_KICK_FACTOR)
        const mass = rigidBody.mass()
        rigidBody.applyImpulse({
            x: (dirX / dirLength) * kick * mass,
            y: 0,
            z: (dirZ / dirLength) * kick * mass,
        }, true)

        // 限制连环碰撞时的水平速度，避免叠加过快导致穿模或失控
        const linvel = rigidBody.linvel()
        const horizontalSpeed = Math.hypot(linvel.x, linvel.z)
        if (horizontalSpeed > BUMPER_MAX_SPEED) {
            const speedScale = BUMPER_MAX_SPEED / horizontalSpeed
            rigidBody.setLinvel({
                x: linvel.x * speedScale,
                y: linvel.y,
                z: linvel.z * speedScale,
            }, true)
        }
    }

    // 地面、墙壁、障碍物都参与判定：速度达到门槛，且相对速度与表面法线夹角 > 170° 才触发裂缝演出和扣血
    const collisionEnter = ({ manifold, other }: CollisionEnterPayload)=>{
        const obstacleData = other.rigidBody?.userData as { kind?: string; obstacleType?: string } | undefined
        // 弹跳柱只负责弹开，不扣血，也不触发碎屏演出
        if (obstacleData?.obstacleType === 'bumper') {
            handleBumperImpact(other.rigidBody)
            return
        }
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

        // 通过速度和角度门槛后交给逻辑层统一处理：
        // 重击事件触发碎屏演出，障碍物碰撞额外附带一次扣血结算
        const isObstacle = obstacleData?.kind === 'obstacle'
        resolveImpact({
            kind: isObstacle ? 'obstacle' : _normal.y > 0.5 ? 'ground' : 'wall',
            damage: isObstacle ? { amount: DAMAGE_AMOUNT, cause: 'obstacle' } : undefined,
        })
    }

    const reset = ()=>{
        resetControl()
        lastJumpAt.current = 0
        bumperCooldowns.current.clear()
        bumperChainHits.current = 0
        bumperLastHitAt.current = -Infinity
        body.current?.setGravityScale(1, true)
        body.current?.setTranslation({x:0,y:0,z:0},true)
        body.current?.setLinvel({x:0,y:0,z:0},true)
        body.current?.setAngvel({x:0,y:0,z:0},true)
    }

    useEffect(()=>{
        const unsubscribeRestart = useGame.subscribe(
            (state)=>state.phase,
            (value)=>{
                if(value=='ready')
                    reset()
            }
        )

        // 在 ready 阶段点「重新开始」只换随机种子、phase 不变，因此同时监听种子变化
        const unsubscribeSeed = useGame.subscribe(
            (state)=>state.blocksSeed,
            ()=>reset()
        )

        const unsubscribeJump = subscribeKeys(
            (state)=>{//监听器
                return state.jump
            },
            (value)=>{//响应函数
                if(value)
                    requestJump()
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
            unsubscribeSeed()
            resetControl()
        }
    },[])

    useFrame((state,delta)=>{
        // 键盘冲量已移到 useBeforePhysicsStep，这里只保留相机与终点/掉落判定

        //相机控制
        if(!body.current) return //判空，如果不做后面所有相关值都要判空
        const bodyPosition = body.current.translation()
        const viewY = Math.max(bodyPosition.y, 0.3) // 掉坑后镜头停留在赛道高度，不跟着坠入深渊
        const cameraPosition = new THREE.Vector3(bodyPosition.x,viewY+0.65,bodyPosition.z-2.25)
        const cameraTarget = new THREE.Vector3(bodyPosition.x,viewY+0.25,bodyPosition.z)

        smoothedCameraPosition.lerp(cameraPosition, delta * 5)
        smoothedCameraTarget.lerp(cameraTarget, delta * 5)

        state.camera.position.copy(smoothedCameraPosition)
        state.camera.lookAt(smoothedCameraTarget)

        // 无敌护盾外观
        if (shieldRef.current) {
            shieldRef.current.visible = Date.now() < useGame.getState().invincibleUntil
            shieldRef.current.rotation.y += delta * 2
        }

        // 道具拾取：距离判定为主，Rapier 传感器事件为辅，避免偶发漏捡
        if (useGame.getState().phase === 'playing') {
            checkItemPickups(bodyPosition)
        }

        //终点检测
        if(bodyPosition.z > blocksCount*4+2) 
            end('finish')

        //掉入坑洞判定：球心低于赛道平面 0.9m 即血量归零、直接失败，并冻结下坠
        if(bodyPosition.y < -0.9) {
            body.current.setGravityScale(0, true)
            body.current.setLinvel({x:0,y:0,z:0}, true)
            body.current.setAngvel({x:0,y:0,z:0}, true)
            fallFail()
        }
    })

    return<>
        <RigidBody
            ref={body}
            colliders={false}
            ccd
            position={[0,1,0]}
            restitution={0.2}
            friction={0.35}
            angularDamping={0.6}
            linearDamping={0.62}
            onCollisionEnter={collisionEnter}
        >
            <BallCollider args={[0.3]} restitution={0.2} friction={0.35}></BallCollider>
            <Ball />
            {/* 无敌期间显示的金色护盾 */}
            <mesh ref={shieldRef} visible={false}>
                <sphereGeometry args={[0.46, 24, 16]} />
                <meshBasicMaterial color="#fbbf24" transparent opacity={0.28} wireframe />
            </mesh>
        </RigidBody>

        {/* 贴地发光贴片放在刚体外部，避免跟随球的 y 轴跳动 */}
        <BallGlow body={body} />
    </>
}