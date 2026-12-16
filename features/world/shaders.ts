// GLSL for the world around the tree. Rules learnt the hard way (see docs/decisions):
// never sqrt/pow a value that can dip below 0 (NaN on D3D → Bloom flashes the whole frame),
// and never let a point sprite drop below ~2px (sub-pixel sprites pop in and out = flicker).

import { GIFT_FALL } from "@/stores/sky";

const finish = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

const noise = /* glsl */ `
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.03 + 11.0) * 0.3 + vnoise(p * 4.1 - 7.0) * 0.15; }
`;

/** Snow ground: injected into MeshStandardMaterial so it keeps real lighting + moon shadows. */
export const groundPatch = {
  vertexHead: /* glsl */ `varying vec3 vW;`,
  vertexBody: /* glsl */ `vW = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
  fragmentHead: /* glsl */ `
    varying vec3 vW;
    uniform vec3 uMoon, uPool;
    uniform float uLit;
    ${noise}
  `,
  // glitter: each 2.5cm cell may hold one ice facet with a random tilt; it flashes only when the
  // camera/moon geometry lines up, so it sparkles as you orbit and stays still when you don't.
  fragmentBody: /* glsl */ `
    {
      vec2 cell = floor(vW.xz * 40.0);
      float h = h21(cell);
      vec2 f = fract(vW.xz * 40.0) - 0.5;
      float dotMask = smoothstep(0.32, 0.08, length(f));
      vec3 facet = normalize(vec3(h21(cell + 3.1) - 0.5, 0.9, h21(cell + 7.7) - 0.5));
      vec3 V = normalize(cameraPosition - vW);
      vec3 H = normalize(V + uMoon);
      float spec = max(dot(facet, H), 0.0);
      spec = spec * spec; spec = spec * spec; spec = spec * spec; spec = spec * spec; // ^16
      float dist = length(cameraPosition - vW);
      float fade = (1.0 - smoothstep(5.0, 13.0, dist)) * (1.0 - smoothstep(0.01, 0.03, fwidth(vW.x)));
      float glint = step(0.985, h) * dotMask * spec * fade;
      totalEmissiveRadiance += vec3(1.0, 0.97, 0.92) * glint * 2.4;
      // the tree's light pooling on the snow
      float r = length(vW.xz);
      totalEmissiveRadiance += uPool * exp(-r * r * 0.35) * 0.22 * uLit;
    }
  `,
};

/** Footprint decal: boot-shaped soft dent — shadowed bowl with a lit far rim. */
export const footprint = {
  vertex: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragment: /* glsl */ `
    uniform float uLight;
    varying vec2 vUv;
    void main() {
      vec2 p = (vUv - 0.5) * vec2(2.0, 2.0);
      float sole = length((p - vec2(0.0, 0.28)) * vec2(1.0, 1.45));
      float heel = length((p - vec2(0.0, -0.5)) * vec2(1.15, 2.0));
      float d = min(sole, heel);
      float m = smoothstep(0.78, 0.55, d);
      float rim = smoothstep(0.9, 0.7, d) - m;
      vec3 col = mix(vec3(0.38, 0.5, 0.72), vec3(0.62, 0.72, 0.9), p.y * 0.3 + 0.5) * uLight;
      float a = m * 0.42 + rim * 0.12;
      gl_FragColor = vec4(col + vec3(0.25) * rim * uLight, a);
      ${finish}
    }`,
};

/** Light show while the flying Santa's present falls: rings of light run out from the tree through every window
 *  and lamp. uWave = seconds since it began (0 = off); fades out as the present lands. */
const wave = /* glsl */ `
  uniform float uWave;
  float lightWave(vec3 world) {
    if (uWave <= 0.0) return 0.0;
    float front = mod(uWave, 2.2) * 16.0;
    float x = (length(world.xz) - front) / 3.0;
    return exp(-x * x) * smoothstep(${GIFT_FALL.toFixed(1)}, ${(GIFT_FALL - 1).toFixed(1)}, uWave);
  }`;

/** Hut windows, stall lanterns: warm glass with muntins; lit when its threshold is under uLit. */
export const windows = {
  vertex: /* glsl */ `
    attribute float aThresh;
    varying vec2 vUv;
    varying float vOn, vVar, vWave;
    uniform float uLit;
    ${wave}
    void main() {
      vUv = uv;
      vWave = lightWave((modelMatrix * vec4(position, 1.0)).xyz);
      vOn = max(step(aThresh, uLit), vWave);
      vVar = fract(aThresh * 91.7);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragment: /* glsl */ `
    varying vec2 vUv;
    varying float vOn, vVar, vWave;
    void main() {
      vec2 g = abs(vUv - 0.5);
      float bar = 1.0 - smoothstep(0.03, 0.05, min(g.x, g.y));
      vec3 warm = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.8, 0.5), vVar) * (1.25 - vUv.y * 0.35);
      vec3 off = vec3(0.07, 0.09, 0.14) + vec3(0.12, 0.16, 0.24) * vUv.y; // dark glass catching moonlight
      vec3 col = mix(off, warm * 1.35, vOn) * (1.0 - bar * 0.85) * (1.0 + vWave * 1.4);
      gl_FragColor = vec4(col, 1.0);
      ${finish}
    }`,
};

/** Soft round lights: window halos, eave bulbs, lamp glows, distant cabins. Size in meters. */
export const glows = {
  vertex: /* glsl */ `
    attribute float aSize, aThresh;
    uniform float uScale, uLit;
    varying vec3 vColor;
    varying float vA;
    ${wave}
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float w = lightWave((modelMatrix * vec4(position, 1.0)).xyz);
      float px = aSize * (1.0 + w * 0.6) * uScale / -mv.z;
      gl_PointSize = max(px, 3.0);
      vA = max(step(aThresh, uLit), w) * clamp(px / 3.0, 0.0, 1.0);
      vColor = color * (1.0 + w * 1.5);
    }`,
  fragment: /* glsl */ `
    varying vec3 vColor;
    varying float vA;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float g = exp(-d * d * 22.0) * 0.55 + smoothstep(0.16, 0.0, d) * 0.9;
      gl_FragColor = vec4(vColor, g * vA); // additive: rgb * a
    }`,
};

/** Low ground fog: slow drifting fbm sheets, kept off the tree's base and faded far out. */
export const fog = {
  vertex: /* glsl */ `
    varying vec3 vW;
    void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragment: /* glsl */ `
    uniform float uTime, uDensity, uSeed;
    uniform vec3 uColor;
    varying vec3 vW;
    ${noise}
    void main() {
      float r = length(vW.xz);
      vec2 p = vW.xz * 0.11 + vec2(uTime * 0.012, uTime * 0.007) + uSeed;
      float n = fbm(p + fbm(p * 0.7 - uTime * 0.01));
      float a = smoothstep(0.35, 0.85, n) * uDensity * smoothstep(1.5, 5.0, r) * (1.0 - smoothstep(30.0, 52.0, r));
      gl_FragColor = vec4(uColor, a);
      ${finish}
    }`,
};

/** Out-of-focus flakes drifting right in front of the lens (camera-space, additive). */
export const bokeh = {
  vertex: /* glsl */ `
    attribute float aRand;
    uniform float uTime, uScale;
    varying float vA;
    void main() {
      vec3 p = position;
      p.y = mod(p.y - uTime * (0.03 + aRand * 0.04) + 1.2, 2.4) - 1.2;
      p.x += sin(uTime * 0.2 + aRand * 20.0) * 0.08;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = max((0.025 + aRand * 0.04) * uScale / -mv.z, 3.0);
      vA = (0.025 + 0.035 * aRand) * smoothstep(1.2, 0.6, abs(p.y));
    }`,
  fragment: /* glsl */ `
    varying float vA;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float disc = smoothstep(0.5, 0.44, d);
      float a = disc * (0.55 + 0.45 * smoothstep(0.3, 0.47, d)) * vA;
      gl_FragColor = vec4(vec3(0.85, 0.92, 1.0), a);
    }`,
};

/** Santa's sparkle trail: gold dust fading behind the sleigh (a rainbow for a moment after you catch him). */
export const trail = {
  vertex: /* glsl */ `
    attribute float aAge;
    uniform float uScale, uRainbow;
    varying float vA, vAge;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = max((0.35 * (1.0 - aAge) + 0.1) * (1.0 + uRainbow * 0.5) * uScale / -mv.z, 2.5);
      vA = (1.0 - aAge) * (1.0 - aAge);
      vAge = aAge;
    }`,
  fragment: /* glsl */ `
    uniform float uOn, uRainbow;
    varying float vA, vAge;
    vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float g = exp(-d * d * 18.0) * vA * uOn;
      // caught: the gold dust turns into a rainbow for a few seconds
      vec3 col = mix(vec3(1.0, 0.8, 0.45), hue(vAge * 2.5) * 1.1 + 0.15, uRainbow);
      gl_FragColor = vec4(col * 1.4, g);
    }`,
};

/** Chimney smoke: puffs rise, swell, lean with the wind and thin out; only from lit (occupied) houses. */
export const smoke = {
  vertex: /* glsl */ `
    attribute float aRand, aThresh;
    uniform float uTime, uScale, uLit;
    varying float vA, vR;
    void main() {
      float age = fract(uTime * 0.085 + aRand);
      vec3 p = position;
      p.y += age * 2.8;
      p.x += age * age * 1.7 + sin(uTime * 0.5 + aRand * 20.0) * 0.18 * age;
      p.z += age * age * 0.6 + cos(uTime * 0.37 + aRand * 13.0) * 0.12 * age;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float px = (0.22 + age * 1.15) * uScale / -mv.z;
      gl_PointSize = max(px, 2.0);
      float life = smoothstep(0.0, 0.1, age) * (1.0 - age) * (1.0 - age);
      vA = life * step(aThresh, uLit) * clamp(px / 3.0, 0.0, 1.0) * exp(-max(-mv.z - 12.0, 0.0) * 0.04);
      vR = aRand;
    }`,
  fragment: /* glsl */ `
    varying float vA, vR;
    ${noise}
    void main() {
      vec2 q = gl_PointCoord - 0.5;
      float d = length(q);
      float a = smoothstep(0.5, 0.05, d) * (0.6 + 0.4 * vnoise(q * 5.0 + vR * 40.0));
      gl_FragColor = vec4(vec3(0.5, 0.56, 0.68), a * vA * 0.32);
      ${finish}
    }`,
};
