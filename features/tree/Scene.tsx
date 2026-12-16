"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { CameraControls, CameraControlsImpl, Environment, Lightformer, PerformanceMonitor, useProgress } from "@react-three/drei";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useReducedMotion } from "motion/react";
import * as THREE from "three";
import { Atmosphere, Tree, anchorByKey, scrollProgress } from "./Tree";
import { effectiveTier, isTouch, leaderScroll, stick, useViewer } from "@/stores/viewer";
import { useGame } from "@/stores/game";
import { useSky } from "@/stores/sky";
import { introSeconds, introState } from "./intro";
import { World } from "@/features/world/World";
import { HiddenSantas } from "./HiddenSantas";
import { WORLD } from "@/features/world/village";

export type SceneMode = "hero" | "explore";

/** What the loading screen waits for. `files` = model downloads (loaded, total). */
export type Boot = { created: boolean; files: [number, number]; frame: boolean; warm: boolean; town: boolean };
export type BootEvent = Partial<Boot>;

/** revealed: the loading screen has lifted (until then the scene is drawn but nobody sees it) */
type Props = { mode: SceneMode; active: boolean; revealed: boolean; onBoot: (e: BootEvent) => void; onLost: () => void };

export default function Scene({ mode, active, revealed, onBoot, onLost }: Props) {
  const motion = !useReducedMotion();
  const tier = useViewer(effectiveTier);
  const set = useViewer((s) => s.set);
  const [software, setSoftware] = useState(false);
  const townReady = useCallback(() => onBoot({ town: true }), [onBoot]);

  useEffect(() => {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const weak = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
    if (weak) set({ tier: "low" }); // only ever downgrade: onCreated may already have found a software renderer
  }, [set]);

  const mobile = isTouch();
  const maxDpr = tier === "low" ? 1.1 : mobile ? 1.25 : 2; // phones are fill-rate bound: every pixel costs while you drag
  // when a device can't keep up, step down until it can: fewer pixels first (no rebuild), then the low tier
  // (one ~2 s shader rebuild, worth it on a device that's already crawling), then drop the town (scenery only)
  const [dprCap, setDprCap] = useState(2);
  const [noTown, setNoTown] = useState(false);
  const struggling = ({ fps }: { fps: number }) => {
    if (useViewer.getState().quality !== "auto") return; // the person picked a quality: respect it
    if (fps < 20 && tier === "high") {
      // far behind (a slideshow): skip the small steps, or it takes most of a minute to become usable
      setDprCap(1);
      set({ tier: "low" });
    } else if (dprCap > 0.75) setDprCap((c) => Math.max(0.75, Math.min(c, maxDpr) - 0.25));
    else if (tier === "high") set({ tier: "low" });
    else setNoTown(true);
  };
  const debug = useMemo(() => new URLSearchParams(window.location.search).has("debug"), []);
  const stats = useRef<HTMLPreElement>(null);

  return (
    <>
    <Canvas
      // always a steady frame loop, even with Reduce Motion on: on-demand frames made dragging and pinching lag on
      // iPhones (Safari). Reduce Motion still switches off the movement itself: entrance, sway, turntable, glides
      frameloop={active ? "always" : "never"}
      dpr={[Math.min(1, dprCap), Math.min(maxDpr, dprCap)]}
      camera={{ position: [0, 5.5, 15], fov: 36, near: 0.1, far: 120 }}
      gl={{ antialias: tier === "low", powerPreference: "high-performance", alpha: false }}
      shadows={tier === "high" && !mobile ? "soft" : false}
      onCreated={({ gl }) => {
        // no real GPU (SwiftShader / llvmpipe): everything rasterises on the CPU, so take the light path
        const ctx = gl.getContext();
        const info = ctx.getExtension("WEBGL_debug_renderer_info");
        const name = String(ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER));
        if (/swiftshader|llvmpipe|software/i.test(name)) {
          set({ tier: "low" });
          setSoftware(true); // compiling the town's lit shaders on the CPU freezes the page for half a minute
        }
        gl.domElement.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          onLost();
        });
        onBoot({ created: true });
        requestAnimationFrame(() => onBoot({ frame: true }));
      }}
      aria-hidden
    >
      <color attach="background" args={["#01040d"]} />
      {/* only once it's on screen (loading hitches aren't the device's pace); "slow" = under 35 fps, whatever the
          screen's refresh rate */}
      {revealed && <PerformanceMonitor bounds={() => [35, 55]} onDecline={struggling} />}
      {debug && <Stats out={stats} town={!software && !noTown} />}
      <Lighting mode={mode} shadows={tier === "high" && !mobile} />
      <BootReport onBoot={onBoot} composer={tier === "high"} />
      <Environment resolution={128} frames={1}>
        <Lightformer form="ring" intensity={3} color="#eaf3ff" position={[0, 5, -3]} scale={4} />
        <Lightformer form="rect" intensity={2} color="#ffd48a" position={[-5, 2, 0]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={1.8} color="#8fc3ec" position={[5, 3, 2]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
      </Environment>

      <Tree mode={mode} motion={motion} />
      {mode === "explore" && <HiddenSantas motion={motion} />}
      <Atmosphere motion={motion} mode={mode} />
      {/* the town streams in (Kenney models) without ever holding up the tree */}
      <World mode={mode} motion={motion} low={tier === "low"} town={!software && !noTown} revealed={revealed} onReady={townReady} />

      {mode === "hero" ? <HeroRig motion={motion} /> : <ExploreRig motion={motion} />}

      {tier === "high" && (
        <EffectComposer multisampling={mobile ? 0 : 4}>
          <Bloom mipmapBlur levels={mobile ? 6 : 8} luminanceThreshold={1} luminanceSmoothing={0.3} intensity={0.9} radius={0.7} />
          <Vignette offset={0.22} darkness={0.75} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </Canvas>
    {debug && (
      <pre
        ref={stats}
        className="pointer-events-none fixed bottom-24 left-2 z-50 whitespace-pre-wrap rounded-xl bg-black/75 p-2 font-mono text-[10px] leading-4 text-white"
      />
    )}
    </>
  );
}

/** `?debug` on the URL: what this device is running, for working out why one phone struggles. */
function Stats({ out, town }: { out: React.RefObject<HTMLPreElement | null>; town: boolean }) {
  const { gl, size, camera, scene, controls } = useThree();
  const frames = useRef<number[]>([]);
  // for automated checks: where things are on screen (debug pages only)
  useEffect(() => void ((window as unknown as { __tv: unknown }).__tv = { scene, camera, controls }), [scene, camera, controls]);
  // ?debug&santas=2: preview the other set of Santa spots without the server
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("santas") === "2") useGame.setState({ layout: 2 });
  }, []);
  const wrote = useRef(0);
  const gpu = useMemo(() => {
    const ctx = gl.getContext();
    const info = ctx.getExtension("WEBGL_debug_renderer_info");
    return String(ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER));
  }, [gl]);
  useFrame(() => {
    const now = performance.now();
    const f = frames.current;
    f.push(now);
    while (f.length && f[0] < now - 1000) f.shift();
    if (!out.current || now - wrote.current < 500) return;
    wrote.current = now;
    const v = useViewer.getState();
    const nav = navigator as Navigator & { deviceMemory?: number };
    out.current.textContent = [
      `gpu ${gpu}`,
      `fps ${f.length}  dpr ${gl.getPixelRatio().toFixed(2)}  ${size.width}x${size.height}`,
      `tier ${effectiveTier(v)} (quality ${v.quality})  town ${town ? "on" : "off"}`,
      `cores ${nav.hardwareConcurrency ?? "?"}  memory ${nav.deviceMemory ?? "?"} GB  touch ${isTouch()}`,
      `reduced motion ${matchMedia("(prefers-reduced-motion: reduce)").matches}`,
      `camera ${camera.position.toArray().map((n) => n.toFixed(2)).join(" ")}`,
    ].join("\n");
  });
  return null;
}

