"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Billboard } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  TREE,
  buildAnchors,
  buildBaubles,
  buildChain,
  buildFoliage,
  buildGarland,
  buildSnowTufts,
  nearestAnchor,
  rng,
} from "./geometry";
import { armPoint, buildFlake, seedFromText } from "./snowflake";
import * as S from "./shaders";
import { INTRO_DONE, introSeconds, introState } from "./intro";
import { effectiveTier, useViewer, type LightMode } from "@/stores/viewer";
import { adventDay, demoEvent, snowCoverage } from "@/lib/event";

export const ANCHORS = buildAnchors();
export const anchorByKey = new Map(ANCHORS.map((a) => [a.key, a]));

// Team Snowflake palette
const PALETTES: Record<LightMode, string[]> = {
  frost: ["#ffffff", "#d6ecff", "#a9d4ff", "#ffd98a"],
  gold: ["#ffd98a", "#ffc65c", "#fff0cf", "#ffb347"],
  aurora: ["#7ff5d6", "#8fb8ff", "#c59bff", "#ffffff"],
};
const BAUBLE_COLORS = ["#e9edf2", "#bfe0ff", "#f7f9fc", "#e8c27a"];
const FLAKE_COLORS = ["#ffffff", "#ffffff", "#cfe8ff", "#9fd0ff"];
const TOPPER_SEED = seedFromText("Team Snowflake");
const FINALE_SECONDS = 4;

/** Scroll progress of the page 0..1, read per frame (no React state). */
export const scrollProgress = () => {
  if (typeof window === "undefined") return 0;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
};

type Opts = Omit<THREE.ShaderMaterialParameters, "vertexShader" | "fragmentShader" | "uniforms">;

/** R3F copies the `uniforms` prop per key, which breaks shared {value} refs, so we own the material. */
function useShader(src: { vertex: string; fragment: string }, uniforms: Record<string, THREE.IUniform>, opts: Opts = {}) {
  const mat = useMemo(
    () => new THREE.ShaderMaterial({ vertexShader: src.vertex, fragmentShader: src.fragment, uniforms, ...opts }),
    // opts are static per call site
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [src, uniforms],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  return mat;
}

/** Static geometry built once per mount, disposed on unmount. */
function useGeometry<T extends THREE.BufferGeometry>(make: () => T) {
  const [g] = useState(make);
  useEffect(() => () => g.dispose(), [g]);
  return g;
}

const ADDITIVE: Opts = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false };

/** Paper-cut snowflake as merged thin boxes (arm segments) + hexagonal hub, in the XY plane, radius 1. */
function flakeGeometry(seed: number, thickness: number) {
  const f = buildFlake(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) {
    for (const g of f.segs) {
      const [x1, y1] = armPoint(g.x1, g.y1, k);
      const [x2, y2] = armPoint(g.x2, g.y2, k);
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 1e-4) continue;
      const box = new THREE.BoxGeometry(len + g.w * 0.6, g.w, thickness);
      box.rotateZ(Math.atan2(y2 - y1, x2 - x1));
      box.translate((x1 + x2) / 2, (y1 + y2) / 2, 0);
      parts.push(box);
    }
  }
  const hub = new THREE.CylinderGeometry(f.hub, f.hub, thickness, 6);
  hub.rotateX(Math.PI / 2);
  parts.push(hub);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

