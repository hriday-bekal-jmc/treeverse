// GLSL for GPU-side animation: no per-frame CPU work beyond a uTime uniform (spec §6.3).
// uScale = viewport px per world meter at distance 1, so point sizes are in meters.

const finish = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

// Entrance light sweep: uLine falls from the topper to the ground. Above it = lit, below = dark silhouette;
// the band right at the line glows. uLine = -99 when idle (everything lit, no glow).
// Camera inside the tree (zoomed into a branch): point sprites right at the lens would fill the screen as giant
// discs, so they shrink away inside ~1.2 m and vanish at 0.3 m — you see *through* the needles, into the tree.
const near = /* glsl */ `
  float nearFade(float z) { return smoothstep(0.3, 1.2, z); }
`;

const sweep = /* glsl */ `
  uniform float uLine;
  float sweepLit(float y) { return smoothstep(uLine - 0.12, uLine + 0.1, y); }
  float sweepEdge(float y) { return exp(-abs(y - uLine) * 9.0); }
`;

export const foliage = {
  vertex: /* glsl */ `
    attribute float aSize;
    attribute float aTip;
    uniform float uTime, uScale, uSway, uFrost;
    varying vec3 vColor;
    varying float vShade, vWarm, vFrost, vCrest, vLit, vEdge;
    ${sweep}
    ${near}
    void main() {
      vec3 p = position;
      float sw = sin(uTime * 0.8 + p.y * 2.3 + p.x * 1.7) * 0.014 * aTip * uSway;
      p.x += sw; p.z += sw * 0.7; p.y += sw * 0.3;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float nf = nearFade(-mv.z);
      if (nf <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
      gl_PointSize = max(1.0, min(aSize * uScale / -mv.z, uScale * 0.06) * nf);
      vec3 n = normalize((modelMatrix * vec4(p.x, 0.5 * length(p.xz) + 0.15, p.z, 0.0)).xyz);
      float lam = max(dot(n, normalize(vec3(0.45, 0.75, 0.55))), 0.0);
      float rim = pow(max(1.0 - abs(dot(n, normalize(-mv.xyz))), 0.0), 3.0);
      vShade = 0.3 + 0.85 * lam + 0.18 * rim * aTip;
      vWarm = (1.0 - aTip) * 0.9;
      vColor = color;
      // finale: a frost line sweeps top -> bottom, crystallising tips; its crest glows
      float line = mix(3.5, 0.1, uFrost);
      vFrost = smoothstep(line - 0.3, line + 0.3, position.y) * (0.25 + 0.75 * aTip) * step(0.001, uFrost);
      vCrest = exp(-abs(position.y - line) * 9.0) * step(0.001, uFrost) * (1.0 - smoothstep(0.85, 1.0, uFrost)) * aTip;
      vLit = sweepLit(position.y);
      vEdge = sweepEdge(position.y) * (0.35 + 0.65 * aTip);
    }`,
  fragment: /* glsl */ `
    varying vec3 vColor;
    varying float vShade, vWarm, vFrost, vCrest, vLit, vEdge;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float d = length(c);
      if (d > 0.5) discard;
      float sph = sqrt(max(1.0 - 4.0 * d * d, 0.0)); // sphere-shade each needle cluster (max: negative root = NaN on D3D -> Bloom flashes whole frame)
      vec3 col = vColor * vShade * (0.45 + 0.75 * sph) + vec3(0.55, 0.7, 1.0) * vWarm * 0.03;
      col = mix(col, vec3(0.72, 0.86, 1.0) * (0.45 + 0.6 * sph) * vShade, vFrost * 0.7);
      col += vec3(0.7, 0.9, 1.4) * vCrest * 1.6;
      col = col * mix(0.06, 1.0, vLit) + vec3(0.55, 0.8, 1.25) * vEdge * 1.1;
      gl_FragColor = vec4(col, 1.0);
      ${finish}
    }`,
};

