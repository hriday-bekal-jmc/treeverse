"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useReducedMotion } from "motion/react";
import * as THREE from "three";
import { Atmosphere, Tree, anchorByKey, scrollProgress } from "./Tree";
import { effectiveTier, useViewer } from "@/stores/viewer";
import { introSeconds, introState } from "./intro";
import { World } from "@/features/world/World";
import { WORLD } from "@/features/world/village";

export type SceneMode = "hero" | "explore";

type Props = { mode: SceneMode; active: boolean; onReady: () => void; onLost: () => void };

export default function Scene({ mode, active, onReady, onLost }: Props) {
  const motion = !useReducedMotion();
  const tier = useViewer(effectiveTier);
  const set = useViewer((s) => s.set);

  useEffect(() => {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const weak = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
    set({ tier: weak ? "low" : "high" });
  }, [set]);

  const mobile = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  const maxDpr = tier === "low" ? 1.25 : mobile ? 1.5 : 2;

  return (
    <Canvas
      frameloop={!active ? "never" : motion ? "always" : "demand"}
      dpr={[1, maxDpr]}
      camera={{ position: [0, 5.5, 15], fov: 36, near: 0.1, far: 120 }}
      gl={{ antialias: tier === "low", powerPreference: "high-performance", alpha: false }}
      shadows={tier === "high" ? "soft" : false}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          onLost();
        });
        requestAnimationFrame(onReady);
      }}
      aria-hidden
    >
      <color attach="background" args={["#01040d"]} />
      <PerformanceMonitor onDecline={() => useViewer.getState().quality === "auto" && set({ tier: "low" })} />
      <Lighting mode={mode} shadows={tier === "high"} />
      <Environment resolution={128} frames={1}>
        <Lightformer form="ring" intensity={3} color="#eaf3ff" position={[0, 5, -3]} scale={4} />
        <Lightformer form="rect" intensity={2} color="#ffd48a" position={[-5, 2, 0]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={1.8} color="#8fc3ec" position={[5, 3, 2]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
      </Environment>

      <Tree mode={mode} motion={motion} />
      <Atmosphere motion={motion} mode={mode} />
      <World mode={mode} motion={motion} low={tier === "low"} />

      {mode === "hero" ? <HeroRig motion={motion} /> : <ExploreRig motion={motion} />}

      {tier === "high" && (
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.3} intensity={0.9} radius={0.7} />
          <Vignette offset={0.22} darkness={0.75} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </Canvas>
  );
}

/** Scene lights; during the entrance they come up with the light sweep (tree starts as a dark silhouette). */
const SHADOW = new THREE.Vector3(...WORLD.shadowDir).normalize().multiplyScalar(26);

function Lighting({ mode, shadows }: { mode: SceneMode; shadows: boolean }) {
  const group = useRef<THREE.Group>(null);
  const scene = useThree((s) => s.scene);
  useFrame(() => {
    const lit = mode === "explore" ? introState(introSeconds(useViewer.getState().introAt, performance.now())).lit : 1;
    const k = 0.1 + 0.9 * lit;
    scene.environmentIntensity = 0.6 * k; // night: image lighting kept low so the snow stays blue, not daylight-white
    for (const l of group.current?.children ?? []) (l as THREE.Light).intensity = (l.userData.base as number) * k;
  });
  return (
    <group ref={group}>
      <hemisphereLight args={["#9db8ec", "#0a1424", 0.32]} userData={{ base: 0.32 }} />
      <directionalLight position={[3, 6, 4]} intensity={0.5} color="#eef4ff" userData={{ base: 0.5 }} />
      {/* moonlight: the only shadow caster; shadowed snow keeps the blue sky fill, so shadows read soft blue */}
      <directionalLight
        position={SHADOW}
        intensity={0.95}
        color="#a9c0ff"
        userData={{ base: 0.95 }}
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={18}
        shadow-camera-bottom={-18}
        shadow-camera-near={2}
        shadow-camera-far={60}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={4}
      />
      <pointLight position={[0, 1.1, 0]} intensity={4} distance={4.5} color="#cfe3ff" userData={{ base: 4 }} />
      <pointLight position={[0, 0.25, 1.4]} intensity={1.2} distance={2.5} color="#ffd59a" userData={{ base: 1.2 }} />
    </group>
  );
}

/** Landing: camera glides along a spline keyed to page scroll; pointer adds parallax. */
function HeroRig({ motion }: { motion: boolean }) {
  const { camera, size, invalidate } = useThree();
  const path = useMemo(
    () => ({
      pos: new THREE.CatmullRomCurve3(
        [
          [0, 1.9, 7.6],
          [2.5, 1.25, 3.4],
          [-3.1, 2.3, 3.9],
          [0.7, 3.5, 2.4],
          [0, 2.3, 9.5],
        ].map((v) => new THREE.Vector3(...v)),
      ),
      look: new THREE.CatmullRomCurve3(
        [
          [0, 1.55, 0],
          [0, 1.25, 0],
          [0, 1.6, 0],
          [0, 3.05, 0],
          [0, 1.6, 0],
        ].map((v) => new THREE.Vector3(...v)),
      ),
    }),
    [],
  );
  const look = useRef(new THREE.Vector3(0, 3, 0));
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const lookAt = useMemo(() => new THREE.Vector3(), []);

  // frame the tree beside the copy: right on wide screens, higher on portrait
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const { width: w, height: h } = size;
    if (w / h > 1.15) cam.setViewOffset(w, h, -w * 0.17, 0, w, h);
    else if (w / h < 0.8) cam.setViewOffset(w, h, 0, h * 0.2, w, h);
    else cam.clearViewOffset();
    return () => cam.clearViewOffset();
  }, [camera, size]);

  useEffect(() => {
    if (motion) return;
    const onScroll = () => invalidate();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [motion, invalidate]);

  useFrame((state, dt) => {
    const p = scrollProgress();
    const k = motion ? 1 - Math.exp(-dt * 2.6) : 1;
    path.look.getPoint(p, lookAt);
    path.pos.getPoint(p, tmp);
    // portrait: pull back so the whole tree fits above the copy
    if (size.width / size.height < 0.8) tmp.sub(lookAt).multiplyScalar(1.4).add(lookAt);
    if (motion) {
      tmp.x += state.pointer.x * 0.35;
      tmp.y += state.pointer.y * 0.2;
    }
    camera.position.lerp(tmp, k);
    look.current.lerp(lookAt, k);
    camera.lookAt(look.current);
  });
  return null;
}

