import { CuboidCollider } from "@react-three/rapier"
import { useEffect, useId } from "react"
import { boxGeometry, boostMaterial } from "../assets"
import type { ObstacleProps } from "../obstacles/types"
import { registerZone } from "./runtime"
import type { BuffEffect } from "./types"

// 加速地块：恒定 +z 方向加速度，持续踩在区域内即可获得推力
const BOOST_EFFECT: BuffEffect = {
    id: "boost",
    acceleration: [0, 0, 6],
    // 沿 +z 的速度上限，防止长距离连续加速失控
    maxSpeed: 11,
}

export default function BoostTile({ position = [0, 0, 0] }: ObstacleProps) {
    const id = useId()
    const [x, y, z] = position

    // 地块只登记力场区；施力逻辑统一在玩家侧按物理步执行
    useEffect(() => {
        return registerZone({
            id,
            // 地板顶面在 y=0，球心站立时约在 y=0.3，取中心 0.4、半高 0.4 覆盖站立与轻微弹跳
            center: [x, y + 0.4, z],
            halfSize: [2, 0.4, 2],
            effect: BOOST_EFFECT,
        })
    }, [id, x, y, z])

    return <group position={position}>
        <mesh
            geometry={boxGeometry}
            scale={[4, 0.2, 4]}
            material={boostMaterial}
            position={[0, -0.1, 0]}
            receiveShadow={true}
        >
        </mesh>
        <CuboidCollider args={[2, 0.1, 2]} position={[0, -0.1, 0]} friction={1} restitution={0.2} />
    </group>
}
