import * as THREE from "three"
import { useEffect, useRef, useState } from "react"
import { useFrame } from "@react-three/fiber"
import { CuboidCollider, RigidBody } from "@react-three/rapier"
import type { RapierRigidBody } from "@react-three/rapier"
import { floorGeometry, floorMaterial2, obstacleBarGeometry, obstacleMaterial } from "../assets"
import type { ObstacleProps } from "./types"

// 绕 y 轴旋转的横杆
export default function BlockSpinner({ position = [0, 0, 0], cleared = false }: ObstacleProps) {
    const obstacle = useRef<RapierRigidBody>(null)
    const [speed] = useState(() => (Math.random() + 0.2) * (Math.random() > 0.5 ? 1 : -1))

    useEffect(() => () => { obstacle.current = null }, [])

    useFrame((state) => {
        if (cleared) return
        const rigidBody = obstacle.current
        if (!rigidBody) return

        const angle = state.clock.elapsedTime * speed
        rigidBody.setNextKinematicRotation(
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle),
        )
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
                geometry={obstacleBarGeometry}
                material={obstacleMaterial}
                position={[0, 0, 0]}
                castShadow={true}
            >
            </mesh>
        </RigidBody>}
    </group>
}
