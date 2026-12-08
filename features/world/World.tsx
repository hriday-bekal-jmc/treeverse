"use client";

// The world around the tree: drifted snow with glitter and footprints, a 360° snowman village that gets
// busier through Advent (peak 15–18 Dec), Santa's flyover, low fog and close-up bokeh flakes.
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ADDITIVE, useGeometry, useShader } from "@/features/tree/Tree";
import { introSeconds, introState } from "@/features/tree/intro";
import { rng } from "@/features/tree/geometry";
import { useViewer } from "@/stores/viewer";
import { adventDay, demoEvent } from "@/lib/event";
import * as W from "./shaders";
import {
  CAROL,
  POND,
  WORLD,
  activity,
  buildFootprints,
  buildVillage,
  faceCenter,
  groundHeight,
  meshHeight,
  villagerCount,
  type Hut,
  type Stall,
  type Village,
} from "./village";

const MOON = new THREE.Vector3(...WORLD.moonDir).normalize();
const SNOW = "#f3f7fd";
const BULBS = ["#ffd59a", "#ff6b6b", "#8fd3ff", "#9df0b0", "#e8c27a"];

type U = { value: number };
type Shared = { uTime: U; uScale: U; uLit: U; uVillage: U };

export function World({ mode, motion, low }: { mode: "hero" | "explore"; motion: boolean; low: boolean }) {
  const village = useMemo(() => buildVillage(), []);
  const act = useMemo(() => activity(adventDay(new Date(), demoEvent.timezone)), []);
  const shared = useMemo<Shared>(
    () => ({ uTime: { value: 0 }, uScale: { value: 1 }, uLit: { value: 1 }, uVillage: { value: 0.25 + 0.75 * act } }),
    [act],
  );
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    // distance haze: the village and hills melt into the night instead of ending at a hard edge
    scene.fog = new THREE.FogExp2("#0a1830", 0.024);
    return () => {
      scene.fog = null;
    };
  }, [scene]);

  useFrame((state, dt) => {
    if (motion) shared.uTime.value += Math.min(dt, 0.1);
    const cam = state.camera as THREE.PerspectiveCamera;
    shared.uScale.value = (state.size.height * state.viewport.dpr * 0.5) / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const lit = mode === "explore" ? introState(introSeconds(useViewer.getState().introAt, performance.now())).lit : 1;
    shared.uLit.value = 0.15 + 0.85 * lit;
  });

  return (
    <>
      <Ground shared={shared} />
      <Footprints shared={shared} />
      <Town village={village} shared={shared} />
      <Pond village={village} />
      <Pines village={village} low={low} />
      <Villagers village={village} count={villagerCount(act, low)} motion={motion} />
      <Santa shared={shared} motion={motion} />
      <Fog shared={shared} layers={low ? 1 : 3} />
      {motion && !low && <Bokeh shared={shared} />}
      <TreeShadow />
    </>
  );
}

/* ───────────────────────── ground ───────────────────────── */

function Ground({ shared }: { shared: Shared }) {
  const geo = useGeometry(() => {
    const g = new THREE.PlaneGeometry(WORLD.groundSize, WORLD.groundSize, WORLD.groundSegs, WORLD.groundSegs);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    const snow = new THREE.Color("#b7c6de");
    const packed = new THREE.Color("#93a3bf");
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      p.setY(i, groundHeight(x, z));
      const r = Math.hypot(x, z);
      c.copy(snow).lerp(packed, Math.exp(-((r - WORLD.ring) ** 2) / 0.35) * 0.55); // trodden path
      c.toArray(col, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  });
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMapIntensity: 0.12 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uMoon = { value: new THREE.Vector3(...WORLD.shadowDir).normalize() };
      sh.uniforms.uPool = { value: new THREE.Color("#9fc8ff") };
      sh.uniforms.uLit = shared.uLit;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>\n${W.groundPatch.vertexHead}`)
        .replace("#include <project_vertex>", `#include <project_vertex>\n${W.groundPatch.vertexBody}`);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>\n${W.groundPatch.fragmentHead}`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${W.groundPatch.fragmentBody}`);
    };
    return m;
  }, [shared]);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh geometry={geo} material={mat} receiveShadow raycast={() => null} />;
}

