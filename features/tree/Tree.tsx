"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Billboard } from "@react-three/drei";
import * as THREE from "three";
import { TREE, buildAnchors, buildBaubles, buildFoliage, buildGarland, nearestAnchor, rng } from "./geometry";
import * as S from "./shaders";
import { effectiveTier, useViewer, type LightMode } from "@/stores/viewer";

export const ANCHORS = buildAnchors();
export const anchorByKey = new Map(ANCHORS.map((a) => [a.key, a]));

const PALETTES: Record<LightMode, string[]> = {
  warm: ["#ffb347", "#ffd68a", "#ff9440", "#fff0d2"],
  festive: ["#ff3550", "#40f28c", "#ffc94a", "#5aa2ff"],
  frost: ["#bfe2ff", "#ffffff", "#86c2ff", "#d9c9ff"],
};
const BAUBLE_COLORS = ["#a3162f", "#d6a64a", "#efe3cc", "#174d3a"];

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

const ADDITIVE: Opts = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false };

type Shared = { uTime: { value: number }; uScale: { value: number }; uTwinkle: { value: number } };

export function Tree({ mode, motion }: { mode: "hero" | "explore"; motion: boolean }) {
  const tier = useViewer(effectiveTier);
  const shared = useMemo<Shared>(
    () => ({ uTime: { value: 0 }, uScale: { value: 1 }, uTwinkle: { value: 1 } }),
    [],
  );
  const group = useRef<THREE.Group>(null);

  useFrame((state, dt) => {
    if (motion) shared.uTime.value += Math.min(dt, 0.1);
    shared.uTwinkle.value = motion ? 1 : 0;
    const cam = state.camera as THREE.PerspectiveCamera;
    shared.uScale.value =
      (state.size.height * state.viewport.dpr * 0.5) / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    if (mode === "hero" && group.current) {
      const target = shared.uTime.value * 0.05 + scrollProgress() * 1.6;
      group.current.rotation.y = THREE.MathUtils.damp(group.current.rotation.y, target, 3, dt);
    }
  });

  return (
    <group ref={group}>
      <Foliage shared={shared} density={tier === "low" ? 0.55 : 1} sway={motion} />
      <Lights shared={shared} />
      <Baubles />
      <Trunk />
      <Star shared={shared} mode={mode} />
      <Presents />
      {mode === "explore" && <Picking groupRef={group} />}
    </group>
  );
}

function Foliage({ shared, density, sway }: { shared: Shared; density: number; sway: boolean }) {
  const data = useMemo(() => buildFoliage(7, density), [density]);
  const uniforms = useMemo(() => ({ ...shared, uSway: { value: sway ? 1 : 0 } }), [shared, sway]);
  const material = useShader(S.foliage, uniforms, { vertexColors: true });
  return (
    <points frustumCulled={false} material={material}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[data.colors, 3]} />
        <bufferAttribute attach="attributes-aSize" args={[data.sizes, 1]} />
        <bufferAttribute attach="attributes-aTip" args={[data.tips, 1]} />
      </bufferGeometry>
    </points>
  );
}

function Lights({ shared }: { shared: Shared }) {
  const lights = useViewer((s) => s.lights);
  const data = useMemo(() => buildGarland(), []);
  const colors = useMemo(() => {
    const pal = PALETTES[lights].map((c) => new THREE.Color(c));
    const arr = new Float32Array(data.count * 3);
    data.slots.forEach((s, i) => pal[s].toArray(arr, i * 3));
    return arr;
  }, [lights, data]);
  const uniforms = useMemo(() => ({ ...shared, uSize: { value: 0.1 }, uIntensity: { value: 1.5 } }), [shared]);
  const material = useShader(S.bulbs, uniforms, { ...ADDITIVE, vertexColors: true });
  return (
    <points frustumCulled={false} material={material}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
        <bufferAttribute key={lights} attach="attributes-color" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aPhase" args={[data.phases, 1]} />
      </bufferGeometry>
    </points>
  );
}

function Baubles() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const items = useMemo(() => buildBaubles(), []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    items.forEach((b, i) => {
      m.makeScale(b.scale, b.scale, b.scale).setPosition(...b.position);
      ref.current!.setMatrixAt(i, m);
      ref.current!.setColorAt(i, c.set(BAUBLE_COLORS[b.slot]));
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [items]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]}>
      <sphereGeometry args={[1, 32, 20]} />
      <meshPhysicalMaterial metalness={0.75} roughness={0.14} clearcoat={1} clearcoatRoughness={0.08} envMapIntensity={1.4} />
    </instancedMesh>
  );
}

function Trunk() {
  return (
    <mesh position={[0, 0.24, 0]}>
      <cylinderGeometry args={[0.07, 0.1, 0.5, 12]} />
      <meshStandardMaterial color="#3a2618" roughness={0.9} />
    </mesh>
  );
}

