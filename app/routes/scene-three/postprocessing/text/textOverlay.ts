import * as THREE from "three/webgpu"
import { float, oneMinus, perspectiveDepthToViewZ, select, texture, vec4 } from "three/tsl"
import { TEXT_LAYER } from "../../shaders/textSdf"

interface TextOverlayContext {
    gl: any
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    color: any
    viewZ: any
}

// 文字单独渲染、不参与景深；用文字深度和场景 viewZ 比较实现遮挡
export function createTextOverlay({ gl, scene, camera, color, viewZ }: TextOverlayContext) {

    const textRT = new THREE.RenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        depthBuffer: true,
        stencilBuffer: false,
    })
    textRT.depthTexture = new THREE.DepthTexture(1, 1)
    textRT.depthTexture.isRenderTargetTexture = true

    const textNode: any = texture(textRT.texture)
    const textViewZ: any = perspectiveDepthToViewZ(texture(textRT.depthTexture), float(camera.near), float(camera.far))

    // viewZ 是负值，越靠近相机越大；场景比文字更近时判定为遮挡，0.02 是深度余量
    const occluded: any = viewZ.greaterThan(textViewZ.add(0.02))
    const visible: any = select(occluded, float(0.0), float(1.0))
    const textAlpha: any = textNode.a.mul(visible)

    // 按 over 运算把文字叠回场景色，管线末端统一做 tone mapping / 色彩空间转换
    const colorNode: any = vec4(
        color.mul(oneMinus(textAlpha)).add(textNode.rgb.mul(visible)),
        1.0,
    )

    // 文字 pass 用独立相机：共用相机会让主 pass 跳过阴影刷新
    const textCamera = camera.clone()
    textCamera.layers.set(TEXT_LAYER)

    const size = new THREE.Vector2()
    const clearColor = new THREE.Color()

    function render() {

        gl.getDrawingBufferSize(size)
        if (textRT.width !== size.x || textRT.height !== size.y) {
            textRT.setSize(size.x, size.y)
        }

        // 每帧同步主相机的变换与投影
        const src = camera
        textCamera.position.copy(src.position)
        textCamera.quaternion.copy(src.quaternion)
        textCamera.up.copy(src.up)
        textCamera.fov = src.fov
        textCamera.aspect = src.aspect
        textCamera.near = src.near
        textCamera.far = src.far
        textCamera.zoom = src.zoom
        textCamera.updateProjectionMatrix()

        const background = scene.background
        const clearAlpha = gl.getClearAlpha()
        gl.getClearColor(clearColor)

        scene.background = null
        gl.setClearColor(0x000000, 0)
        gl.setRenderTarget(textRT as any)
        gl.render(scene, textCamera)
        gl.setRenderTarget(null)
        gl.setClearColor(clearColor, clearAlpha)
        scene.background = background

    }

    function dispose() {

        textRT.dispose()

    }

    return { color: colorNode, render, dispose }

}
