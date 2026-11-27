import * as THREE from "three"
import { useMemo, useRef } from "react"
import { useFrame } from "@react-three/fiber"
import { outerVertexShader, outerFragmentShader } from "../shaders/ballOuter"

export default function BallOuter(){
    const materialRef = useRef<THREE.ShaderMaterial>(null)
    const uniforms = useMemo(() => ({
        uColorA:    { value: new THREE.Color('#f4482a')},
        uColorC:    { value: new THREE.Color('#d9c147') },
        uGlassTint: { value: new THREE.Color('#f6ff7c') },
        uTime:      { value: 0 },
        uScale:     { value: 8 },
        uDensity:   { value: 1.6 },
    }), [])

    useFrame((state) => {
        if (materialRef.current)
            materialRef.current.uniforms.uTime.value = state.clock.elapsedTime
    })

    return (
        <mesh castShadow renderOrder={1}>
            <icosahedronGeometry args={[0.3,5]}></icosahedronGeometry>
            <shaderMaterial
                ref={materialRef}
                vertexShader={outerVertexShader}
                fragmentShader={outerFragmentShader}
                uniforms={uniforms}
                transparent={true}
                depthWrite={false}
            />
        </mesh>
    )
}