type Shared = {
  uTime: { value: number };
  uScale: { value: number };
  uTwinkle: { value: number };
  uFrost: { value: number };
  uCoverage: { value: number };
  /** topper presence 0 (missing) .. 1 */
  presence: { value: number };
  /** seconds since the gold sparkle burst; large = idle */
  burst: { value: number };
  /** entrance light-sweep height; lit above it (-99 = idle) */
  uLine: { value: number };
  /** entrance garland progress 0..1, top end of the wire first */
  uStrand: { value: number };
  /** entrance: 0 = topper big in front of the camera .. 1 = home on the tree */
  fly: { value: number };
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function Tree({ mode, motion }: { mode: "hero" | "explore"; motion: boolean }) {
  const tier = useViewer(effectiveTier);
  const shared = useMemo<Shared>(
    () => ({
      uTime: { value: 0 },
      uScale: { value: 1 },
      uTwinkle: { value: 1 },
      uFrost: { value: 0 },
      uCoverage: { value: 0.3 },
      presence: { value: 1 },
      burst: { value: 99 },
      uLine: { value: -99 },
      uStrand: { value: 1 },
      fly: { value: 1 },
    }),
    [],
  );
  const group = useRef<THREE.Group>(null);
  const baseCoverage = useMemo(() => snowCoverage(adventDay(new Date(), demoEvent.timezone)), []);
  const wasMissing = useRef(false);

  useFrame((state, dt) => {
    const d = Math.min(dt, 0.1);
    if (motion) shared.uTime.value += d;
    shared.uTwinkle.value = motion ? 1 : 0;
    shared.burst.value += d;
    const cam = state.camera as THREE.PerspectiveCamera;
    shared.uScale.value =
      (state.size.height * state.viewport.dpr * 0.5) / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);

    let presence = 1;
    let frost = 0;
    if (mode === "hero") {
      // story: the snowflake topper vanishes in chapter 03 and returns with a frost wave at the end
      const p = scrollProgress();
      presence = p >= 0.5 && p < 0.8 ? 0 : 1;
      frost = smooth(0.8, 0.97, p);
      if (group.current) {
        const target = shared.uTime.value * 0.05 + p * 1.6;
        group.current.rotation.y = THREE.MathUtils.damp(group.current.rotation.y, target, 3, dt);
      }
    } else {
      const at = useViewer.getState().finaleAt;
      if (at !== null) {
        const t = (performance.now() - at) / 1000;
        presence = t < 1.2 ? 0 : 1; // topper gone, then pops back as the frost wave starts down
        frost = Math.min(1, t / FINALE_SECONDS);
      }
    }
    if (presence === 0) wasMissing.current = true;
    else if (wasMissing.current) {
      wasMissing.current = false;
      if (motion) shared.burst.value = 0;
    }
    // entrance (explore only): topper flies home, then the light sweep climbs the tree
    const intro =
      mode === "explore" ? introState(introSeconds(useViewer.getState().introAt, performance.now())) : INTRO_DONE;
    if (intro === INTRO_DONE && mode === "explore" && useViewer.getState().introAt !== null && useViewer.getState().introAt !== Infinity)
      useViewer.getState().set({ introAt: null });
    if (shared.fly.value < 1 && intro.fly >= 1 && motion) shared.burst.value = 0; // gold sparkles as it lands
    shared.fly.value = intro.fly;
    shared.uLine.value = intro.line;
    shared.uStrand.value = intro.strand;
    shared.presence.value = presence;
    shared.uFrost.value = motion ? frost : frost > 0 ? 1 : 0;
    shared.uCoverage.value = Math.max(baseCoverage, frost);
  });

  return (
    <group ref={group}>
      <Foliage shared={shared} density={tier === "low" ? 0.55 : 1} sway={motion} />
      <Lights shared={shared} />
      <Chain />
      <Baubles />
      <PaperFlakes motion={motion} />
      <Trunk />
      <Skirt />
      <Topper shared={shared} />
      <Sparkles shared={shared} />
      <Presents />
      <Snowman motion={motion} interactive={mode === "explore"} />
      <TeamCard />
      {mode === "explore" && <Picking groupRef={group} />}
    </group>
  );
}

function Foliage({ shared, density, sway }: { shared: Shared; density: number; sway: boolean }) {
  const data = useMemo(() => buildFoliage(7, density), [density]);
  const tufts = useMemo(() => buildSnowTufts(data.sites), [data]);
  const uniforms = useMemo(() => ({ ...shared, uSway: { value: sway ? 1 : 0 } }), [shared, sway]);
  const material = useShader(S.foliage, uniforms, { vertexColors: true });
  const tuftMat = useShader(S.tufts, shared);
  return (
    <>
      <points frustumCulled={false} material={material}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[data.colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[data.sizes, 1]} />
          <bufferAttribute attach="attributes-aTip" args={[data.tips, 1]} />
        </bufferGeometry>
      </points>
      <points frustumCulled={false} material={tuftMat}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[tufts.positions, 3]} />
          <bufferAttribute attach="attributes-aOrder" args={[tufts.order, 1]} />
          <bufferAttribute attach="attributes-aSize" args={[tufts.sizes, 1]} />
        </bufferGeometry>
      </points>
    </>
  );
}

function Lights({ shared }: { shared: Shared }) {
  const lights = useViewer((s) => s.lights);
  const data = useMemo(() => buildGarland(11, 320, 5.5), []);
  const strand = useMemo(() => Float32Array.from({ length: data.count }, (_, i) => i / (data.count - 1)), [data]);
  const colors = useMemo(() => {
    const pal = (PALETTES[lights] ?? PALETTES.frost).map((c) => new THREE.Color(c));
    const arr = new Float32Array(data.count * 3);
    data.slots.forEach((s, i) => pal[s].toArray(arr, i * 3));
    return arr;
  }, [lights, data]);
  const uniforms = useMemo(() => ({ ...shared, uSize: { value: 0.08 }, uIntensity: { value: 1.2 } }), [shared]);
  const material = useShader(S.bulbs, uniforms, { ...ADDITIVE, vertexColors: true });
  return (
    <points frustumCulled={false} material={material}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
        <bufferAttribute key={lights} attach="attributes-color" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aPhase" args={[data.phases, 1]} />
        <bufferAttribute attach="attributes-aStrand" args={[strand, 1]} />
      </bufferGeometry>
    </points>
  );
}