export const bulbs = {
  vertex: /* glsl */ `
    attribute float aPhase;
    attribute float aStrand; // 0 at the bottom end of the wire .. 1 at the top end
    uniform float uTime, uScale, uTwinkle, uSize, uStrand;
    varying vec3 vColor;
    varying float vI;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float px = uSize * uScale / -mv.z;
      // never smaller than ~4px: sub-pixel cores pop in and out between frames and bloom amplifies it
      gl_PointSize = max(min(px, uScale * 0.05), 4.0); // capped: a bulb at the lens is a glow, not a wall of light
      float coverage = clamp(px / 4.0, 0.0, 1.0); // keep energy constant when clamped
      float tw = sin(uTime * (0.35 + aPhase * 0.5) + aPhase * 40.0);
      vI = mix(1.0, 0.86 + 0.14 * tw, uTwinkle) * coverage;
      // entrance: current runs down the wire from the top end; bulbs switch on in order, the head flares
      float head = 1.0 - uStrand * 1.06;
      vI *= smoothstep(head - 0.002, head + 0.002, aStrand) * (1.0 + 2.2 * exp(-abs(aStrand - head) * 90.0));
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
    uniform float uTime, uScale, uHeight, uDensity;
    varying float vA, vGlow;
    void main() {
      if (aRand > uDensity) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; } // snowier through Advent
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
      // flakes drifting through the tree's glow catch its light
      float r = length(p.xz);
      vGlow = exp(-max(r - 1.0, 0.0) * max(r - 1.0, 0.0) * 0.9) * smoothstep(3.8, 2.4, p.y);
    }`,
  fragment: /* glsl */ `
    varying float vA, vGlow;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.05, d) * vA * (1.0 + 1.3 * vGlow);
      vec3 col = mix(vec3(0.95, 0.97, 1.0), vec3(1.0, 0.93, 0.8) * 1.5, vGlow);
      gl_FragColor = vec4(col * a, a);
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
    uniform vec3 uZenith, uHorizon, uGlow, uMoon;
    uniform float uTime, uAurora;
    varying vec3 vDir;
    float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p) {
      vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
    }
    void main() {
      vec3 d = normalize(vDir);
      float h = d.y;
      vec3 col = mix(uHorizon, uZenith, smoothstep(-0.05, 0.55, h));
      col += uGlow * exp(-abs(h) * 9.0) * 0.6;
      // aurora: two folded curtains low in the north (behind the tree, right of the moon). Rays vary only across
      // the curtain, never in time faster than a slow drift, so nothing flickers; kept well under Bloom's threshold.
      float da = atan(d.z, d.x) + 1.25;
      da = atan(sin(da), cos(da));
      float win = exp(-da * da * 1.3) * step(0.0, h);
      vec3 aur = vec3(0.0);
      for (int k = 0; k < 2; k++) {
        float fk = float(k);
        float u = da * (3.0 + fk) + fk * 4.0;
        float base = 0.07 + fk * 0.055 + 0.04 * sin(u * 1.3 + uTime * 0.045 + fk) + 0.022 * sin(u * 3.1 - uTime * 0.07);
        float v = h - base;
        float body = smoothstep(-0.008, 0.012, v) * exp(-max(v, 0.0) * (10.0 - fk * 3.0));
        float rays = (0.45 + 0.55 * vn(vec2(u * 9.0 + uTime * 0.05, fk * 7.0))) * (0.7 + 0.3 * vn(vec2(u * 26.0 - uTime * 0.08, 3.0)));
        vec3 c = mix(vec3(0.12, 1.0, 0.5), vec3(0.15, 0.75, 0.95), smoothstep(0.0, 0.09, v));
        c = mix(c, vec3(0.6, 0.3, 1.0), smoothstep(0.07, 0.22, v));
        aur += c * body * rays * (0.6 - fk * 0.22);
      }
      col += aur * win * uAurora * 0.5;
      // moon: a soft-edged disc with faint maria, a tight halo and a wide cool glow
      float c = max(dot(d, uMoon), 0.0);
      vec3 t1 = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
      vec3 t2 = cross(t1, uMoon);
      vec2 m = vec2(dot(d, t1), dot(d, t2)) / 0.034;
      float disc = smoothstep(1.0, 0.94, length(m)) * step(0.0, dot(d, uMoon));
      float maria = vn(m * 2.2 + 3.0) * 0.6 + vn(m * 5.0) * 0.4;
      col = mix(col, vec3(0.93, 0.95, 1.0) * (1.25 - 0.3 * maria), disc);
      col += vec3(0.6, 0.72, 1.0) * (exp((c - 1.0) * 2600.0) * 0.5 + exp((c - 1.0) * 90.0) * 0.12) * (1.0 - disc);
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

export const tufts = {
  vertex: /* glsl */ `
    attribute float aOrder;
    attribute float aSize;
    uniform float uCoverage, uScale;
    varying float vShade, vLit, vEdge;
    ${sweep}
    ${near}
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      float grow = clamp((uCoverage - aOrder) * 25.0, 0.0, 1.0) * nearFade(-mv.z);
      if (grow <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
      gl_Position = projectionMatrix * mv;
      gl_PointSize = max(1.5, min(aSize * uScale / -mv.z, uScale * 0.06) * grow);
      vec3 n = normalize((modelMatrix * vec4(position.x, 1.2, position.z, 0.0)).xyz);
      vShade = clamp(dot(n, normalize(vec3(0.3, 0.9, 0.4))), 0.0, 1.0);
      vLit = sweepLit(position.y);
      vEdge = sweepEdge(position.y);
    }`,
  fragment: /* glsl */ `
    varying float vShade, vLit, vEdge;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float d = length(c);
      if (d > 0.5) discard;
      float sph = sqrt(max(1.0 - 4.0 * d * d, 0.0)); // max(): edge rounding can go negative; a negative root is NaN on D3D/AMD, and Bloom smears one NaN pixel over the whole frame
      vec3 col = mix(vec3(0.36, 0.46, 0.64), vec3(0.97), vShade) * (0.5 + 0.48 * sph);
      col = col * mix(0.08, 1.0, vLit) + vec3(0.6, 0.85, 1.3) * vEdge * 0.9;
      gl_FragColor = vec4(col, 1.0);
      ${finish}
    }`,
};

/** Soft ice ring that expands from the topper when it lands (and on the finale return). */
export const ring = {
  vertex: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragment: /* glsl */ `
    uniform float uAge;
    varying vec2 vUv;
    void main() {
      float d = length(vUv - 0.5) * 2.0;
      float r = 1.0 - exp(-uAge * 2.4);
      float fade = exp(-uAge * 1.5) * step(uAge, 4.0);
      float k = (d - r) * 11.0; // square by hand: a negative base to a power is undefined in GLSL (NaN on D3D)
      float a = (exp(-k * k) * 0.9 + exp(-d * d * 14.0) * 0.5 * exp(-uAge * 5.0)) * fade;
      gl_FragColor = vec4(mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.86, 0.6), 0.25 * d) * a, a);
    }`,
};

export const glass = {
  vertex: /* glsl */ `
    varying vec3 vN, vV;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vN = normalize(mat3(modelMatrix) * normal);
      vV = normalize(cameraPosition - wp.xyz);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragment: /* glsl */ `
    varying vec3 vN, vV;
    void main() {
      float f = pow(max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0), 3.0);
      // fake window reflection streak
      float streak = smoothstep(0.55, 0.75, vN.y) * smoothstep(0.1, 0.5, -vN.x) * 0.5;
      vec3 col = vec3(0.78, 0.9, 1.0) * (f * 0.9 + streak);
      gl_FragColor = vec4(col, clamp(f * 0.65 + streak * 0.5 + 0.02, 0.0, 1.0));
    }`,
};