function starShape(outer = 0.17, inner = 0.072) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const fn = i ? s.lineTo.bind(s) : s.moveTo.bind(s);
    fn(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

/** Star power dims through the "missing star" chapter of the landing story, then returns brighter. */
function starPowerAt(p: number, t: number) {
  if (p < 0.5) return 1;
  if (p < 0.8) return 0.06 + 0.05 * Math.max(0, Math.sin(t * 13) * Math.sin(t * 3.1));
  return 1.5;
}

const STAR_GOLD = new THREE.Color("#ffd88a");

function Star({ shared, mode }: { shared: Shared; mode: "hero" | "explore" }) {
  const geo = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(starShape(), {
      depth: 0.035,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.014,
      bevelSegments: 4,
    });
    g.center();
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  const mesh = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const haloUniforms = useMemo(
    () => ({ uColor: { value: new THREE.Color("#ffc65c") }, uPower: { value: 1 }, uTime: shared.uTime }),
    [shared],
  );
  const haloMat = useShader(S.halo, haloUniforms, ADDITIVE);
  const power = useRef(1);
  useFrame((_, dt) => {
    const target = mode === "hero" ? starPowerAt(scrollProgress(), shared.uTime.value) : 1;
    power.current = THREE.MathUtils.damp(power.current, target, 6, dt);
    if (mat.current) {
      mat.current.emissiveIntensity = 0.1 + 5 * power.current;
      mat.current.color.copy(STAR_GOLD).multiplyScalar(0.08 + 0.92 * Math.min(1, power.current)); // goes dark when "missing"
    }
    haloUniforms.uPower.value = power.current;
    if (mesh.current) mesh.current.rotation.y = shared.uTime.value * 0.5;
  });
  return (
    <group position={[0, TREE.starY, 0]}>
      <mesh ref={mesh} geometry={geo}>
        <meshStandardMaterial ref={mat} color="#ffd88a" emissive="#ffb43a" metalness={0.6} roughness={0.25} toneMapped={false} />
      </mesh>
      <Billboard>
        <mesh material={haloMat}>
          <planeGeometry args={[1.6, 1.6]} />
        </mesh>
      </Billboard>
    </group>
  );
}

const PRESENTS: { p: [number, number]; s: [number, number, number]; r: number; c: string; ribbon: string }[] = [
  { p: [0.75, 0.55], s: [0.36, 0.28, 0.36], r: 0.3, c: "#8f1328", ribbon: "#e9c77b" },
  { p: [-0.65, 0.7], s: [0.3, 0.36, 0.3], r: -0.4, c: "#efe3cc", ribbon: "#a3162f" },
  { p: [0.15, 0.98], s: [0.26, 0.2, 0.26], r: 0.8, c: "#174d3a", ribbon: "#e9c77b" },
  { p: [-0.95, -0.2], s: [0.4, 0.22, 0.3], r: 0.2, c: "#d6a64a", ribbon: "#efe3cc" },
  { p: [0.95, -0.35], s: [0.24, 0.24, 0.24], r: -0.6, c: "#efe3cc", ribbon: "#174d3a" },
  { p: [-0.25, -0.95], s: [0.32, 0.26, 0.32], r: 0.5, c: "#8f1328", ribbon: "#efe3cc" },
];

function Presents() {
  return (
    <>
      {PRESENTS.map(({ p, s, r, c, ribbon }, i) => (
        <group key={i} position={[p[0], s[1] / 2, p[1]]} rotation={[0, r, 0]}>
          <mesh>
            <boxGeometry args={s} />
            <meshStandardMaterial color={c} roughness={0.55} />
          </mesh>
          <mesh>
            <boxGeometry args={[s[0] * 1.01, s[1] * 1.01, 0.045]} />
            <meshStandardMaterial color={ribbon} metalness={0.7} roughness={0.3} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.045, s[1] * 1.01, s[2] * 1.01]} />
            <meshStandardMaterial color={ribbon} metalness={0.7} roughness={0.3} />
          </mesh>
          <mesh position={[0, s[1] / 2 + 0.025, 0]} rotation={[Math.PI / 2, 0, Math.PI / 4]}>
            <torusGeometry args={[0.04, 0.014, 8, 20]} />
            <meshStandardMaterial color={ribbon} metalness={0.7} roughness={0.3} />
          </mesh>
        </group>
      ))}
    </>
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
        <meshBasicMaterial color="#f6ecd9" transparent opacity={0.7} toneMapped={false} />
      </instancedMesh>

      <mesh ref={ghost} visible={false} raycast={() => null}>
        <sphereGeometry args={[0.05, 20, 14]} />
        <meshBasicMaterial color="#ffe2a8" transparent opacity={0.35} depthWrite={false} toneMapped={false} />
      </mesh>

      {a && (
        <group ref={sel} position={a.position}>
          <mesh raycast={() => null}>
            <sphereGeometry args={[0.055, 24, 16]} />
            <meshBasicMaterial color={[2.4, 1.7, 0.7]} transparent opacity={0.85} toneMapped={false} />
          </mesh>
          <Billboard>
            <mesh raycast={() => null}>
              <ringGeometry args={[0.09, 0.105, 48]} />
              <meshBasicMaterial color={[2, 1.6, 1]} transparent opacity={0.8} toneMapped={false} />
            </mesh>
          </Billboard>
        </group>
      )}
    </>
  );
}

/* ——— atmosphere ——— */

export function Atmosphere({ motion }: { motion: boolean }) {
  const snowOn = useViewer((s) => s.snow);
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
      uZenith: { value: new THREE.Color("#020807") },
      uHorizon: { value: new THREE.Color("#0b1c17") },
      uGlow: { value: new THREE.Color("#3a2410") },
    }),
    [],
  );
  const groundU = useMemo(() => ({ uTime: time, uTwinkle: twinkle, uWarm: { value: new THREE.Color("#ff9a45") } }), [time, twinkle]);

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
      {snowOn && (
        <points key={snow.n} frustumCulled={false} material={snowMat}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[snow.pos, 3]} />
            <bufferAttribute attach="attributes-aRand" args={[snow.rand, 1]} />
          </bufferGeometry>
        </points>
      )}
    </>
  );
}