/** White paper-chain garland: elongated rings along a scalloped spiral, alternate links twisted 90°. */
function Chain() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const links = useMemo(() => buildChain(), []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const twist = new THREE.Quaternion();
    const x = new THREE.Vector3(1, 0, 0);
    const t = new THREE.Vector3();
    const scale = new THREE.Vector3(1.5, 1, 1);
    links.forEach((l, i) => {
      t.set(...l.tangent);
      q.setFromUnitVectors(x, t);
      twist.setFromAxisAngle(x, l.twist);
      q.multiply(twist);
      m.compose(new THREE.Vector3(...l.position), q, scale);
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [links]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, links.length]} raycast={() => null}>
      <torusGeometry args={[0.02, 0.0055, 6, 18]} />
      <meshStandardMaterial color="#f6f9ff" roughness={0.85} emissive="#cfe2ff" emissiveIntensity={0.06} />
    </instancedMesh>
  );
}

function Baubles() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const items = useMemo(() => buildBaubles(23, 38), []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    items.forEach((b, i) => {
      const s = b.scale * 0.9;
      m.makeScale(s, s, s).setPosition(...b.position);
      ref.current!.setMatrixAt(i, m);
      ref.current!.setColorAt(i, c.set(BAUBLE_COLORS[b.slot]));
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [items]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} raycast={() => null}>
      <sphereGeometry args={[1, 32, 20]} />
      <meshPhysicalMaterial metalness={0.4} roughness={0.24} clearcoat={1} clearcoatRoughness={0.06} envMapIntensity={2.2} sheen={0.6} sheenColor="#dbeeff" />
    </instancedMesh>
  );
}

/** Paper snowflake ornaments, 5 unique cut patterns, slowly turning on their threads. */
function PaperFlakes({ motion }: { motion: boolean }) {
  const PATTERNS = 5;
  const geos = useGeometry(
    () => mergeGeometries(Array.from({ length: PATTERNS }, (_, i) => flakeGeometry(1000 + i * 7919, 0.03)), true)!,
  );
  const parts = useMemo(() => {
    const items = buildBaubles(57, 30).map((b, i) => {
      const [x, y, z] = b.position;
      const k = 1.08;
      return { pos: [x * k, y - 0.02, z * k] as const, face: Math.atan2(x, z), scale: 0.06 + b.scale * 0.55, pattern: i % PATTERNS, slot: b.slot, phase: i * 1.7 };
    });
    // one sub-geometry per pattern so each pattern instances separately
    return Array.from({ length: PATTERNS }, (_, p) => ({
      geometry: subGeometry(geos, p),
      items: items.filter((it) => it.pattern === p),
    }));
  }, [geos]);
  return (
    <>
      {parts.map((p, i) => (
        <FlakeInstances key={i} geometry={p.geometry} items={p.items} motion={motion} />
      ))}
    </>
  );
}

function subGeometry(merged: THREE.BufferGeometry, group: number) {
  const g = merged.groups[group];
  const out = merged.clone();
  out.clearGroups();
  out.setDrawRange(g.start, g.count);
  return out;
}

