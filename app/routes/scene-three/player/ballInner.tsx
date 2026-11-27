import * as THREE from "three"
import { useMemo, useRef } from "react"
import { useFrame } from "@react-three/fiber"
import { innerVertexShader, innerFragmentShader } from "../shaders/ballInner"

export default function BallInner(){
    const materialRef = useRef<THREE.ShaderMaterial>(null)
    const uniforms = useMemo(() => ({
        uColorA:    { value: new THREE.Color('#ac2007')},
        uColorC:    { value: new THREE.Color('#ffc145') },
        uGlassTint: { value: new THREE.Color('#f6ff7c') },
        uTime:      { value: 0 },
        uScale:     { value: 3 },
        uDensity:   { value: 1.6 },
    }), [])

    useFrame((state) => {
        if (materialRef.current)
            materialRef.current.uniforms.uTime.value = state.clock.elapsedTime
    })

    return (
        <mesh castShadow renderOrder={0}>
            <icosahedronGeometry args={[0.28,40]}></icosahedronGeometry>
            <shaderMaterial
                ref={materialRef}
                vertexShader={innerVertexShader}
                fragmentShader={innerFragmentShader}
                uniforms={uniforms}
                transparent={true}
            />
        </mesh>
    )
}
