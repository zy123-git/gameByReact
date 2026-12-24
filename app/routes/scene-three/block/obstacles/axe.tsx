import * as THREE from "three"
import { useEffect, useRef, useState } from "react"
import { useFrame } from "@react-three/fiber"
import { CuboidCollider, RigidBody } from "@react-three/rapier"
import type { RapierRigidBody } from "@react-three/rapier"
import { floorGeometry, floorMaterial2, obstacleAxeGeometry, obstacleMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 左右摆动的斧头
export default function BlockAxe({ position = [0, 0, 0], cleared = false }: ObstacleProps) {
    const obstacle = useRef<RapierRigidBody>(null)
    const [speed] = useState(() => (Math.random() + 0.2) * (Math.random() > 0.5 ? 1 : -1))
    const [timeOffset] = useState(() => Math.random() * Math.PI * 2)

    // 刚体被「清除障碍」卸载后，Rapier 不会自动清空 forwardedRef；
    // 这里主动置空，避免 useFrame 继续向已删除的刚体写 kinematic 位姿导致崩溃
    useEffect(() => () => { obstacle.current = null }, [])

    useFrame((state) => {
        if (cleared) return
        const rigidBody = obstacle.current
        if (!rigidBody) return

        const time = state.clock.elapsedTime * speed
        const x = Math.sin(time + timeOffset) * 1.15
        rigidBody.setNextKinematicTranslation({ x: position[0] + x, y: position[1] + 0.75, z: position[2] })
    })

    return <group position={position}>
        <mesh
            geometry={floorGeometry}
            material={floorMaterial2}
            position={[0, -0.1, 0]}
            receiveShadow={true}
        >
        </mesh>
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />
        {!cleared && <RigidBody
            ref={obstacle}
            type="kinematicPosition"
            userData={{ kind: 'obstacle' }}
            position={[0, 0.3, 0]}
            restitution={0.2}
            friction={0}
        >
            <mesh
                geometry={obstacleAxeGeometry}
                material={obstacleMaterial}
                position={[0, 0, 0]}
                castShadow={true}
            >
            </mesh>
        </RigidBody>}
    </group>
}