function Footprints({ shared }: { shared: Shared }) {
  const geo = useGeometry(() => {
    const parts = buildFootprints().map((f) => {
      const g = new THREE.PlaneGeometry(0.15, 0.3);
      g.rotateX(-Math.PI / 2);
      g.rotateY(f.rot + Math.PI); // toe (uv top) points along the walking direction
      g.translate(f.x, meshHeight(f.x, f.z) + 0.006, f.z);
      return g;
    });
    return mergeGeometries(parts)!;
  });
  const u = useMemo(() => ({ uLight: shared.uLit }), [shared]);
  const mat = useShader(W.footprint, u, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return <mesh geometry={geo} material={mat} raycast={() => null} />;
}

/* ───────────────────────── village (static, merged) ───────────────────────── */

type Glow = { pos: number[]; col: number[]; size: number[]; thresh: number[] };

/** Collects static parts into two merged meshes (solid + windows) and one glow point cloud: 3 draw calls for the town. */
class Builder {
  solid: THREE.BufferGeometry[] = [];
  glass: THREE.BufferGeometry[] = [];
  glow: Glow = { pos: [], col: [], size: [], thresh: [] };
  private c = new THREE.Color();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  /** local transform composed under a parent frame */
  at(parent: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    this.q.setFromEuler(this.e.set(rx, ry, rz));
    return parent.clone().multiply(this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz)));
  }
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: string) {
    g.applyMatrix4(m);
    this.c.set(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.c.toArray(arr, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    this.solid.push(g);
  }
  pane(m: THREE.Matrix4, w: number, h: number, thresh: number, box = false) {
    const g = box ? new THREE.BoxGeometry(w, h, w) : new THREE.PlaneGeometry(w, h);
    g.applyMatrix4(m);
    g.setAttribute("aThresh", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(thresh), 1));
    this.glass.push(g);
  }
  light(m: THREE.Matrix4, x: number, y: number, z: number, color: string, size: number, thresh: number) {
    const p = this.v.set(x, y, z).applyMatrix4(m);
    this.glow.pos.push(p.x, p.y, p.z);
    this.c.set(color);
    this.glow.col.push(this.c.r, this.c.g, this.c.b);
    this.glow.size.push(size);
    this.glow.thresh.push(thresh);
  }
}

const frame = (x: number, z: number, rot: number, yOff = 0) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, groundHeight(x, z) + yOff, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot),
    new THREE.Vector3(1, 1, 1),
  );

function hut(b: Builder, h: Hut) {
  const r = rng(h.seed);
  const M = frame(h.x, h.z, h.rot, -0.05);
  const { w, d } = h;
  const H = h.h;
  const trim = new THREE.Color(h.wall).multiplyScalar(0.55).getStyle();
  b.add(new THREE.BoxGeometry(w, H + 0.6, d), b.at(M, 0, (H - 0.6) / 2, 0), h.wall);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(new THREE.BoxGeometry(0.14, H + 0.6, 0.14), b.at(M, (sx * w) / 2, (H - 0.6) / 2, (sz * d) / 2), trim);
  // gables: a 45° diamond prism whose top half pokes out above the walls
  const s = d / Math.SQRT2;
  b.add(new THREE.BoxGeometry(w, s, s), b.at(M, 0, H, 0, Math.PI / 4), h.wall);
  // roof slabs + thick snow on top, ridge roll of snow
  const half = d / 2 + 0.28;
  const L = half * Math.SQRT2;
  for (const side of [-1, 1]) {
    const zc = (side * half) / 2;
    const yc = H + d / 2 - half / 2;
    b.add(new THREE.BoxGeometry(w + 0.5, 0.09, L), b.at(M, 0, yc + 0.05, zc + side * 0.05, -side * (Math.PI / 4)), "#2b2422");
    b.add(new THREE.BoxGeometry(w + 0.42, 0.16, L - 0.12), b.at(M, 0, yc + 0.16, zc + side * 0.14, -side * (Math.PI / 4)), SNOW);
  }
  b.add(new THREE.CylinderGeometry(0.13, 0.13, w + 0.4, 10), b.at(M, 0, H + d / 2 + 0.12, 0, 0, 0, Math.PI / 2), SNOW);
  // chimney with a snow cap
  const cx = w * (r() < 0.5 ? -0.27 : 0.27);
  b.add(new THREE.BoxGeometry(0.36, 1.0, 0.36), b.at(M, cx, H + d * 0.42, -d * 0.18), "#6e2f26");
  b.add(new THREE.BoxGeometry(0.44, 0.12, 0.44), b.at(M, cx, H + d * 0.42 + 0.53, -d * 0.18), SNOW);
  // door, knob, wreath with a bow
  b.add(new THREE.BoxGeometry(0.62, 1.12, 0.08), b.at(M, 0, 0.56, d / 2 + 0.02), "#3b2418");
  b.add(new THREE.SphereGeometry(0.03, 8, 6), b.at(M, 0.21, 0.55, d / 2 + 0.07), "#e8c27a");
  b.add(new THREE.TorusGeometry(0.13, 0.045, 8, 18), b.at(M, 0, 0.86, d / 2 + 0.08), "#2f6b3f");
  b.add(new THREE.BoxGeometry(0.1, 0.07, 0.03), b.at(M, 0, 0.75, d / 2 + 0.12), "#c8323c");
  // windows: front pair (or one), one each side; lit by the hut's threshold
  const t = r() * 0.85;
  const fronts = w > 2.7 ? [-w * 0.3, w * 0.3] : [w * 0.3];
  const win = (m: THREE.Matrix4) => {
    b.add(new THREE.BoxGeometry(0.58, 0.64, 0.06), b.at(m, 0, 0, -0.01), "#2a1a12");
    b.add(new THREE.BoxGeometry(0.64, 0.06, 0.16), b.at(m, 0, -0.33, 0.04), SNOW);
    b.pane(b.at(m, 0, 0, 0.025), 0.46, 0.52, t + r() * 0.08);
    b.light(m, 0, 0, 0.45, "#ffb060", 1.3, t);
  };
  for (const x of fronts) win(b.at(M, x, H * 0.55, d / 2 + 0.01));
  win(b.at(M, w / 2 + 0.01, H * 0.55, 0, 0, Math.PI / 2));
  win(b.at(M, -w / 2 - 0.01, H * 0.55, 0, 0, -Math.PI / 2));
  // string lights along the front eave
  const n = Math.round(w * 4);
  for (let i = 0; i <= n; i++) {
    const x = -w / 2 - 0.15 + ((w + 0.3) * i) / n;
    b.light(M, x, H + d / 2 - half - 0.02 - Math.sin((i / n) * Math.PI * 3) ** 2 * 0.06, half - 0.02, BULBS[i % BULBS.length], 0.14, t + 0.12);
  }
  // snow drifted against the walls
  for (const [x, z, sx] of [
    [-w / 2, d / 2, 0.9],
    [w / 2, -d / 2, 1.1],
    [w / 2 + 0.1, d / 2 - 0.3, 0.7],
  ] as const)
    b.add(new THREE.SphereGeometry(0.6, 14, 8), b.at(M, x, 0, z, 0, r() * 3, 0, sx, 0.32, 0.8), SNOW);
}

