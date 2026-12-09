import { useEffect } from "react"
import { useThree } from "@react-three/fiber"
import * as THREE from "three"

// 环境渐变的上下颜色：天空沿用页面背景色，地面用紫调
const SKY_COLOR = "#f5f3de"
const GROUND_COLOR = "#7b5aa6"
const ENVIRONMENT_INTENSITY = 0.55

function hexToRgb(hex: string) {
    const value = parseInt(hex.slice(1), 16)
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

// 生成 equirect 渐变贴图：从顶部天空色过渡到地面色。
// 用 t² 做缓动，让大部分区域停留在天空色，靠近地面时才加速变化
function createGradientTexture() {
    const height = 256
    const canvas = document.createElement("canvas")
    canvas.width = 2
    canvas.height = height

    const context = canvas.getContext("2d")!
    const sky = hexToRgb(SKY_COLOR)
    const ground = hexToRgb(GROUND_COLOR)

    for (let y = 0; y < height; y++) {
        const t = y / (height - 1)
        const eased = t * t
        const r = Math.round(sky[0] + (ground[0] - sky[0]) * eased)
        const g = Math.round(sky[1] + (ground[1] - sky[1]) * eased)
        const b = Math.round(sky[2] + (ground[2] - sky[2]) * eased)

        context.fillStyle = `rgb(${r}, ${g}, ${b})`
        context.fillRect(0, y, canvas.width, 1)
    }

    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.mapping = THREE.EquirectangularReflectionMapping

    return texture
}

// 给场景提供渐变环境反射；背景色仍由 <color attach="background"> 控制
export default function GradientEnvironment() {
    const scene = useThree((state) => state.scene)

    useEffect(() => {
        const texture = createGradientTexture()
        const previousEnvironment = scene.environment
        const previousIntensity = scene.environmentIntensity

        scene.environment = texture
        scene.environmentIntensity = ENVIRONMENT_INTENSITY

        return () => {
            scene.environment = previousEnvironment
            scene.environmentIntensity = previousIntensity
            texture.dispose()
        }
    }, [scene])

    return null
}
