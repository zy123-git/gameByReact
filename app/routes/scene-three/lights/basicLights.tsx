import { useRef } from "react"
import { useFrame } from "@react-three/fiber"
import * as THREE from "three"
import { LIGHTING } from "../config/rendering"

export default function BasicLights() {
    const light = useRef<THREE.DirectionalLight>(null)

    useFrame((state)=>{
        if(!light.current) return
        light.current.position.z = state.camera.position.z + 1 -4
        light.current.target.position.z = state.camera.position.z - 4
        light.current.target.updateMatrixWorld()

    })
    return <>
        <ambientLight intensity={LIGHTING.ambient} />
        <hemisphereLight args={['skyblue', 'gray', LIGHTING.hemisphere]} />
        <directionalLight
            ref={light}
            position={[5, 10, 5]}
            intensity={LIGHTING.directional}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-left={-20}
            shadow-camera-right={20}
            shadow-camera-top={20}
            shadow-camera-bottom={-20}
            shadow-camera-near={0.5}
            shadow-camera-far={60}
        />
    </>
}