function stall(b: Builder, st: Stall, i: number) {
  const M = frame(st.x, st.z, st.rot);
  const wood = "#6b4428";
  b.add(new THREE.BoxGeometry(2.0, 0.95, 0.7), b.at(M, 0, 0.45, 0.25), wood);
  b.add(new THREE.BoxGeometry(2.02, 0.5, 0.04), b.at(M, 0, 0.55, 0.61), i === 1 ? "#2f6b3f" : "#8a2b2b");
  b.add(new THREE.BoxGeometry(2.0, 2.0, 0.08), b.at(M, 0, 1.0, -0.36), wood);
  for (const sx of [-0.97, 0.97]) for (const sz of [-0.34, 0.6]) b.add(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 8), b.at(M, sx, 1.1, sz), "#3b2418");
  for (let k = 0; k < 8; k++)
    b.add(new THREE.BoxGeometry(0.26, 0.05, 1.25), b.at(M, -0.91 + k * 0.26, 2.28, 0.18, 0.32), k % 2 ? "#f4f1ea" : "#b8323a");
  b.add(new THREE.BoxGeometry(2.1, 0.1, 1.15), b.at(M, 0, 2.38, 0.14, 0.32), SNOW);
  // goods on the counter
  for (let k = 0; k < 7; k++) {
    const x = -0.75 + k * 0.25;
    if (st.kind === "gingerbread") b.add(new THREE.BoxGeometry(0.12, 0.16, 0.03), b.at(M, x, 1.02, 0.35, -0.3), "#9a5b2c");
    else if (st.kind === "cocoa") b.add(new THREE.CylinderGeometry(0.05, 0.045, 0.11, 10), b.at(M, x, 1.0, 0.35), k % 2 ? "#f4f1ea" : "#c8323c");
    else b.add(new THREE.SphereGeometry(0.06, 10, 8), b.at(M, x, 1.0, 0.35), BULBS[k % BULBS.length]);
  }
  // lanterns + string of bulbs on the awning edge
  for (const sx of [-0.92, 0.92]) {
    b.pane(b.at(M, sx, 1.85, 0.66), 0.16, 0.22, 0, true);
    b.light(M, sx, 1.85, 0.75, "#ffb060", 1.6, 0);
  }
  for (let k = 0; k <= 10; k++) b.light(M, -1.0 + k * 0.2, 2.06, 0.78, BULBS[(k + i) % BULBS.length], 0.12, 0);
}

