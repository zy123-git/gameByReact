import * as THREE from "three"
import { useRef, useState } from "react"
import { useFrame } from "@react-three/fiber"
import { RigidBody } from "@react-three/rapier"
import type { RapierRigidBody } from "@react-three/rapier"
import { boxGeometry, floorMaterial2, obstacleMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 左右摆动的斧头
export default function BlockAxe({ position = [0, 0, 0] }: ObstacleProps) {
    const obstacle = useRef<RapierRigidBody>(null)
    const [speed] = useState(() => (Math.random() + 0.2) * (Math.random() > 0.5 ? 1 : -1))
    const [timeOffset] = useState(() => Math.random() * Math.PI * 2)

    useFrame((state) => {
        const rigidBody = obstacle.current
        if (!rigidBody) return

        const time = state.clock.elapsedTime * speed
        const x = Math.sin(time + timeOffset) * 1.15
        rigidBody.setNextKinematicTranslation({ x: position[0] + x, y: position[1] + 0.75, z: position[2] })
    })

    return <group position={position}>
        <mesh
            geometry={boxGeometry}
            scale={[4, 0.2, 4]}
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
                scale={[1.5, 1.5, 0.3]}
                material={obstacleMaterial}
                position={[0, 0, 0]}
                castShadow={true}
            >
            </mesh>
        </RigidBody>
    </group>
}