function FlakeInstances({
  geometry,
  items,
  motion,
}: {
  geometry: THREE.BufferGeometry;
  items: { pos: readonly [number, number, number]; face: number; scale: number; slot: number; phase: number }[];
  motion: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const tmp = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useLayoutEffect(() => {
    const c = new THREE.Color();
    items.forEach((it, i) => ref.current!.setColorAt(i, c.set(FLAKE_COLORS[it.slot])));
  }, [items]);
  useFrame((state) => {
    const t = motion ? state.clock.elapsedTime : 0;
    items.forEach((it, i) => {
      tmp.position.set(...it.pos);
      tmp.rotation.set(0.12, it.face + Math.sin(t * 0.5 + it.phase) * 0.45, 0);
      tmp.scale.setScalar(it.scale);
      tmp.updateMatrix();
      ref.current!.setMatrixAt(i, tmp.matrix);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[geometry, undefined, items.length]} raycast={() => null}>
      <meshStandardMaterial roughness={0.8} emissive="#bcd6ff" emissiveIntensity={0.12} side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

function Trunk() {
  return (
    <mesh position={[0, 0.2, 0]} raycast={() => null}>
      <cylinderGeometry args={[0.06, 0.09, 0.42, 12]} />
      <meshStandardMaterial color="#3a2a20" roughness={0.9} />
    </mesh>
  );
}

/** Cotton-wool tree skirt: wavy-rimmed, lumpy mound. */
function Skirt() {
  const geo = useGeometry(() => {
    const g = new THREE.RingGeometry(0.05, 1.25, 96, 12);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const r = Math.hypot(x, y);
      const a = Math.atan2(y, x);
      const u = r / 1.25;
      const wob = 1 + u * (0.07 * Math.sin(5 * a + 1) + 0.04 * Math.sin(11 * a + 2));
      const lump = 0.022 * (Math.sin(x * 13) * Math.cos(y * 11) + Math.sin((x + y) * 7)) * u;
      p.setXYZ(i, x * wob, y * wob, 0.11 * (1 - Math.pow(u, 1.5)) + lump + 0.012);
    }
    g.rotateX(-Math.PI / 2);
    g.computeVertexNormals();
    return g;
  });
  return (
    <mesh geometry={geo} raycast={() => null}>
      <meshStandardMaterial color="#f3f7ff" roughness={1} emissive="#9fbfe8" emissiveIntensity={0.05} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Two crossed paper snowflakes with a gold gem, as on the real tree. Vanishes in the mystery, returns at the finale. */
const UPRIGHT = new THREE.Quaternion();

function Topper({ shared }: { shared: Shared }) {
  const geo = useGeometry(() => flakeGeometry(TOPPER_SEED, 0.035));
  const group = useRef<THREE.Group>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const haloUniforms = useMemo(
    () => ({ uColor: { value: new THREE.Color("#e3eeff") }, uPower: { value: 1 }, uTime: shared.uTime }),
    [shared],
  );
  const haloMat = useShader(S.halo, haloUniforms, ADDITIVE);
  const ringUniforms = useMemo(() => ({ uAge: shared.burst }), [shared]);
  const ringMat = useShader(S.ring, ringUniforms, ADDITIVE);
  const shown = useRef(1);
  const rig = useRef<THREE.Group>(null);
  const spin = useRef({ roll: 0, yaw: 0 });
  const home = useMemo(() => new THREE.Vector3(0, TREE.starY, 0), []);
  const start = useMemo(() => new THREE.Vector3(), []);
  useFrame((state, dt) => {
    shown.current = THREE.MathUtils.damp(shown.current, shared.presence.value, 5, dt);
    const s = shown.current;
    const fly = shared.fly.value;
    const moving = shared.uTwinkle.value > 0;

    // entrance: start in front of the camera at ~40% of the short side (closer shows the low-poly cut edges)
    if (rig.current) {
      if (fly < 1) {
        const cam = state.camera as THREE.PerspectiveCamera;
        const diameter = 0.27 * 2 * 1.05;
        const fit = 0.4 * 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * Math.min(1, cam.aspect);
        cam.getWorldDirection(start).multiplyScalar(diameter / fit).add(cam.position);
        rig.current.parent!.worldToLocal(start);
        rig.current.position.lerpVectors(start, home, fly);
        rig.current.position.y += Math.sin(Math.PI * fly) * 0.35; // gentle arc on the way back
        rig.current.quaternion.copy(cam.quaternion).slerp(UPRIGHT, fly); // faces you, then settles upright
        // fast spin that slows as it travels; 6-fold symmetry lets us ease the leftover to a whole sixth
        spin.current.roll += dt * (0.25 + 3.4 * (1 - fly) ** 2);
        const sixth = Math.PI / 3;
        const rest = spin.current.roll % sixth;
        rig.current.rotateZ(spin.current.roll - rest * THREE.MathUtils.smoothstep(fly, 0.7, 1));
      } else {
        rig.current.position.copy(home);
        rig.current.quaternion.identity();
        spin.current.roll = 0;
      }
    }
    if (moving) spin.current.yaw += dt * 0.4 * fly; // idle turn fades in after landing
    // placed: a soft damped "breath" (starts at 1, swells ~8%, settles) — burst age = time since landing
    const age = shared.burst.value;
    const settle = 1 + 0.1 * Math.exp(-age * 2.6) * Math.sin(age * 6.5);
    if (group.current) {
      group.current.visible = s > 0.01;
      group.current.scale.setScalar(s * settle);
      group.current.rotation.y = Math.PI / 4 + spin.current.yaw + (1 - s) * 4; // spins in as it returns
    }
    const near = 0.8 + 0.2 * fly; // close to the lens: a bit dimmer, so bloom doesn't white out the screen
    if (mat.current) mat.current.emissiveIntensity = (0.4 + 0.9 * s) * near;
    haloUniforms.uPower.value = s * 0.8 * fly * fly + 0.45 * Math.exp(-age * 2.2); // halo flares as it lands
  });
  return (
    <group ref={rig} position={[0, TREE.starY, 0]}>
      <group ref={group}>
        <group scale={0.27}>
          <mesh geometry={geo} raycast={() => null}>
            <meshStandardMaterial ref={mat} color="#ffffff" emissive="#dbe9ff" roughness={0.6} toneMapped={false} />
          </mesh>
          <mesh geometry={geo} rotation-y={Math.PI / 2} raycast={() => null}>
            <meshStandardMaterial color="#ffffff" emissive="#dbe9ff" emissiveIntensity={0.9} roughness={0.6} toneMapped={false} />
          </mesh>
        </group>
        <mesh raycast={() => null}>
          <octahedronGeometry args={[0.045, 0]} />
          <meshStandardMaterial color="#e8c27a" metalness={1} roughness={0.2} emissive="#ffbf5e" emissiveIntensity={0.6} />
        </mesh>
      </group>
      <Billboard>
        <mesh material={haloMat} raycast={() => null}>
          <planeGeometry args={[1.5, 1.5]} />
        </mesh>
        <mesh material={ringMat} raycast={() => null}>
          <planeGeometry args={[2.6, 2.6]} />
        </mesh>
      </Billboard>
    </group>
  );
}

/** Gold sparkle shower from the topper when it returns. */
function Sparkles({ shared }: { shared: Shared }) {
  const data = useMemo(() => {
    const r = rng(77);
    const n = 180;
    const dir = new Float32Array(n * 3);
    const rand = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const up = 0.2 + r() * 0.9;
      dir.set([Math.cos(a) * (1 - up * 0.5), up, Math.sin(a) * (1 - up * 0.5)], i * 3);
      rand[i] = r();
    }
    return { dir, rand, pos: new Float32Array(n * 3) };
  }, []);
  const uniforms = useMemo(
    () => ({ uAge: shared.burst, uScale: shared.uScale, uOrigin: { value: new THREE.Vector3(0, TREE.starY, 0) } }),
    [shared],
  );
  const mat = useShader(S.sparkles, uniforms, ADDITIVE);
  return (
    <points frustumCulled={false} material={mat} raycast={() => null}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.pos, 3]} />
        <bufferAttribute attach="attributes-aDir" args={[data.dir, 3]} />
        <bufferAttribute attach="attributes-aRand" args={[data.rand, 1]} />
      </bufferGeometry>
    </points>
  );
}

const PRESENTS: { p: [number, number]; s: [number, number, number]; r: number; c: string; ribbon: string }[] = [
  { p: [0.72, 0.5], s: [0.32, 0.26, 0.32], r: 0.3, c: "#f4f7fb", ribbon: "#8fc3ec" },
  { p: [-0.62, 0.66], s: [0.28, 0.34, 0.28], r: -0.4, c: "#bfe0ff", ribbon: "#e8c27a" },
  { p: [0.12, 0.92], s: [0.24, 0.19, 0.24], r: 0.8, c: "#1d3557", ribbon: "#e8c27a" },
  { p: [-0.9, -0.2], s: [0.36, 0.2, 0.28], r: 0.2, c: "#d8dde5", ribbon: "#ffffff" },
  { p: [0.9, -0.35], s: [0.22, 0.22, 0.22], r: -0.6, c: "#e8c27a", ribbon: "#ffffff" },
  { p: [-0.25, -0.9], s: [0.3, 0.24, 0.3], r: 0.5, c: "#8fc3ec", ribbon: "#f4f7fb" },
];

function Presents() {
  return (
    <>
      {PRESENTS.map(({ p, s, r, c, ribbon }, i) => (
        <group key={i} position={[p[0], s[1] / 2 + 0.03, p[1]]} rotation={[0, r, 0]}>
          <mesh raycast={() => null}>
            <boxGeometry args={s} />
            <meshStandardMaterial color={c} roughness={0.55} />
          </mesh>
          <mesh raycast={() => null}>
            <boxGeometry args={[s[0] * 1.01, s[1] * 1.01, 0.04]} />
            <meshStandardMaterial color={ribbon} metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh raycast={() => null}>
            <boxGeometry args={[0.04, s[1] * 1.01, s[2] * 1.01]} />
            <meshStandardMaterial color={ribbon} metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position={[0, s[1] / 2 + 0.025, 0]} rotation={[Math.PI / 2, 0, Math.PI / 4]} raycast={() => null}>
            <torusGeometry args={[0.038, 0.013, 8, 20]} />
            <meshStandardMaterial color={ribbon} metalness={0.6} roughness={0.3} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/** Team mascot. Tap to make it hop (viewer only). */
function Snowman({ motion, interactive }: { motion: boolean; interactive: boolean }) {
  const body = useRef<THREE.Group>(null);
  const hopAt = useRef(-10);
  const clock = useThree((st) => st.clock);
  useFrame((state) => {
    if (!body.current) return;
    const t = state.clock.elapsedTime;
    const h = t - hopAt.current;
    body.current.position.y = h < 0.6 ? Math.sin((h / 0.6) * Math.PI) * 0.18 : 0;
    body.current.rotation.z = motion ? Math.sin(t * 1.3) * 0.03 : 0;
  });
  const snow = <meshStandardMaterial color="#f7faff" roughness={0.95} emissive="#b8d2f2" emissiveIntensity={0.06} />;
  const coal = <meshStandardMaterial color="#14161c" roughness={0.6} />;
  return (
    <group position={[1.2, 0, 0.68]} rotation-y={-0.55}>
      <group
        ref={body}
        onClick={
          interactive
            ? (e) => {
                e.stopPropagation();
                hopAt.current = clock.elapsedTime;
              }
            : undefined
        }
      >
        <mesh position={[0, 0.19, 0]}>
          <sphereGeometry args={[0.2, 32, 20]} />
          {snow}
        </mesh>
        <mesh position={[0, 0.48, 0]}>
          <sphereGeometry args={[0.14, 32, 20]} />
          {snow}
        </mesh>
        <mesh position={[0, 0.7, 0]}>
          <sphereGeometry args={[0.1, 32, 20]} />
          {snow}
        </mesh>
        {[-0.035, 0.035].map((x) => (
          <mesh key={x} position={[x, 0.73, 0.088]}>
            <sphereGeometry args={[0.012, 10, 8]} />
            {coal}
          </mesh>
        ))}
        <mesh position={[0, 0.7, 0.13]} rotation-x={Math.PI / 2}>
          <coneGeometry args={[0.016, 0.09, 12]} />
          <meshStandardMaterial color="#ff8a2a" roughness={0.6} />
        </mesh>
        {[0.42, 0.5, 0.58].map((y) => (
          <mesh key={y} position={[0, y, Math.sqrt(0.14 ** 2 - (y - 0.48) ** 2) - 0.004]}>
            <sphereGeometry args={[0.013, 10, 8]} />
            {coal}
          </mesh>
        ))}
        <mesh position={[0, 0.61, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.095, 0.025, 10, 28]} />
          <meshStandardMaterial color="#8fc3ec" roughness={0.9} />
        </mesh>
        <mesh position={[0.05, 0.56, 0.08]} rotation={[0.2, 0, -0.25]}>
          <boxGeometry args={[0.045, 0.12, 0.02]} />
          <meshStandardMaterial color="#8fc3ec" roughness={0.9} />
        </mesh>
        <mesh position={[0, 0.81, 0]}>
          <cylinderGeometry args={[0.075, 0.095, 0.08, 24]} />
          <meshStandardMaterial color="#e8c27a" roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.87, 0]}>
          <sphereGeometry args={[0.03, 14, 10]} />
          <meshStandardMaterial color="#ffffff" roughness={1} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.2, 0.52, 0]} rotation-z={s * -0.9}>
            <cylinderGeometry args={[0.008, 0.01, 0.2, 6]} />
            <meshStandardMaterial color="#4a3628" roughness={1} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Folded paper tent card, like the one beside the real tree. */
function TeamCard() {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 320;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fbfcff";
    g.fillRect(0, 0, 512, 320);
    g.fillStyle = "#1c2433";
    g.textAlign = "center";
    g.font = '700 64px "Hiragino Maru Gothic ProN", "Yu Gothic", "Meiryo", sans-serif';
    g.fillText("チーム・", 256, 130);
    g.fillText("スノーフレーク", 256, 220);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <group position={[-0.5, 0.0, 1.22]} rotation-y={0.35}>
      {[1, -1].map((s) => (
        <mesh key={s} position={[0, 0.085, s * 0.035]} rotation-x={s * -0.38} raycast={() => null}>
          <planeGeometry args={[0.3, 0.19]} />
          <meshStandardMaterial map={s === 1 ? tex : undefined} color="#ffffff" roughness={0.9} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/** Invisible cone proxy (spec §6.2 placement_proxy): hover ghost + tap-to-select nearest anchor. */
function Picking({ groupRef }: { groupRef: React.RefObject<THREE.Group | null> }) {
  const selected = useViewer((s) => s.selected);
  const showAnchors = useViewer((s) => s.showAnchors);
  const ghost = useRef<THREE.Mesh>(null);
  const sel = useRef<THREE.Group>(null);
  const markers = useRef<THREE.InstancedMesh>(null);
  const local = useMemo(() => new THREE.Vector3(), []);
  const h = TREE.height - TREE.foliageBase;

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    ANCHORS.forEach((a, i) => markers.current!.setMatrixAt(i, m.makeTranslation(...a.position)));
    markers.current!.instanceMatrix.needsUpdate = true;
  }, []);

  const toAnchor = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    local.copy(e.point);
    groupRef.current?.worldToLocal(local);
    return nearestAnchor(ANCHORS, [local.x, local.y, local.z]);
  };

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (sel.current) sel.current.scale.setScalar(1 + Math.sin(t * 3) * 0.08);
  });

  const a = selected ? anchorByKey.get(selected) : null;

  return (
    <>
      <mesh
        position={[0, TREE.foliageBase + h / 2, 0]}
        onPointerMove={(e) => {
          e.stopPropagation();
          const hit = toAnchor(e);
          if (hit && ghost.current) {
            ghost.current.visible = true;
            ghost.current.position.set(...hit.position);
          }
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          if (ghost.current) ghost.current.visible = false;
          document.body.style.cursor = "";
        }}
        onClick={(e) => {
          if (e.delta > 6) return; // drag, not tap
          e.stopPropagation();
          const hit = toAnchor(e);
          if (hit) useViewer.getState().set({ selected: hit.key });
        }}
      >
        <coneGeometry args={[TREE.radius * 1.04, h, 32, 1, true]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} side={THREE.DoubleSide} />
      </mesh>

      <instancedMesh ref={markers} args={[undefined, undefined, ANCHORS.length]} visible={showAnchors} raycast={() => null}>
        <sphereGeometry args={[0.016, 8, 6]} />
        <meshBasicMaterial color="#eaf4ff" transparent opacity={0.75} toneMapped={false} />
      </instancedMesh>

      <mesh ref={ghost} visible={false} raycast={() => null}>
        <sphereGeometry args={[0.05, 20, 14]} />
        <meshBasicMaterial color="#d8ecff" transparent opacity={0.35} depthWrite={false} toneMapped={false} />
      </mesh>

      {a && (
        <group ref={sel} position={a.position}>
          <mesh raycast={() => null}>
            <sphereGeometry args={[0.055, 24, 16]} />
            <meshBasicMaterial color={[1.6, 2.0, 2.6]} transparent opacity={0.85} toneMapped={false} />
          </mesh>
          <Billboard>
            <mesh raycast={() => null}>
              <ringGeometry args={[0.09, 0.105, 48]} />
              <meshBasicMaterial color={[2.2, 1.8, 1.0]} transparent opacity={0.8} toneMapped={false} />
            </mesh>
          </Billboard>
        </group>
      )}
    </>
  );
}

/* ——— atmosphere ——— */

const GLOBE = { center: new THREE.Vector3(0, 1.5, 0), radius: 2.2 };

export function Atmosphere({ motion, mode }: { motion: boolean; mode: "hero" | "explore" }) {
  const snowOn = useViewer((s) => s.snow);
  const globe = useViewer((s) => s.globe) && mode === "explore";
  const tier = useViewer(effectiveTier);
  const time = useMemo(() => ({ value: 0 }), []);
  const scale = useMemo(() => ({ value: 1 }), []);
  const twinkle = useMemo(() => ({ value: 1 }), []);
  useFrame((state, dt) => {
    if (motion) time.value += Math.min(dt, 0.1);
    twinkle.value = motion ? 1 : 0;
    const cam = state.camera as THREE.PerspectiveCamera;
    scale.value = (state.size.height * state.viewport.dpr * 0.5) / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
  });

  const skyU = useMemo(
    () => ({
      uZenith: { value: new THREE.Color("#01040d") },
      uHorizon: { value: new THREE.Color("#0a1830") },
      uGlow: { value: new THREE.Color("#1c3b6b") },
    }),
    [],
  );
  const groundU = useMemo(() => ({ uTime: time, uTwinkle: twinkle, uWarm: { value: new THREE.Color("#a8ccff") } }), [time, twinkle]);
  const starsU = useMemo(() => ({ uTime: time, uTwinkle: twinkle }), [time, twinkle]);
  const snowU = useMemo(() => ({ uTime: time, uScale: scale, uHeight: { value: 7 } }), [time, scale]);
  const skyMat = useShader(S.sky, skyU, { side: THREE.BackSide, depthWrite: false });
  const groundMat = useShader(S.ground, groundU, { transparent: true, depthWrite: false });
  const starsMat = useShader(S.stars, starsU, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const snowMat = useShader(S.snow, snowU, { transparent: true, depthWrite: false });

  const starField = useMemo(() => {
    const r = rng(5);
    const n = 1400;
    const pos = new Float32Array(n * 3);
    const rand = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = r() * Math.PI * 2;
      const v = 0.04 + r() * 0.96;
      const s = Math.sqrt(1 - v * v);
      pos.set([Math.cos(u) * s * 45, v * 45, Math.sin(u) * s * 45], i * 3);
      rand[i] = r();
    }
    return { pos, rand };
  }, []);

  const snow = useMemo(() => {
    const r = rng(9);
    const n = tier === "low" ? 500 : 1600;
    const pos = new Float32Array(n * 3);
    const rand = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const rr = 0.4 + Math.sqrt(r()) * 7;
      pos.set([Math.cos(a) * rr, r() * 7, Math.sin(a) * rr], i * 3);
      rand[i] = r();
    }
    return { pos, rand, n };
  }, [tier]);

  return (
    <>
      <mesh scale={60} raycast={() => null} material={skyMat} renderOrder={-1}>
        <sphereGeometry args={[1, 32, 16]} />
      </mesh>
      <points frustumCulled={false} material={starsMat}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[starField.pos, 3]} />
          <bufferAttribute attach="attributes-aRand" args={[starField.rand, 1]} />
        </bufferGeometry>
      </points>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} material={groundMat}>
        <circleGeometry args={[10, 64]} />
      </mesh>
      {globe ? (
        <SnowGlobe time={time} scale={scale} motion={motion} />
      ) : (
        snowOn && (
          <points key={snow.n} frustumCulled={false} material={snowMat}>
            <bufferGeometry>
              <bufferAttribute attach="attributes-position" args={[snow.pos, 3]} />
              <bufferAttribute attach="attributes-aRand" args={[snow.rand, 1]} />
            </bufferGeometry>
          </points>
        )
      )}
    </>
  );
}

/** Glass dome on a gold base; snow inside swirls when the phone is shaken (or Shake is pressed). */
function SnowGlobe({ time, scale, motion }: { time: { value: number }; scale: { value: number }; motion: boolean }) {
  const glassMat = useShader(S.glass, useMemo(() => ({}), []), { transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const u = useMemo(
    () => ({
      uTime: time,
      uScale: scale,
      uAngle: { value: 0 },
      uLift: { value: 0 },
      uRadius: { value: GLOBE.radius },
      uCenter: { value: GLOBE.center },
    }),
    [time, scale],
  );
  const snowMat = useShader(S.globeSnow, u, { transparent: true, depthWrite: false });
  const flakes = useMemo(() => {
    const r = rng(13);
    const n = 1400;
    const pos = new Float32Array(n * 3);
    const rand = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      // uniform in a ball
      let x, y, z;
      do {
        x = r() * 2 - 1;
        y = r() * 2 - 1;
        z = r() * 2 - 1;
      } while (x * x + y * y + z * z > 1);
      pos.set([x * GLOBE.radius, y * GLOBE.radius, z * GLOBE.radius], i * 3);
      rand[i] = r();
    }
    return { pos, rand };
  }, []);
  useFrame((_, dt) => {
    if (!motion) return;
    const since = (performance.now() - useViewer.getState().shakeAt) / 1000;
    const strength = since >= 0 ? Math.exp(-since * 0.7) * 3 : 0;
    u.uAngle.value += (0.05 + strength * 2.2) * Math.min(dt, 0.1);
    u.uLift.value += strength * 0.9 * Math.min(dt, 0.1);
  });
  const baseTop = 0;
  const baseR = Math.sqrt(GLOBE.radius ** 2 - GLOBE.center.y ** 2) + 0.08;
  return (
    <>
      <mesh position={GLOBE.center} material={glassMat} raycast={() => null} renderOrder={2}>
        <sphereGeometry args={[GLOBE.radius, 64, 40]} />
      </mesh>
      <points frustumCulled={false} material={snowMat} raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[flakes.pos, 3]} />
          <bufferAttribute attach="attributes-aRand" args={[flakes.rand, 1]} />
        </bufferGeometry>
      </points>
      <mesh position={[0, baseTop - 0.22, 0]} raycast={() => null}>
        <cylinderGeometry args={[baseR, baseR + 0.25, 0.44, 64]} />
        <meshStandardMaterial color="#0e1a2e" metalness={0.3} roughness={0.5} />
      </mesh>
      <mesh position={[0, baseTop - 0.02, 0]} rotation-x={Math.PI / 2} raycast={() => null}>
        <torusGeometry args={[baseR, 0.03, 12, 96]} />
        <meshStandardMaterial color="#e8c27a" metalness={1} roughness={0.25} />
      </mesh>
    </>
  );
}