function lamp(b: Builder, x: number, z: number) {
  const M = frame(x, z, faceCenter(x, z));
  b.add(new THREE.CylinderGeometry(0.05, 0.07, 2.6, 8), b.at(M, 0, 1.0, 0), "#1b1f27");
  b.add(new THREE.BoxGeometry(0.3, 0.06, 0.3), b.at(M, 0, 2.62, 0), "#1b1f27");
  b.add(new THREE.BoxGeometry(0.34, 0.08, 0.34), b.at(M, 0, 2.7, 0), SNOW);
  b.pane(b.at(M, 0, 2.45, 0), 0.22, 0.3, 0, true);
  b.light(M, 0, 2.45, 0, "#ffc070", 2.2, 0);
}

function Town({ village, shared }: { village: Village; shared: Shared }) {
  const built = useMemo(() => {
    const b = new Builder();
    village.huts.forEach((h) => hut(b, h));
    village.stalls.forEach((s, i) => stall(b, s, i));
    village.lamps.forEach(([x, z]) => lamp(b, x, z));
    const [px, pz] = village.pond;
    b.add(new THREE.TorusGeometry(POND.size + 0.1, 0.24, 10, 48), b.at(new THREE.Matrix4(), px, 0.0, pz, Math.PI / 2, 0, 0, 1, 1, 0.5), SNOW);
    for (const [x, y, z] of village.far) b.light(new THREE.Matrix4(), x, y, z, "#ffb468", 0.45, 0);
    const solid = mergeGeometries(b.solid)!;
    const glass = mergeGeometries(b.glass)!;
    b.solid.forEach((g) => g.dispose());
    b.glass.forEach((g) => g.dispose());
    const glow = new THREE.BufferGeometry();
    glow.setAttribute("position", new THREE.Float32BufferAttribute(b.glow.pos, 3));
    glow.setAttribute("color", new THREE.Float32BufferAttribute(b.glow.col, 3));
    glow.setAttribute("aSize", new THREE.Float32BufferAttribute(b.glow.size, 1));
    glow.setAttribute("aThresh", new THREE.Float32BufferAttribute(b.glow.thresh, 1));
    return { solid, glass, glow };
  }, [village]);
  useEffect(() => () => Object.values(built).forEach((g) => g.dispose()), [built]);

  const solidMat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), []);
  useEffect(() => () => solidMat.dispose(), [solidMat]);
  const winU = useMemo(() => ({ uLit: shared.uVillage }), [shared]);
  const winMat = useShader(W.windows, winU, { toneMapped: false });
  const glowU = useMemo(() => ({ uLit: shared.uVillage, uScale: shared.uScale }), [shared]);
  const glowMat = useShader(W.glows, glowU, { ...ADDITIVE, vertexColors: true });
  return (
    <>
      <mesh geometry={built.solid} material={solidMat} castShadow receiveShadow raycast={() => null} />
      <mesh geometry={built.glass} material={winMat} raycast={() => null} />
      <points geometry={built.glow} material={glowMat} frustumCulled={false} raycast={() => null} />
    </>
  );
}

function Pond({ village }: { village: Village }) {
  const [x, z] = village.pond;
  return (
    <mesh position={[x, 0.015, z]} rotation-x={-Math.PI / 2} receiveShadow raycast={() => null}>
      <circleGeometry args={[POND.size, 48]} />
      <meshStandardMaterial color="#9fc2e2" roughness={0.12} metalness={0.1} envMapIntensity={1.4} />
    </mesh>
  );
}