/** Tells the loading screen how the downloads are going, and pre-compiles every shader once the first frame is up,
 *  so nothing stutters after the loading screen lifts. */
function BootReport({ onBoot, composer }: { onBoot: (e: BootEvent) => void; composer: boolean }) {
  const loaded = useProgress((s) => s.loaded);
  const total = useProgress((s) => s.total);
  const { gl, scene, camera } = useThree();
  useEffect(() => onBoot({ files: [loaded, total] }), [loaded, total, onBoot]);
  useEffect(() => {
    let alive = true;
    const id = requestAnimationFrame(() => {
      // with post-processing the scene is drawn into an offscreen target, and three builds different programs for
      // that (no tone mapping, linear output): compile those, or anything first seen later (zooming in, turning
      // around) still compiles mid-interaction. compileAsync creates the programs synchronously, so the target
      // only has to be bound for the call itself.
      const rt = composer ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }) : null;
      const prev = gl.getRenderTarget();
      gl.setRenderTarget(rt);
      const done = gl.compileAsync(scene, camera);
      gl.setRenderTarget(prev);
      done
        .catch(() => {})
        .then(() => {
          rt?.dispose();
          if (alive) onBoot({ warm: true });
        });
    });
    return () => {
      alive = false;
      cancelAnimationFrame(id);
    };
  }, [gl, scene, camera, onBoot, composer]);
  return null;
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

