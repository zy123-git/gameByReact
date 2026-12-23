export const voronoiChunk = /* glsl */`
// 无 sin 哈希：对整数格坐标稳定，不受坐标绝对值影响
vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
}

// 格子索引的循环周期，保证哈希输入永远有界
const float CELL_PERIOD = 256.0;

vec2 voronoi(vec3 p) {
    vec3 ip = floor(p);
    vec3 fp = fract(p);
    float f1 = 8.0;
    float f2 = 8.0;

    for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
    for (int z = -1; z <= 1; z++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 o = hash33(mod(ip + g, CELL_PERIOD));
        vec3 r = g + o - fp;
        float d = dot(r, r);

        if (d < f1)      { f2 = f1; f1 = d; }
        else if (d < f2) { f2 = d; }
    }
    return sqrt(vec2(f1, f2));
}
`

export const fbmChunk = /* glsl */`
float hash13(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
}

float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash13(i + vec3(0,0,0)), hash13(i + vec3(1,0,0)), f.x),
            mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x),
            mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}

float fbm(vec3 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise3(p); p *= 2.0; a *= 0.5; }
    return v;
}
`

export const remap = /* glsl */`
float remap(float x, float a, float b, float c, float d) {
    // 先把输入夹到 [a, b]（支持 a > b 的反向区间），超出部分按下限/上限处理
    float xc = clamp(x, min(a, b), max(a, b));
    return c + (xc - a) / (b - a) * (d - c);
}
`