function Pines({ village, low }: { village: Village; low: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const pines = useMemo(() => (low ? village.pines.filter((_, i) => i % 2 === 0) : village.pines), [village, low]);
  const geo = useGeometry(() => {
    const b = new Builder();
    const I = new THREE.Matrix4();
    b.add(new THREE.CylinderGeometry(0.08, 0.1, 0.6, 6), b.at(I, 0, 0.3, 0), "#3b2a1e");
    [
      [0.95, 1.4, 1.0],
      [0.74, 1.15, 1.7],
      [0.5, 0.95, 2.35],
    ].forEach(([rad, h, y]) => {
      b.add(new THREE.ConeGeometry(rad, h, 9), b.at(I, 0, y, 0), "#163126");
      b.add(new THREE.ConeGeometry(rad * 0.72, h * 0.42, 9), b.at(I, 0, y + h * 0.3, 0), SNOW);
    });
    return mergeGeometries(b.solid)!;
  });
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    pines.forEach((p, i) => {
      m.compose(
        new THREE.Vector3(p.x, groundHeight(p.x, p.z) - 0.15, p.z),
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot),
        new THREE.Vector3(p.s, p.s * (0.9 + (i % 5) * 0.06), p.s),
      );
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [pines]);
  return (
    <instancedMesh ref={ref} args={[geo, undefined, pines.length]} raycast={() => null}>
      <meshStandardMaterial vertexColors roughness={0.9} />
    </instancedMesh>
  );
}

/* ───────────────────────── villagers ───────────────────────── */

function snowmanGeometry() {
  const b = new Builder();
  const I = new THREE.Matrix4();
  b.add(new THREE.SphereGeometry(0.2, 16, 12), b.at(I, 0, 0.19, 0), SNOW);
  b.add(new THREE.SphereGeometry(0.14, 16, 12), b.at(I, 0, 0.46, 0), SNOW);
  b.add(new THREE.SphereGeometry(0.1, 16, 12), b.at(I, 0, 0.67, 0), SNOW);
  for (const x of [-0.034, 0.034]) b.add(new THREE.SphereGeometry(0.012, 6, 5), b.at(I, x, 0.7, 0.088), "#14161c");
  b.add(new THREE.ConeGeometry(0.016, 0.09, 8), b.at(I, 0, 0.67, 0.13, Math.PI / 2), "#ff8a2a");
  for (const y of [0.42, 0.5]) b.add(new THREE.SphereGeometry(0.013, 6, 5), b.at(I, 0, y, 0.135), "#14161c");
  for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(0.012, 0.009, 0.32, 5), b.at(I, s * 0.21, 0.52, 0.03, 0, 0, s * -1.0), "#4a3222");
  return mergeGeometries(b.solid)!;
}
function hatGeometry() {
  const b = new Builder();
  const I = new THREE.Matrix4();
  b.add(new THREE.SphereGeometry(0.1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), b.at(I, 0, 0.72, 0, 0, 0, 0, 1.02, 1.1, 1.02), "#ffffff");
  b.add(new THREE.TorusGeometry(0.095, 0.022, 6, 16), b.at(I, 0, 0.725, 0, Math.PI / 2), "#ffffff");
  b.add(new THREE.SphereGeometry(0.035, 8, 6), b.at(I, 0, 0.84, 0), "#ffffff");
  return mergeGeometries(b.solid)!;
}
function scarfGeometry() {
  const b = new Builder();
  const I = new THREE.Matrix4();
  b.add(new THREE.TorusGeometry(0.092, 0.026, 6, 18), b.at(I, 0, 0.585, 0, Math.PI / 2), "#ffffff");
  b.add(new THREE.BoxGeometry(0.045, 0.13, 0.02), b.at(I, 0.05, 0.53, 0.085, 0.2, 0, -0.25), "#ffffff");
  return mergeGeometries(b.solid)!;
}
function cookieGeometry() {
  const b = new Builder();
  const I = new THREE.Matrix4();
  const c = "#9a5b2c";
  b.add(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 12), b.at(I, 0, 0.1, 0, Math.PI / 2), c);
  b.add(new THREE.BoxGeometry(0.06, 0.07, 0.02), b.at(I, 0, 0.045, 0), c);
  b.add(new THREE.BoxGeometry(0.12, 0.025, 0.02), b.at(I, 0, 0.06, 0), c);
  for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(0.025, 0.06, 0.02), b.at(I, s * 0.02, 0.0, 0, 0, 0, s * 0.3), c);
  return mergeGeometries(b.solid)!;
}

