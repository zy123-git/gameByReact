import * as THREE from "three/webgpu"
import {
    attribute, clamp, float, floor, fwidth, length, max, min, mix, mod, oneMinus,
    positionGeometry, pow, select, smoothstep, texture, textureSize, vec2, vec3, vec4,
} from "three/tsl"

// troika 默认的派生材质靠 onBeforeCompile 往 GLSL 里注入 SDF 采样逻辑，
// 而 WebGPU 的 NodeMaterial 管线不会调用 onBeforeCompile，字形就退化成实心白块。
// 这里用 TSL 重写同一套逻辑：顶点按 aTroikaGlyphBounds 展开 quad，片段从 atlas 采样 SDF 还原距离。

// 文字独占一个渲染层，主场景 pass 不画它，避免被景深糊掉（postprocessing/text/textOverlay.ts 会单独渲染这一层）
export const TEXT_LAYER = 1

// 文字最终要经过管线末端的 ACES tone mapping，纯白 1.0 会被压到约 0.78（偏灰）；
// 输出 3.0 的 HDR 白，ACES 后约 0.93，sRGB 编码后接近纯白
const HDR_WHITE = 3.0

type TroikaTextRenderInfo = {
    sdfTexture: THREE.Texture
    sdfGlyphSize: number
    sdfExponent: number
}

function createSdfMaterial(info: TroikaTextRenderInfo, baseMaterial: THREE.Material) {
    const { sdfTexture, sdfGlyphSize, sdfExponent } = info
    const glyphSize = float(sdfGlyphSize)

    // atlas 在字形增多时会整体加高，用 textureSize 取实时尺寸，UV 才和布局保持一致
    const atlasSize: any = (textureSize(texture(sdfTexture)) as any).toVec2()

    const glyphBounds: any = attribute('aTroikaGlyphBounds', 'vec4')
    const glyphIndex: any = attribute('aTroikaGlyphIndex', 'float')
    const quadUV: any = positionGeometry.xy

    const boundsMin: any = glyphBounds.xy
    const boundsMax: any = glyphBounds.zw
    const dimensions: any = boundsMax.sub(boundsMin)

    // 每个 atlas 方格是 sdfGlyphSize，4 个通道各存一个字形
    const txCols = atlasSize.x.div(glyphSize)
    const uvPerSquare = vec2(glyphSize.div(atlasSize.x), glyphSize.div(atlasSize.y))
    const cell = floor(glyphIndex.div(4.0))
    const startUV = uvPerSquare.mul(vec2(mod(cell, txCols), floor(cell.div(txCols))))
    const texUVBounds = vec4(startUV, startUV.add(uvPerSquare))

    const vGlyphUV: any = quadUV.toVarying('vTroikaSdfGlyphUV')
    const vGlyphDims: any = dimensions.toVarying('vTroikaSdfGlyphDims')
    const vTexUVBounds: any = texUVBounds.toVarying('vTroikaSdfTexUVBounds')
    const vChannel: any = mod(glyphIndex, 4.0).toVarying('vTroikaSdfChannel')

    const halfTexel = float(0.5).div(glyphSize)
    const clampedUV: any = clamp(vGlyphUV, halfTexel, oneMinus(halfTexel))
    const rgba: any = texture(sdfTexture, mix(vTexUVBounds.xy, vTexUVBounds.zw, clampedUV))

    const channel: any = floor(vChannel.add(0.5))
    const sdfValue: any = select(
        channel.lessThan(0.5), rgba.r,
        select(channel.lessThan(1.5), rgba.g, select(channel.lessThan(2.5), rgba.b, rgba.a)),
    )

    // 与 webgl-sdf-generator 的指数编码互逆，还原有符号距离
    const maxDim: any = max(vGlyphDims.x, vGlyphDims.y)
    const absDist: any = oneMinus(pow(min(sdfValue, oneMinus(sdfValue)).mul(2.0), float(1 / sdfExponent))).mul(maxDim)
    const signedDist: any = select(sdfValue.greaterThan(0.5), absDist.negate(), absDist)
    // 出界部分按到边界的距离线性外推
    const distance: any = signedDist.add(length(vGlyphUV.sub(clampedUV).mul(vGlyphDims)))

    const aaDist: any = length(fwidth(vGlyphUV.mul(vGlyphDims))).mul(0.5)
    // 等价于 troika 的 smoothstep(aa, -aa, d)，WGSL 要求 edge0 < edge1 所以反过来写
    const edgeAlpha: any = oneMinus(smoothstep(aaDist.negate(), aaDist, distance))

    const baseColor = (baseMaterial as THREE.MeshBasicMaterial).color ?? new THREE.Color(1, 1, 1)

    const material = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        side: baseMaterial.side,
        depthWrite: baseMaterial.depthWrite,
        toneMapped: baseMaterial.toneMapped,
    })
    material.positionNode = vec3(mix(boundsMin, boundsMax, quadUV) as any, 0.0) as any
    // 输出预乘 alpha：文字画到透明 RT 后按 over 运算合成，alpha 不会被二次相乘
    material.colorNode = vec4(
        vec3(baseColor.r, baseColor.g, baseColor.b).mul(edgeAlpha).mul(HDR_WHITE),
        edgeAlpha,
    ) as any
    // 预乘 alpha 对应的混合因子（One, OneMinusSrcAlpha），颜色和 alpha 通道都要设置
    material.blending = THREE.CustomBlending
    material.blendEquation = THREE.AddEquation
    material.blendSrc = THREE.OneFactor
    material.blendDst = THREE.OneMinusSrcAlphaFactor
    material.blendSrcAlpha = THREE.OneFactor
    material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor
    // TSL 没有 discard，troika 的 `if (edgeAlpha == 0) discard` 用 alphaTest 等价实现
    material.alphaTest = 0.001
    // 与 troika 一致：双面只画一遍
    material.forceSinglePass = true
    ;(material as any).isDerivedFrom = (base: THREE.Material) => base === baseMaterial

    return material
}

