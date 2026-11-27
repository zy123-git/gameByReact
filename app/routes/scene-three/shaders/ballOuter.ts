import { voronoiChunk, remap } from "./procedural"

export const outerVertexShader = /* glsl */`

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vPos;

${voronoiChunk}

void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos   = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vPos        = position;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`

export const outerFragmentShader = /* glsl */`
uniform vec3  uColorA;      // 细胞内部
uniform vec3  uColorC;      // 细胞边界线
uniform vec3  uGlassTint;   // 玻璃吸收色调
uniform float uTime;
uniform float uScale;
uniform float uDensity;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vPos;

${voronoiChunk}
${remap}

// 程序化环境：米色天光 + 暗地面 + 一个太阳亮点
vec3 fakeEnv(vec3 dir) {
    vec3 skyTop  = vec3(0.96, 0.94, 0.86);
    vec3 horizon = vec3(0.70, 0.66, 0.60);
    vec3 ground  = vec3(0.14, 0.13, 0.12);

    vec3 col = mix(horizon, skyTop, smoothstep(0.0, 0.7, dir.y));
    col = mix(ground, col, smoothstep(-0.35, 0.05, dir.y));

    vec3 sunDir = normalize(vec3(0.5, 0.85, -0.3));
    vec3 sunCol = vec3(1.0, 0.96, 0.88);

    float d = max(dot(dir, sunDir), 0.0);
    float sunCore = pow(d, 80.0);   // 亮核：控制集中度
    float sunGlow = pow(d, 8.0);    // 大范围柔光

    return col + sunCol * (sunCore * 1.2 + sunGlow * 0.2);
}

void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 R = reflect(-V, N);

    // ---- Voronoi 细胞（保留原有图案）----
    vec3 cell = vec3(1.0);

    // ---- 玻璃：菲涅尔 + 环境反射 ----
    float distanceFac0 = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    float distanceFac1 = remap(distanceFac0, 0.0, 0.86, 0.05, 1.0);
    float distanceFac2 = remap(distanceFac0, 0.92, 1.0, 1.0, 0.0);
    float distanceFac = min(distanceFac1,distanceFac2);

    float fresnel = pow( distanceFac, 2.0);
    vec3 env = fakeEnv(R);
    vec3 color = mix(cell, env, fresnel * 0.85);

    // ---- 镜面高光 ----
    vec3 lightDir = normalize(vec3(0.5, 0.85, -0.3));
    vec3 H = normalize(lightDir + V);
    color += pow(max(dot(N, H), 0.0), 60.0) * 0.6;

    // ---- 厚度吸收：边缘更浓 ----
    float thickness = 1.0 - max(dot(N, V), 0.0);
    color *= exp(-thickness * uDensity * (vec3(1.0) - uGlassTint));
    color = vec3(1.0,1.0,1.0);

    // ---- 透明度：正面通透，边缘接近实体 ----
    float alpha = mix(0.0, 1.0, fresnel);

    gl_FragColor = vec4(color, alpha);
}
`