function Villagers({ village, count, motion }: { village: Village; count: number; motion: boolean }) {
  const body = useRef<THREE.InstancedMesh>(null);
  const hat = useRef<THREE.InstancedMesh>(null);
  const scarf = useRef<THREE.InstancedMesh>(null);
  const cookie = useRef<THREE.InstancedMesh>(null);
  const ball = useRef<THREE.InstancedMesh>(null);
  const geos = useMemo(() => ({ body: snowmanGeometry(), hat: hatGeometry(), scarf: scarfGeometry(), cookie: cookieGeometry() }), []);
  useEffect(() => () => Object.values(geos).forEach((g) => g.dispose()), [geos]);

  const people = useMemo(() => village.villagers.slice(0, count), [village, count]);
  const carolers = useMemo(() => people.filter((p) => p.role === "carol"), [people]);
  const nCarry = people.filter((p) => p.role === "carry").length;
  const nBuild = people.filter((p) => p.role === "build").length;

  useLayoutEffect(() => {
    const c = new THREE.Color();
    people.forEach((p, i) => {
      hat.current!.setColorAt(i, c.set(p.hat));
      scarf.current!.setColorAt(i, c.set(p.scarf));
    });
    hat.current!.instanceColor!.needsUpdate = true;
    scarf.current!.instanceColor!.needsUpdate = true;
  }, [people]);

  const o = useMemo(() => new THREE.Object3D(), []);
  const child = useMemo(() => new THREE.Matrix4(), []);
  const tmp = useMemo(() => new THREE.Matrix4(), []);
  useFrame((state) => {
    const t = motion ? state.clock.elapsedTime : 0;
    let ci = 0;
    let bi = 0;
    people.forEach((p, i) => {
      let x = 0;
      let z = 0;
      let yaw = 0;
      let hop = 0;
      let roll = 0;
      let squash = 1;
      const ph = p.seed * 1.7;
      if (p.role === "walk" || p.role === "carry") {
        const R = WORLD.ring + (p.b - 0.5) * 0.6;
        const th = p.a + (p.speed * t) / R;
        x = Math.cos(th) * R;
        z = Math.sin(th) * R;
        const s = Math.sign(p.speed);
        yaw = Math.atan2(-Math.sin(th) * s, Math.cos(th) * s);
        const step = Math.sin(t * 5.5 + ph);
        hop = Math.abs(step) * 0.05;
        roll = step * 0.07;
      } else if (p.role === "shop") {
        const st = village.stalls[p.a];
        const lx = (p.b - 0.5) * 1.6;
        const lz = 1.05;
        x = st.x + Math.cos(st.rot) * lx + Math.sin(st.rot) * lz;
        z = st.z - Math.sin(st.rot) * lx + Math.cos(st.rot) * lz;
        yaw = st.rot + Math.PI + Math.sin(t * 0.35 + ph) * 0.45;
        hop = Math.max(0, Math.sin(t * 1.4 + ph)) * 0.015;
      } else if (p.role === "skate") {
        const [cx, cz] = village.pond;
        const rho = p.a;
        const th = p.b * Math.PI * 2 + (p.speed * 1.5 * t) / rho;
        x = cx + Math.cos(th) * rho;
        z = cz + Math.sin(th) * rho;
        const s = Math.sign(p.speed);
        yaw = Math.atan2(-Math.sin(th) * s, Math.cos(th) * s);
        roll = -s * 0.18;
      } else if (p.role === "carol") {
        const k = carolers.indexOf(p);
        const n = carolers.length;
        const ang = CAROL.angle + (k - (n - 1) / 2) * 0.075;
        const rr = CAROL.radius + (k % 2) * 0.35;
        x = Math.cos(ang) * rr;
        z = Math.sin(ang) * rr;
        yaw = faceCenter(x, z);
        roll = Math.sin(t * 2.4) * 0.09; // swaying in time together
        hop = Math.max(0, Math.sin(t * 4.8)) * 0.025;
      } else {
        const h = village.huts[p.a % village.huts.length];
        const lx = (p.b - 0.5) * 1.6;
        const lz = h.d / 2 + 1.5;
        x = h.x + Math.cos(h.rot) * lx + Math.sin(h.rot) * lz;
        z = h.z - Math.sin(h.rot) * lx + Math.cos(h.rot) * lz;
        yaw = h.rot + Math.PI / 2;
        squash = 1 - 0.07 * (0.5 + 0.5 * Math.sin(t * 2.6 + ph)); // patting the snowball
        // the snowball they're rolling grows, then a new one starts
        const g = (t / 28 + p.b) % 1;
        const r = (0.08 + 0.26 * g) * (1 - THREE.MathUtils.smoothstep(g, 0.93, 1));
        const bx = x + Math.sin(yaw) * 0.45;
        const bz = z + Math.cos(yaw) * 0.45;
        o.position.set(bx, meshHeight(bx, bz) + r * 0.9, bz);
        o.rotation.set(t * 0.6, 0, 0);
        o.scale.setScalar(Math.max(r, 0.001));
        o.updateMatrix();
        ball.current!.setMatrixAt(bi++, o.matrix);
      }
      o.position.set(x, (p.role === "skate" ? 0.02 : meshHeight(x, z)) + hop, z);
      o.rotation.set(0, yaw, roll);
      o.scale.set(p.scale, p.scale * squash, p.scale);
      o.updateMatrix();
      body.current!.setMatrixAt(i, o.matrix);
      hat.current!.setMatrixAt(i, o.matrix);
      scarf.current!.setMatrixAt(i, o.matrix);
      if (p.role === "carry") {
        child.makeTranslation(0, 0.38, 0.2);
        cookie.current!.setMatrixAt(ci++, tmp.multiplyMatrices(o.matrix, child));
      }
    });
    for (const m of [body, hat, scarf, cookie, ball]) {
      m.current!.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <instancedMesh ref={body} args={[geos.body, undefined, people.length]} castShadow frustumCulled={false} raycast={() => null}>
        <meshStandardMaterial vertexColors roughness={0.92} emissive="#b8d2f2" emissiveIntensity={0.05} />
      </instancedMesh>
      <instancedMesh ref={hat} args={[geos.hat, undefined, people.length]} frustumCulled={false} raycast={() => null}>
        <meshStandardMaterial roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={scarf} args={[geos.scarf, undefined, people.length]} frustumCulled={false} raycast={() => null}>
        <meshStandardMaterial roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={cookie} args={[geos.cookie, undefined, Math.max(1, nCarry)]} count={nCarry} frustumCulled={false} raycast={() => null}>
        <meshStandardMaterial vertexColors roughness={0.8} />
      </instancedMesh>
      <instancedMesh ref={ball} args={[undefined, undefined, Math.max(1, nBuild)]} count={nBuild} castShadow frustumCulled={false} raycast={() => null}>
        <sphereGeometry args={[1, 18, 12]} />
        <meshStandardMaterial color={SNOW} roughness={0.95} />
      </instancedMesh>
    </>
  );
}

/* ───────────────────────── Santa ───────────────────────── */

const SANTA = { period: 90, first: 18, duration: 15, radius: 30 };

function santaGeometry() {
  const b = new Builder();
  const I = new THREE.Matrix4();
  const dark = "#0d1222";
  // sleigh
  b.add(new THREE.BoxGeometry(0.7, 0.36, 1.3), b.at(I, 0, 0.3, 0), "#4a0f18");
  b.add(new THREE.BoxGeometry(0.7, 0.55, 0.22), b.at(I, 0, 0.55, -0.6, 0.3), "#4a0f18");
  for (const s of [-1, 1]) {
    b.add(new THREE.BoxGeometry(0.05, 0.05, 1.7), b.at(I, s * 0.3, 0.02, 0.05), "#e8c27a");
    b.add(new THREE.TorusGeometry(0.16, 0.025, 6, 12, Math.PI), b.at(I, s * 0.3, 0.18, 0.9, 0, Math.PI / 2), "#e8c27a");
  }
  // Santa and the sack
  b.add(new THREE.SphereGeometry(0.28, 12, 10), b.at(I, 0, 0.72, -0.15), "#7a1420");
  b.add(new THREE.SphereGeometry(0.13, 10, 8), b.at(I, 0, 1.05, -0.12), "#e8c9b0");
  b.add(new THREE.ConeGeometry(0.13, 0.3, 10), b.at(I, 0, 1.25, -0.16, -0.4), "#7a1420");
  b.add(new THREE.SphereGeometry(0.3, 10, 8), b.at(I, 0, 0.7, -0.62), "#3a2a1a");
  // four reindeer in pairs ahead
  for (const [x, z] of [
    [-0.32, 2.0],
    [0.32, 2.0],
    [-0.32, 3.25],
    [0.32, 3.25],
  ]) {
    b.add(new THREE.SphereGeometry(0.3, 10, 8), b.at(I, x, 0.55, z, 0, 0, 0, 0.75, 0.75, 1.35), dark);
    b.add(new THREE.CylinderGeometry(0.07, 0.09, 0.4, 6), b.at(I, x, 0.85, z + 0.38, 0.7), dark);
    b.add(new THREE.BoxGeometry(0.13, 0.13, 0.26), b.at(I, x, 1.02, z + 0.55), dark);
    for (const lx of [-0.1, 0.1]) for (const lz of [-0.25, 0.25]) b.add(new THREE.CylinderGeometry(0.025, 0.02, 0.45, 5), b.at(I, x + lx, 0.25, z + lz, lz > 0 ? 0.6 : -0.5), dark);
    for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(0.02, 0.22, 0.02), b.at(I, x + s * 0.06, 1.17, z + 0.46, -0.3, 0, s * 0.5), "#6a5440");
  }
  return mergeGeometries(b.solid)!;
}

function santaAt(phase: number, out: THREE.Vector3) {
  const p = phase / SANTA.duration;
  const az = Math.atan2(MOON.z, MOON.x) + 1.15 - 2.3 * p;
  // ~11–13° above the horizon from the default view: level with the moon, clear of the treetop
  return out.set(Math.cos(az) * SANTA.radius, 7.7 + 0.5 * Math.sin(Math.PI * p) + 0.15 * Math.sin(phase * 2.1), Math.sin(az) * SANTA.radius);
}

function Santa({ shared, motion }: { shared: Shared; motion: boolean }) {
  const group = useRef<THREE.Group>(null);
  const geo = useGeometry(santaGeometry);
  const N = 70;
  const trail = useMemo(() => ({ pos: new Float32Array(N * 3), age: Float32Array.from({ length: N }, (_, i) => i / N) }), []);
  const trailGeo = useRef<THREE.BufferGeometry>(null);
  const u = useMemo(() => ({ uScale: shared.uScale, uOn: { value: 0 } }), [shared]);
  const trailMat = useShader(W.trail, u, ADDITIVE);
  const nose = useMemo(() => ({ uScale: shared.uScale, uLit: { value: 1 } }), [shared]);
  const noseMat = useShader(W.glows, nose, { ...ADDITIVE, vertexColors: true });
  const a = useMemo(() => new THREE.Vector3(), []);
  const b = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const t = shared.uTime.value;
    const phase = (t - SANTA.first) % SANTA.period;
    const flying = motion && t > SANTA.first && phase < SANTA.duration;
    if (!group.current) return;
    group.current.visible = flying;
    u.uOn.value = flying ? 1 : 0;
    if (!flying) return;
    santaAt(phase, a);
    santaAt(phase + 0.05, b);
    group.current.position.copy(a);
    group.current.lookAt(b);
    for (let i = 0; i < N; i++) {
      santaAt(Math.max(0, phase - 0.04 - i * 0.03), b);
      trail.pos.set([b.x + Math.sin(i * 12.9) * 0.12, b.y + 0.25 + Math.cos(i * 7.3) * 0.12, b.z + Math.sin(i * 3.1) * 0.12], i * 3);
    }
    trailGeo.current!.attributes.position.needsUpdate = true;
  });

  return (
    <>
      <group ref={group} visible={false}>
        <mesh geometry={geo} raycast={() => null}>
          <meshStandardMaterial vertexColors roughness={0.7} emissive="#1a2440" emissiveIntensity={0.4} />
        </mesh>
        <points material={noseMat} raycast={() => null}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[new Float32Array([-0.32, 1.02, 3.72, 0, 0.5, 0.9]), 3]} />
            <bufferAttribute attach="attributes-color" args={[new Float32Array([1, 0.15, 0.1, 1, 0.75, 0.4]), 3]} />
            <bufferAttribute attach="attributes-aSize" args={[new Float32Array([0.5, 0.7]), 1]} />
            <bufferAttribute attach="attributes-aThresh" args={[new Float32Array([0, 0]), 1]} />
          </bufferGeometry>
        </points>
      </group>
      <points material={trailMat} frustumCulled={false} raycast={() => null}>
        <bufferGeometry ref={trailGeo}>
          <bufferAttribute attach="attributes-position" args={[trail.pos, 3]} />
          <bufferAttribute attach="attributes-aAge" args={[trail.age, 1]} />
        </bufferGeometry>
      </points>
    </>
  );
}