const HOME = { pos: new THREE.Vector3(0, 1.95, 6.6), target: new THREE.Vector3(0, 1.45, 0) };
/** entrance: looking up at the treetop where the snowflake appears */
const TOP = { pos: new THREE.Vector3(0, 2.55, 3.4), target: new THREE.Vector3(0, 2.95, 0) };

/** Event viewer: damped orbit, bounded zoom, no ground penetration, fly-to on reset/focus requests. */
function ExploreRig({ motion }: { motion: boolean }) {
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const cam = useViewer((s) => s.cam);
  const fly = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; rate: number } | null>({ pos: HOME.pos.clone(), target: HOME.target.clone(), rate: 3.2 });
  const { camera, invalidate } = useThree();

  useEffect(() => {
    if (!cam) return;
    if (cam.kind === "reset") fly.current = { pos: HOME.pos.clone(), target: HOME.target.clone(), rate: cam.slow ? 1.1 : 3.2 };
    else if (cam.kind === "top") {
      // cut straight to the treetop (no fly-in), so the entrance starts framed
      camera.position.copy(TOP.pos);
      controls.current?.target.copy(TOP.target);
      controls.current?.update();
      fly.current = null;
    } else {
      const a = anchorByKey.get(cam.anchorKey);
      if (!a) return;
      const target = new THREE.Vector3(...a.position);
      const n = new THREE.Vector3(...a.normal).setY(0).normalize();
      fly.current = { target, pos: target.clone().addScaledVector(n, 1.35).add(new THREE.Vector3(0, 0.25, 0)), rate: 3.2 };
    }
    if (controls.current) controls.current.autoRotate = false;
    invalidate();
  }, [cam, invalidate, camera]);

  useFrame((_, dt) => {
    const c = controls.current;
    const f = fly.current;
    if (!c || !f) return;
    const k = motion ? 1 - Math.exp(-dt * f.rate) : 1;
    camera.position.lerp(f.pos, k);
    c.target.lerp(f.target, k);
    c.update();
    if (camera.position.distanceTo(f.pos) < 0.01 && c.target.distanceTo(f.target) < 0.01) fly.current = null;
    else invalidate();
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.07}
      rotateSpeed={0.55}
      zoomSpeed={0.7}
      minDistance={1.4}
      maxDistance={10}
      minPolarAngle={0.12 * Math.PI}
      maxPolarAngle={0.5 * Math.PI - 0.04}
      autoRotate={motion}
      autoRotateSpeed={0.35}
      onStart={() => {
        fly.current = null;
        if (controls.current) controls.current.autoRotate = false;
      }}
    />
  );
}