export const globeSnow = {
  vertex: /* glsl */ `
    attribute float aRand;
    uniform float uTime, uScale, uAngle, uLift, uRadius;
    uniform vec3 uCenter;
    varying float vA;
    void main() {
      vec3 p = position;
      float ang = uAngle * (0.5 + aRand);
      float c = cos(ang), s = sin(ang);
      p.xz = mat2(c, -s, s, c) * p.xz;
      float h = uRadius * 0.85;
      p.y = mod(p.y + h - uTime * (0.04 + aRand * 0.07) + uLift * (0.4 + aRand), 2.0 * h) - h;
      vec3 w = uCenter + p;
      vA = (1.0 - smoothstep(uRadius * 0.86, uRadius * 0.94, length(p))) * step(0.02, w.y) * (0.5 + 0.5 * aRand);
      vec4 mv = modelViewMatrix * vec4(w, 1.0);
      gl_Position = projectionMatrix * mv;
      float px = (0.016 + aRand * 0.022) * uScale / -mv.z;
      gl_PointSize = max(px, 2.0);
      vA *= clamp(px / 2.0, 0.0, 1.0);
    }`,
  fragment: snow.fragment,
};

export const sparkles = {
  vertex: /* glsl */ `
    attribute vec3 aDir;
    attribute float aRand;
    uniform float uAge, uScale;
    uniform vec3 uOrigin;
    varying float vA;
    void main() {
      float t = uAge;
      vec3 p = uOrigin + aDir * (0.7 + aRand) * t * 1.1 + vec3(0.0, -0.55 * t * t, 0.0);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float px = (0.02 + aRand * 0.025) * uScale / -mv.z;
      gl_PointSize = max(px, 3.0);
      vA = (1.0 - smoothstep(0.2, 3.0, t)) * step(0.0, t) * clamp(px / 3.0, 0.0, 1.0);
    }`,
  fragment: /* glsl */ `
    varying float vA;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float g = exp(-d * d * 30.0);
      gl_FragColor = vec4(vec3(1.0, 0.78, 0.4) * g * vA * 3.0, g * vA);
    }`,
};