/* ───────────────────────── atmosphere ───────────────────────── */

function Fog({ shared, layers }: { shared: Shared; layers: number }) {
  const mats = [0.13, 0.42, 0.85].slice(0, layers).map((y, i) => ({ y, density: [0.34, 0.22, 0.12][i], seed: i * 17.3 }));
  return (
    <>
      {mats.map((m) => (
        <FogSheet key={m.y} shared={shared} {...m} />
      ))}
    </>
  );
}
function FogSheet({ shared, y, density, seed }: { shared: Shared; y: number; density: number; seed: number }) {
  const u = useMemo(
    () => ({ uTime: shared.uTime, uDensity: { value: density }, uSeed: { value: seed }, uColor: { value: new THREE.Color("#5b6f96") } }),
    [shared, density, seed],
  );
  const mat = useShader(W.fog, u, { transparent: true, depthWrite: false });
  return (
    <mesh position-y={y} rotation-x={-Math.PI / 2} material={mat} raycast={() => null} renderOrder={2}>
      <planeGeometry args={[104, 104]} />
    </mesh>
  );
}

function Bokeh({ shared }: { shared: Shared }) {
  const group = useRef<THREE.Group>(null);
  const data = useMemo(() => {
    const r = rng(404);
    const n = 16;
    const pos = new Float32Array(n * 3);
    const rand = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const z = -(0.7 + r() * 1.6);
      pos.set([(r() - 0.5) * 1.6 * -z, (r() - 0.5) * 2.4, z], i * 3);
      rand[i] = r();
    }
    return { pos, rand };
  }, []);
  const u = useMemo(() => ({ uTime: shared.uTime, uScale: shared.uScale }), [shared]);
  const mat = useShader(W.bokeh, u, ADDITIVE);
  useFrame(({ camera }) => {
    group.current?.position.copy(camera.position);
    group.current?.quaternion.copy(camera.quaternion);
  });
  return (
    <group ref={group}>
      <points material={mat} frustumCulled={false} renderOrder={10} raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[data.pos, 3]} />
          <bufferAttribute attach="attributes-aRand" args={[data.rand, 1]} />
        </bufferGeometry>
      </points>
    </group>
  );
}

/** The tree is a point cloud, which can't cast shadows: an invisible cone does it for it. */
function TreeShadow() {
  return (
    <mesh position={[0, 1.6, 0]} castShadow raycast={() => null}>
      <coneGeometry args={[1.2, 3.0, 24]} />
      <meshBasicMaterial colorWrite={false} depthWrite={false} />
    </mesh>
  );
}
