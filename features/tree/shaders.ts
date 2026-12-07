// GLSL for GPU-side animation: no per-frame CPU work beyond a uTime uniform (spec §6.3).
// uScale = viewport px per world meter at distance 1, so point sizes are in meters.

const finish = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

export const foliage = {
  vertex: /* glsl */ `
    attribute float aSize;
    attribute float aTip;
    uniform float uTime, uScale, uSway;
    varying vec3 vColor;
    varying float vShade, vWarm;
    void main() {
      vec3 p = position;
      float sw = sin(uTime * 0.8 + p.y * 2.3 + p.x * 1.7) * 0.014 * aTip * uSway;
      p.x += sw; p.z += sw * 0.7; p.y += sw * 0.3;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = max(1.0, aSize * uScale / -mv.z);
      vec3 n = normalize((modelMatrix * vec4(p.x, 0.5 * length(p.xz) + 0.15, p.z, 0.0)).xyz);
      float lam = max(dot(n, normalize(vec3(0.45, 0.75, 0.55))), 0.0);
      float rim = pow(1.0 - abs(dot(n, normalize(-mv.xyz))), 3.0);
      vShade = 0.3 + 0.85 * lam + 0.18 * rim * aTip;
      vWarm = (1.0 - aTip) * 0.9;
      vColor = color;
    }`,
  fragment: /* glsl */ `
    varying vec3 vColor;
    varying float vShade, vWarm;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float d = length(c);
      if (d > 0.5) discard;
      float sph = sqrt(1.0 - 4.0 * d * d); // shade each needle cluster like a tiny sphere
      vec3 col = vColor * vShade * (0.45 + 0.75 * sph) + vec3(1.0, 0.5, 0.18) * vWarm * 0.03;
      gl_FragColor = vec4(col, 1.0);
      ${finish}
    }`,
};

export const bulbs = {
  vertex: /* glsl */ `
    attribute float aPhase;
    uniform float uTime, uScale, uTwinkle, uSize;
    varying vec3 vColor;
    varying float vI;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float px = uSize * uScale / -mv.z;
      // never smaller than ~4px: sub-pixel cores pop in and out between frames and bloom amplifies it
      gl_PointSize = max(px, 4.0);
      float coverage = clamp(px / 4.0, 0.0, 1.0); // keep energy constant when clamped
      float tw = sin(uTime * (0.35 + aPhase * 0.5) + aPhase * 40.0);
      vI = mix(1.0, 0.86 + 0.14 * tw, uTwinkle) * coverage;
      vColor = color;
    }`,
  fragment: /* glsl */ `
    uniform float uIntensity;
    varying vec3 vColor;
    varying float vI;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float halo = exp(-d * d * 26.0);
      float core = smoothstep(0.22, 0.0, d);
      vec3 col = vColor * (halo * 1.1 + core * 2.2) * vI * uIntensity;
      gl_FragColor = vec4(col, halo);
    }`,
};

export const snow = {
  vertex: /* glsl */ `
    attribute float aRand;
    uniform float uTime, uScale, uHeight;
    varying float vA;
    void main() {
      vec3 p = position;
      float fall = uTime * (0.18 + aRand * 0.3);
      p.y = mod(p.y - fall, uHeight) - 0.3;
      p.x += sin(uTime * 0.4 + aRand * 31.0) * 0.35;
      p.z += cos(uTime * 0.33 + aRand * 17.0) * 0.35;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float px = (0.018 + aRand * 0.03) * uScale / -mv.z;
      gl_PointSize = max(px, 2.0);
      vA = clamp(px / 2.0, 0.0, 1.0) * smoothstep(-0.3, 0.6, p.y) * smoothstep(uHeight - 0.3, uHeight - 1.8, p.y) * (0.45 + 0.55 * aRand);
    }`,
  fragment: /* glsl */ `
    varying float vA;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.05, d) * vA;
      gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * a, a);
    }`,
};

export const sky = {
  vertex: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragment: /* glsl */ `
    uniform vec3 uZenith, uHorizon, uGlow;
    varying vec3 vDir;
    void main() {
      float h = vDir.y;
      vec3 col = mix(uHorizon, uZenith, smoothstep(-0.05, 0.55, h));
      col += uGlow * exp(-abs(h) * 9.0) * 0.6;
      gl_FragColor = vec4(col, 1.0);
      ${finish}
    }`,
};

export const stars = {
  vertex: /* glsl */ `
    attribute float aRand;
    uniform float uTime, uTwinkle;
    varying float vA;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = 1.0 + aRand * 2.2;
      vA = (0.25 + 0.75 * aRand) * mix(1.0, 0.85 + 0.15 * sin(uTime * (0.2 + aRand * 0.5) + aRand * 90.0), uTwinkle);
    }`,
  fragment: /* glsl */ `
    varying float vA;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d) * vA;
      gl_FragColor = vec4(vec3(1.0, 0.95, 0.85) * a, a);
    }`,
};

export const ground = {
  vertex: /* glsl */ `
    varying vec2 vP;
    void main() {
      vP = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragment: /* glsl */ `
    uniform float uTime, uTwinkle;
    uniform vec3 uWarm;
    varying vec2 vP;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      float r = length(vP);
      vec3 snow = vec3(0.075, 0.095, 0.105);
      vec3 col = snow * (1.0 - smoothstep(0.5, 7.0, r));
      col += uWarm * exp(-r * r * 0.55) * 0.32;
      vec2 cell = floor(vP * 55.0);
      float h = hash(cell);
      float glint = step(0.993, h) * (0.55 + 0.25 * sin(uTime * (0.25 + h * 0.5) * uTwinkle + h * 70.0));
      col += vec3(1.0, 0.92, 0.8) * glint * 0.5 * (1.0 - smoothstep(1.0, 6.0, r));
      float a = 1.0 - smoothstep(3.5, 9.0, r);
      gl_FragColor = vec4(col, a);
      ${finish}
    }`,
};

export const halo = {
  vertex: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragment: /* glsl */ `
    uniform vec3 uColor;
    uniform float uPower, uTime;
    varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      float d = length(c);
      float ang = atan(c.y, c.x);
      float rays = pow(abs(cos(ang * 4.0 + uTime * 0.15)), 24.0) * smoothstep(0.5, 0.05, d) * 0.5;
      float g = exp(-d * d * 30.0) + exp(-d * 9.0) * 0.25 + rays;
      gl_FragColor = vec4(uColor * g * uPower, 1.0);
    }`,
};