/**
 * 让一个 troika Text 实例在 WebGPU 下正确渲染 SDF 字形：
 * - 修正首帧前为 Infinity 的 instanceCount
 * - 把字形索引属性转成 Float32Array（WebGPU 顶点格式需与着色器的 float 声明一致）
 * - 覆写 createDerivedMaterial，注入 TSL 版 SDF 材质
 */
export function attachTroikaSdfText(text: any) {
    if (!text || text.__troikaSdfAttached) return
    text.__troikaSdfAttached = true

    // 只放进文字图层，由 effects 的文字 pass 单独绘制
    if (text.layers) text.layers.set(TEXT_LAYER)

    const geometry: any = text.geometry

    // GlyphsGeometry 在首次排版完成前 instanceCount 是 Infinity，WebGPU 的 drawIndexed 不接受
    if (geometry.instanceCount === Infinity) geometry.instanceCount = 0

    // troika 的字形索引是 Uint16Array，WebGPU 下会按 uint32 顶点格式上传，和着色器的 float 不匹配
    if (typeof geometry.updateAttributeData === 'function') {
        const update = geometry.updateAttributeData.bind(geometry)
        geometry.updateAttributeData = (name: string, array: any, itemSize: number) => {
            if (name === 'aTroikaGlyphIndex' && array && !(array instanceof Float32Array))
                array = new Float32Array(array)
            update(name, array, itemSize)
        }
    }

    text.createDerivedMaterial = function (baseMaterial: THREE.Material) {
        const info = this.textRenderInfo
        if (info && info.sdfTexture) return createSdfMaterial(info, baseMaterial)

        // 排版结果就绪前先返回不可见占位材质，避免用空 atlas 出图
        let placeholder = this._sdfPlaceholder
        if (!placeholder) {
            placeholder = this._sdfPlaceholder = new THREE.MeshBasicNodeMaterial()
            placeholder.visible = false
            ;(placeholder as any).isDerivedFrom = () => false
        }
        return placeholder
    }
}