/** Landing: the tree turns on its own (Tree.tsx); the camera eases back as you scroll; pointer adds parallax. */
const HERO = {
  near: { pos: new THREE.Vector3(0, 1.9, 7.4), look: new THREE.Vector3(0, 1.75, 0) },
  // stays inside the ring of plaza lamps, rising to show the town
  far: { pos: new THREE.Vector3(0, 3.9, 6.6), look: new THREE.Vector3(0, 1.3, 0) },
};

function HeroRig({ motion }: { motion: boolean }) {
  const { camera, size } = useThree();
  const look = useRef(HERO.near.look.clone());
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const lookAt = useMemo(() => new THREE.Vector3(), []);

  // the tree sits a little high, leaving room for the title underneath; portrait widens the lens rather than
  // backing the camera into the houses
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const { width: w, height: h } = size;
    const portrait = w / h < 0.8;
    cam.setViewOffset(w, h, 0, h * (portrait ? 0.1 : 0.08), w, h);
    cam.fov = portrait ? 52 : 36;
    cam.updateProjectionMatrix();
    return () => {
      cam.clearViewOffset();
      cam.fov = 36;
      cam.updateProjectionMatrix();
    };
  }, [camera, size]);


  useFrame((state, dt) => {
    const p = scrollProgress();
    const k = motion ? 1 - Math.exp(-dt * 2.6) : 1;
    tmp.lerpVectors(HERO.near.pos, HERO.far.pos, p);
    lookAt.lerpVectors(HERO.near.look, HERO.far.look, p);
    if (motion) {
      // scrolling the leaderboard walks the camera round the tree (up to ~80°) and lifts it a little
      tmp.applyAxisAngle(THREE.Object3D.DEFAULT_UP, leaderScroll.p * 1.4);
      tmp.y += leaderScroll.p * 0.6;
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

/** where the orbit target may roam: into any branch, and out across the town (Santas hide there too) */
const BOUNDS = new THREE.Box3(new THREE.Vector3(-40, 0.1, -40), new THREE.Vector3(40, 8, 40));
const { ACTION } = CameraControlsImpl;
const IDLE_SPIN = 6; // seconds without input before the slow turntable resumes

/**
 * Event viewer: smooth orbit + zoom toward the cursor/pinch point + pan, target kept inside the tree's volume,
 * so any branch (and whatever hides inside) can be reached. Fly-tos on reset/top/focus requests.
 */
function ExploreRig({ motion }: { motion: boolean }) {
  const controls = useRef<CameraControlsImpl>(null);
  const cam = useViewer((s) => s.cam);
  const idle = useRef(-IDLE_SPIN + 2); // start the turntable soon after the entrance settles
  const slow = useRef(false);
  const touch = useMemo(() => isTouch(), []);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    c.setBoundary(BOUNDS);
    c.boundaryFriction = 0.15;
    c.mouseButtons.left = ACTION.ROTATE;
    c.mouseButtons.right = ACTION.TRUCK;
    c.mouseButtons.middle = ACTION.DOLLY;
    c.mouseButtons.wheel = ACTION.DOLLY;
    c.touches.one = ACTION.TOUCH_ROTATE;
    c.touches.two = ACTION.TOUCH_DOLLY_TRUCK;
    c.touches.three = ACTION.TOUCH_TRUCK;
  }, []);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    // first mount: start at home without a fly-in from the Canvas default camera
    if (!cam) {
      c.setLookAt(...HOME.pos.toArray(), ...HOME.target.toArray(), false);
      return;
    }
    const go = (pos: THREE.Vector3, target: THREE.Vector3, smooth: boolean, slowly = false) => {
      slow.current = slowly;
      c.smoothTime = slowly ? 0.9 : 0.35;
      void c.setLookAt(...pos.toArray(), ...target.toArray(), smooth && motion);
    };
    if (cam.kind === "reset") go(HOME.pos, HOME.target, true, !!cam.slow);
    else if (cam.kind === "top") go(TOP.pos, TOP.target, false); // cut, so the entrance starts framed
    else {
      const a = anchorByKey.get(cam.anchorKey);
      if (!a) return;
      const target = new THREE.Vector3(...a.position);
      const n = new THREE.Vector3(...a.normal).setY(0).normalize();
      go(target.clone().addScaledVector(n, 1.35).add(new THREE.Vector3(0, 0.25, 0)), target, true);
    }
    idle.current = cam.kind === "reset" ? 0 : -1e9; // after focusing a branch, stay put until the user moves
  }, [cam, motion]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    if (stick.x || stick.y) {
      // walk: level with the ground, faster the further the stick is pushed
      const step = 2.4 * Math.min(dt, 0.05);
      void c.forward(stick.y * step, false);
      void c.truck(stick.x * step, 0, false);
      idle.current = 0;
    }
    if (!motion) return;
    idle.current += dt;
    // gentle turntable when nobody is touching it; eases in so it never jerks
    const k = Math.min(1, Math.max(0, (idle.current - IDLE_SPIN) / 3));
    // (held while the flying Santa's present is on its way to you, so it stays in view)
    if (useSky.getState().gift) idle.current = 0;
    else if (k > 0 && useViewer.getState().introAt === null) c.azimuthAngle += dt * 0.06 * k;
  });

  return (
    <CameraControls
      ref={controls}
      makeDefault
      smoothTime={0.35}
      // fingers: follow more tightly and zoom further per pinch (a pinch moves far fewer pixels than a wheel)
      draggingSmoothTime={touch ? 0.06 : 0.12}
      azimuthRotateSpeed={0.55}
      polarRotateSpeed={0.55}
      dollySpeed={touch ? 1.6 : 0.9}
      truckSpeed={1}
      dollyToCursor
      // zoom steps are a fraction of the distance to the orbit point, so they shrink as you close in. Past
      // minDistance (infinityDolly) each step pushes the orbit point along instead, by a fraction of minDistance:
      // keep that big enough that zooming in carries on at a steady pace (through the branches, to a Santa)
      // instead of crawling to a stop
      infinityDolly
      minDistance={2}
      maxDistance={30}
      minPolarAngle={0.03 * Math.PI}
      maxPolarAngle={0.5 * Math.PI - 0.02}
      // any input (drag, wheel, pinch) takes over: stop the turntable, drop the slow fly-in pace
      onControl={() => {
        idle.current = 0;
        slow.current = false;
        if (controls.current) controls.current.smoothTime = 0.35;
      }}
      onRest={() => {
        if (slow.current && controls.current) controls.current.smoothTime = 0.35;
        slow.current = false;
      }}
    />
  );
}
