import { voronoiChunk, remap } from "./procedural"

export const innerVertexShader = /* glsl */`
uniform float uTime;
uniform float uScale;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vPos;
varying vec2 vVor;
varying float vEdge1;
varying float vEdge2;

${voronoiChunk}
${remap}

void main() {
    //硬化熔岩突出
    vec3 p = position * uScale * 2.0;
    vec2 vor = voronoi(p);
    //edge1:板块内颜色渐变
    float edge1 = smoothstep(0.0, 0.6, vor.y - vor.x);
    edge1 = pow(edge1, 0.4);
    //edge2:板块界限遮罩
    float edge2 = smoothstep(0.0, 0.1, vor.y - vor.x);

    //变化的强度与速率（表面怎么变化）
    vec2 voronoiFac1 = voronoi(position * uScale + vec3(0.0, uTime * 0.2, 0.0));
    float transforFac = smoothstep(0.0, 1.0, voronoiFac1.y - voronoiFac1.x);
    //变化的判定（表面是否变化）
    vec2 voronoiFac2 = voronoi(position * uScale + vec3(uTime * 0.1, 0.0, 0.0));
    float transforJug = smoothstep(0.0, 1.0, voronoiFac2.y - voronoiFac2.x);


    vec3 finalPos = position - (1.0 - edge2) * normal * 0.01;
    finalPos = finalPos - mix(transforFac , transforJug, 0.5) * normal * 0.08;



    vec4 worldPos = modelMatrix * vec4(finalPos, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normalize(finalPos));
    vPos = position;
    vVor = vor;
    vEdge1 = edge1;
    vEdge2 = edge2;
    
    gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`

export const innerFragmentShader = /* glsl */`
uniform vec3  uColorA;      // 细胞内部
uniform vec3  uColorC;      // 细胞边界线
uniform vec3  uGlassTint;   // 玻璃吸收色调
uniform float uTime;
uniform float uScale;
uniform float uDensity;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vPos;
varying vec2 vVor;
varying float vEdge1;
varying float vEdge2;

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
    vec3 V = normalize(cameraPosition - vWorldPos);

    // ---- 屏幕空间导数求位移后的真实面法线 ----
    vec3 N = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
    if (dot(N, V) < 0.0) N = -N;

    vec3 R = reflect(-V, N);

    // ---- Voronoi 细胞（保留原有图案）----

    float edge = mix(0.0, vEdge1, vEdge2);
    vec3 cell = mix(uColorC, uColorA, edge);//uColorA是红，uColorC是黄
    // vec3 cell = mix(vec3(1.0), vec3(0.0), edge1);
    cell *= 0.9 + 0.1 * sin(uTime * 1.0);

    vec3 color = cell;

    vec3 lightDir = normalize(vec3(0.5, 0.85, -0.3));
    float diff = max(dot(N, lightDir), 0.0);
    color *= 0.45 + 0.55 * diff;     

    // ---- 厚度吸收：边缘更浓（用球面法线，避免面片感）----
    float thickness = 1.0 - max(dot(normalize(vWorldNormal), V), 0.0);
    // color *= exp(-thickness * uDensity * (vec3(1.0) - uGlassTint));

    // ---- 透明度：正面通透，边缘接近实体 ----
    float alpha = mix(0.0, 1.0, 1.0);

    gl_FragColor = vec4(color, alpha);
}
`
