"use client";

// The world around the tree: drifted snow with glitter and footprints, a North Pole town of streets, shops,
// Santa's workshop and a reindeer paddock that gets busier through Advent (peak 15–18 Dec), chimney smoke,
// elves, reindeer, polar bears, Santa's flyover, low fog and close-up bokeh flakes.
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ADDITIVE, useGeometry, useShader } from "@/features/tree/Tree";
import { introSeconds, introState } from "@/features/tree/intro";
import { rng } from "@/features/tree/geometry";
import { isTouch, useViewer } from "@/stores/viewer";
import { GIFT_FALL, catchSanta, openGift, useSky } from "@/stores/sky";
import { sound } from "@/lib/sound";
import { useT } from "@/lib/i18n";
import { adventDay, demoEvent } from "@/lib/event";
import * as W from "./shaders";
import { KitBuilder, buildOnce, useKit, type KitName } from "./kit";
import {
  CAROL,
  PADDOCK,
  POND,
  STREETS,
  WORLD,
  activity,
  buildFootprints,
  buildVillage,
  elfCount,
  faceCenter,
  groundHeight,
  meshHeight,
  pathMask,
  streetAt,
  villagerCount,
  type Hut,
  type Stall,
  type Street,
  type Village,
} from "./village";

let VILLAGE: Village | null = null; // same deterministic town for every canvas
const MOON = new THREE.Vector3(...WORLD.moonDir).normalize();
const SNOW = "#f3f7fd";
const BULBS = ["#ffd59a", "#ff6b6b", "#8fd3ff", "#9df0b0", "#e8c27a"];

type U = { value: number };
type Shared = { uTime: U; uScale: U; uLit: U; uVillage: U; uWave: U };

export function World({ mode, motion, low, town, revealed, onReady }: { mode: "hero" | "explore"; motion: boolean; low: boolean; town: boolean; revealed: boolean; onReady: () => void }) {
  const village = useMemo(() => (VILLAGE ??= buildVillage()), []);
  const act = useMemo(() => activity(adventDay(new Date(), demoEvent.timezone)), []);
  const shared = useMemo<Shared>(
    () => ({ uTime: { value: 0 }, uScale: { value: 1 }, uLit: { value: 1 }, uVillage: { value: 0.25 + 0.75 * act }, uWave: { value: 0 } }),
    [act],
  );
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    if (!town) onReady();
  }, [town, onReady]);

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
    // the town's light show runs while the flying Santa's present falls
    const gift = useSky.getState().gift;
    const age = gift ? (performance.now() - gift.at) / 1000 : 0;
    shared.uWave.value = gift && age < GIFT_FALL ? Math.max(age, 0.001) : 0;
  });

  return (
    <>
      <Ground shared={shared} />
      <Footprints shared={shared} />
      <Pond village={village} />
      <Bears village={village} motion={motion} />
      {/* the Kenney town loads behind the loading screen (Stage); it reports ready once its shaders are compiled */}
      {town && <Optional onFail={onReady}>
          <Suspense fallback={null}>
            <FadeIn shared={shared} target={0.25 + 0.75 * act} motion={motion} revealed={revealed} onReady={onReady}>
              <Town village={village} shared={shared} low={low} />
              <Pines village={village} low={low} />
              <Villagers village={village} count={villagerCount(act, low)} motion={motion} />
              <Elves village={village} count={elfCount(act, low)} motion={motion} />
              <Reindeer village={village} motion={motion} />
              <ToyTrain motion={motion} mode={mode} />
            </FadeIn>
          </Suspense>
      </Optional>}
      <Santa shared={shared} motion={motion} catchable={mode === "explore"} />
      {mode === "explore" && <Gift />}
      <Fog shared={shared} layers={low ? 1 : 3} />
      {motion && !low && <Bokeh shared={shared} />}
      <TreeShadow />
    </>
  );
}

/** The town is scenery: if a model fails to load, drop it and keep the tree (never the whole page). */
class Optional extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn("[treeverse] scenery failed to load; showing the tree without it", e);
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Brings freshly loaded scenery in without a hitch: its shaders compile in the background first (ANGLE/D3D
 * compiles slowly; doing it on first draw froze the page ~1.5 s), hidden on a layer the camera doesn't render.
 * Then lit materials fade 0→1 and the window/lamp glow ramps up with them; onReady fires once that's done.
 */
function FadeIn({ shared, target, motion, revealed, onReady, children }: { shared: Shared; target: number; motion: boolean; revealed: boolean; onReady: () => void; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  // still behind the loading screen: nobody would see a fade, so skip it (and its transparent shaders) and just
  // appear; phones then leave the loading screen seconds sooner
  const fade = useRef(motion);
  useEffect(() => {
    fade.current = motion && revealed;
  }, [motion, revealed]);
  const { gl, camera, scene } = useThree();
  const t0 = useRef(-1);
  const instant = useRef(false);
  const ready = useRef(false);
  const done = useRef(false);
  useLayoutEffect(() => {
    const g = group.current!;
    g.traverse((o) => o.layers.set(1));
    shared.uVillage.value = 0;
    const mats = new Set<THREE.Material>();
    g.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && !(m instanceof THREE.ShaderMaterial)) mats.add(m);
    });
    // "transparent" is part of three's program key, so the fade (transparent) and the end state (opaque) are two
    // different shader programs: compile both up front
    const variant = (transparent: boolean) =>
      mats.forEach((m) => {
        m.transparent = transparent;
        m.opacity = transparent ? 0 : 1;
        m.needsUpdate = true;
      });
    let alive = true;
    (async () => {
      variant(false);
      await gl.compileAsync(g, camera, scene).catch(() => {});
      if (fade.current) {
        variant(true);
        await gl.compileAsync(g, camera, scene).catch(() => {});
      }
      if (!alive) return;
      instant.current = !fade.current;
      g.traverse((o) => o.layers.set(0));
      ready.current = true;
    })();
    return () => {
      alive = false;
    };
  }, [gl, camera, scene, shared]);
  useFrame(({ clock }) => {
    if (!ready.current || done.current || !group.current) return;
    if (t0.current < 0) t0.current = clock.elapsedTime;
    const k = instant.current ? 1 : THREE.MathUtils.smoothstep(clock.elapsedTime - t0.current, 0, 1.4);
    shared.uVillage.value = target * k;
    group.current.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m || m instanceof THREE.ShaderMaterial) return;
      if (m.transparent !== k < 1) {
        m.transparent = k < 1;
        m.needsUpdate = true;
      }
      m.opacity = k;
    });
    done.current = k >= 1;
    // report only after the fade: the switch back to opaque links new programs (the composer renders into a
    // target, so compileAsync above can't build those exact variants), and that should happen under the loader
    if (done.current) onReady();
  });
  return <group ref={group}>{children}</group>;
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
      p.setY(i, meshHeight(x, z)); // grid points: same cached heights walkers use
      c.copy(snow).lerp(packed, pathMask(x, z) * 0.5); // trodden streets and square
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
  /** chimney tops: x, y, z, light threshold (smoke only from lit houses) */
  smoke: number[] = [];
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
  chimney(m: THREE.Matrix4, x: number, y: number, z: number, thresh: number) {
    const p = this.v.set(x, y, z).applyMatrix4(m);
    this.smoke.push(p.x, p.y, p.z, thresh);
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

const SIGNS: Record<string, string> = { bakery: "#e8c27a", toys: "#c8323c", cocoa: "#8a5a3a", gifts: "#2f7a4f" };

/**
 * A Kenney log cabin from modular pieces. Built in the kit's own frame (+x = front/door side, ridge along z,
 * two cells deep, `cells` long), then turned so the front faces the street. Our own extras go on top: lit
 * window panes and glows, eave bulbs, chimney smoke, shop signs, the workshop's sign and star.
 */
function cabin(k: KitBuilder, b: Builder, h: Hut) {
  const r = rng(h.seed);
  const { S, cells: W } = h;
  const shop = h.kind in SIGNS;
  const big = h.kind === "workshop";
  const barn = h.kind === "stable";
  const N = frame(h.x, h.z, h.rot, -0.03).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(S, S, S));
  const at = (x: number, y: number, z: number, ry = 0) => b.at(N, x, y, z, 0, ry);
  const wood = h.wall;
  // windows light up house by house through the evening; shops, stable and workshop are always lit
  const t = shop || big || barn ? 0 : r() * 0.85;
  const zc = (i: number) => i - (W - 1) / 2;
  const door = Math.floor(W / 2);
  const chim = r() < 0.5 ? 0 : W - 1;

  /** a wall piece; windows get a glowing pane just in front of the kit's glass */
  const wall = (name: KitName, M: THREE.Matrix4) => {
    k.add(name, M, wood);
    if (name === "cabin-window-a" || name === "cabin-window-b") {
      b.pane(b.at(M, 0, 0.52, 0.665), 0.4, 0.4, t + (t ? r() * 0.08 : 0));
      b.light(M, 0, 0.52, 1.0, "#ffb060", 1.2, t);
    } else if (name === "cabin-window-large") {
      b.pane(b.at(M, 0, 0.45, 0.745), 0.72, 0.5, 0);
      b.light(M, 0, 0.45, 1.1, "#ffcf80", 1.8, 0);
    } else if (name === "cabin-doorway") {
      b.pane(b.at(M, 0, 0.4, 0.34), 0.62, 0.8, 0); // warm open interior
      b.light(M, 0, 0.4, 0.8, "#ffb468", 1.6, 0);
    }
  };

  for (let i = 0; i < W; i++) {
    const z = zc(i);
    const front: KitName =
      i === door ? (shop || big || barn ? "cabin-doorway" : "cabin-overhang-door-rotate") : shop || big ? "cabin-window-large" : r() < 0.8 ? "cabin-window-a" : "cabin-wall-wreath";
    wall(front, at(0.5, 0, z, Math.PI / 2));
    wall(r() < 0.55 ? "cabin-window-b" : "cabin-wall", at(-0.5, 0, z, -Math.PI / 2));
    // two roof halves meeting at the ridge (x = 0), a ridge cap, one chimney at the back
    k.add("cabin-roof-snow", at(0.5, 1, z));
    k.add(i === chim ? "cabin-roof-snow-chimney" : "cabin-roof-snow", at(-0.5, 1, z, Math.PI));
    if (i === chim && !barn) b.chimney(N, -0.7, 2.3, z, t);
    k.add("cabin-roof-top", at(0, 2.18, z));
  }
  // gable ends: wall + half-gable triangle per cell (one of each pair mirrored so both slope up to the ridge)
  for (const [i, ry] of [
    [W - 1, 0],
    [0, Math.PI],
  ] as const) {
    for (const j of [0, 1]) {
      const M = at(j - 0.5, 0, zc(i), ry);
      wall(r() < 0.5 ? "cabin-window-b" : "cabin-wall", M);
      const mirrored = ry === 0 ? j === 0 : j === 1;
      k.add(mirrored ? "cabin-wall-roof-mirror" : "cabin-wall-roof", at(j - 0.5, 1, zc(i), ry), wood);
    }
  }
  // log corners
  k.add("cabin-corner-logs", at(0.5, 0, zc(W - 1), Math.PI / 2), wood);
  k.add("cabin-corner-logs", at(0.5, 0, zc(0), Math.PI), wood);
  k.add("cabin-corner-logs", at(-0.5, 0, zc(0), -Math.PI / 2), wood);
  k.add("cabin-corner-logs", at(-0.5, 0, zc(W - 1), 0), wood);
  // snow drifted against the walls, maybe a sled by the door
  k.add("snow-pile", at(1.15, 0, zc(0) - 0.2 + r() * 0.3, r() * 6));
  k.add("snow-pile", at(-1.15, 0, zc(W - 1), r() * 6));
  if (h.kind === "house" && r() < 0.4) k.add(r() < 0.5 ? "sled" : "sled-long", at(1.45, 0, zc(door) + (door === 0 ? 1 : -1) * 0.75, 0.3 + r() * 0.5));

  // bulbs along the front eave
  const n = W * 5;
  for (let q = 0; q <= n; q++) {
    const z = -W / 2 + (W * q) / n;
    b.light(N, 1.24, 1.02 - Math.sin((q / n) * Math.PI * W) ** 2 * 0.05, z, BULBS[q % BULBS.length], 0.14, t + 0.12);
  }

  if (shop) {
    // hanging sign with an emblem beside the door
    const Sg = b.at(at(1.0, 0, zc(door) + 0.62, Math.PI / 2), 0, 0.92, 0.3, 0, 0, 0, 1 / S, 1 / S, 1 / S);
    b.add(new THREE.BoxGeometry(0.05, 0.05, 0.5), b.at(Sg, 0, 0.2, -0.1), "#1b1f27");
    b.add(new THREE.BoxGeometry(0.5, 0.34, 0.05), Sg, "#3b2418");
    const em = SIGNS[h.kind];
    if (h.kind === "bakery") b.add(new THREE.CapsuleGeometry(0.06, 0.16, 4, 8), b.at(Sg, 0, 0, 0.04, 0, 0, Math.PI / 2), em);
    else if (h.kind === "toys") b.add(new THREE.BoxGeometry(0.13, 0.13, 0.04), b.at(Sg, 0, 0, 0.04, 0, 0, 0.3), em);
    else if (h.kind === "cocoa") b.add(new THREE.CylinderGeometry(0.06, 0.05, 0.13, 10), b.at(Sg, 0, 0, 0.05), em);
    else {
      b.add(new THREE.BoxGeometry(0.14, 0.12, 0.04), b.at(Sg, 0, -0.02, 0.04), em);
      b.add(new THREE.BoxGeometry(0.03, 0.13, 0.05), b.at(Sg, 0, -0.02, 0.05), "#c8323c");
    }
    b.light(Sg, 0, 0.3, 0.2, "#ffcf80", 0.7, 0);
    if (h.kind === "bakery") k.add("gingerbread-woman", b.at(at(1.25, 0, zc(door) - 0.55, Math.PI / 2), 0, 0, 0, 0, 0, 0, 2.2 / S, 2.2 / S, 2.2 / S));
    if (h.kind === "gifts") for (let q = 0; q < 3; q++) k.add(q % 2 ? "present-a-cube" : "present-b-cube", at(1.3, q === 2 ? 0.2 : 0, zc(door) - 0.6 + (q === 2 ? 0.08 : q * 0.2), r() * 3));
  }
  if (big) {
    // gold sign over the door, a star on the ridge, nutcracker guards and a heap of presents
    const D = at(1.0, 0, zc(door), Math.PI / 2);
    b.add(new THREE.BoxGeometry(1.1, 0.22, 0.05), b.at(D, 0, 1.12, 0.06), "#e8c27a");
    b.add(new THREE.BoxGeometry(1.0, 0.15, 0.02), b.at(D, 0, 1.12, 0.09), "#7a1420");
    b.light(N, 0, 2.75, zc(W - 1) + 0.3, "#ffe2a0", 2.6, 0);
    b.pane(b.at(N, 0, 2.75, zc(W - 1) + 0.3, Math.PI / 4, 0, Math.PI / 4), 0.12, 0.12, 0, true); // lit, so it never reads as a dark shape
    for (const dz of [-0.62, 0.62]) k.add("nutcracker", b.at(at(1.35, 0, zc(door) + dz, Math.PI / 2), 0, 0, 0, 0, 0, 0, 0.75, 0.75, 0.75));
    for (let q = 0; q < 7; q++)
      k.add((["present-a-cube", "present-b-cube", "present-a-round"] as const)[q % 3], b.at(at(1.55 + (q % 3) * 0.22, q > 4 ? 0.14 : 0, zc(W - 1) - 0.2 + (q % 4) * 0.2, q), 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5));
  }
  if (barn) {
    b.pane(b.at(at(0.5, 0, zc(door) + 0.42, Math.PI / 2), 0, 0.72, 0.62), 0.1, 0.14, 0, true);
    b.light(at(0.5, 0, zc(door) + 0.42, Math.PI / 2), 0, 0.72, 0.72, "#ffb060", 1.4, 0);
  }
}

/** fenced reindeer paddock with a feed trough; the gate faces the stable */
function paddock(b: Builder, v: Village) {
  const M = frame(v.paddock.x, v.paddock.z, v.paddock.rot);
  const W2 = PADDOCK.w / 2;
  const D2 = PADDOCK.d / 2;
  const wood = "#5a3a26";
  const rail = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ry = Math.atan2(x1 - x0, z1 - z0);
    for (const y of [0.42, 0.78]) b.add(new THREE.BoxGeometry(0.06, 0.08, len), b.at(M, (x0 + x1) / 2, y, (z0 + z1) / 2, 0, ry), wood);
    b.add(new THREE.BoxGeometry(0.1, 0.05, len), b.at(M, (x0 + x1) / 2, 0.84, (z0 + z1) / 2, 0, ry), SNOW);
    const k = Math.max(1, Math.round(len / 1.4));
    for (let i = 0; i <= k; i++) b.add(new THREE.CylinderGeometry(0.06, 0.07, 1.0, 6), b.at(M, x0 + ((x1 - x0) * i) / k, 0.45, z0 + ((z1 - z0) * i) / k), wood);
  };
  rail(-W2, D2, W2, D2);
  rail(-W2, -D2, -W2, D2);
  rail(W2, -D2, W2, D2);
  rail(-W2, -D2, -0.8, -D2); // gap = gate toward the stable
  rail(0.8, -D2, W2, -D2);
  b.add(new THREE.BoxGeometry(1.4, 0.3, 0.45), b.at(M, -W2 + 1.1, 0.2, 0), wood);
  b.add(new THREE.BoxGeometry(1.3, 0.08, 0.36), b.at(M, -W2 + 1.1, 0.36, 0), "#c9a55a");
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

/** Kenney lamp post, scaled to street size; our pane + glow sit in its lantern */
function lamp(k: KitBuilder, b: Builder, x: number, z: number) {
  const L = 1.2;
  const M = frame(x, z, faceCenter(x, z), -0.02);
  k.add("lantern", b.at(M, 0, 0, 0, 0, 0, 0, L, L, L));
  b.pane(b.at(M, 0, 1.43 * L, 0), 0.17, 0.2, 0, true);
  b.light(M, 0, 1.43 * L, 0, "#ffc070", 2.2, 0);
}

/** benches round the square, candy canes at the street mouths */
function plazaDecor(k: KitBuilder, b: Builder) {
  const mouths = STREETS.map((st) => Math.atan2(st.pts[1][1], st.pts[1][0]));
  for (let q = 0; q < 8; q++) {
    const a = (q / 8) * Math.PI * 2 + 0.2;
    const near = (m: number) => Math.abs(Math.atan2(Math.sin(a - m), Math.cos(a - m)));
    if (mouths.some((m) => near(m) < 0.42) || near(CAROL.angle) < 0.4) continue;
    const [x, z] = [Math.cos(a) * (WORLD.plaza - 1.4), Math.sin(a) * (WORLD.plaza - 1.4)];
    k.add("bench", b.at(frame(x, z, faceCenter(x, z), -0.02), 0, 0, 0, 0, 0, 0, 1.1, 1.1, 1.1));
  }
  STREETS.forEach((st, i) => {
    const p = streetAt(st, 1.2);
    for (const side of [-1, 1]) {
      const x = p.x - p.tz * side * (WORLD.street / 2 + 0.35);
      const z = p.z + p.tx * side * (WORLD.street / 2 + 0.35);
      k.add((i + (side > 0 ? 1 : 0)) % 2 ? "candy-cane-red" : "candy-cane-green", b.at(frame(x, z, Math.atan2(p.tx, p.tz) + (side * Math.PI) / 2), 0, 0, 0, 0, 0, 0, 1.9, 1.9, 1.9));
    }
  });
}

function Town({ village, shared, low }: { village: Village; shared: Shared; low: boolean }) {
  const kit = useKit();
  // ponytail: built once per kit and shared (geometries are never disposed while the app runs; they're static scenery)
  const built = buildOnce(kit, "town", () => {
    const b = new Builder();
    const k = new KitBuilder(kit);
    village.huts.forEach((h) => cabin(k, b, h));
    village.stalls.forEach((s, i) => stall(b, s, i));
    village.lamps.forEach(([x, z]) => lamp(k, b, x, z));
    plazaDecor(k, b);
    const cabins = k.merge();
    paddock(b, village);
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
    return { solid, glass, glow, cabins, smoke: b.smoke };
  });

  const solidMat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), []);
  useEffect(() => () => solidMat.dispose(), [solidMat]);
  const winU = useMemo(() => ({ uLit: shared.uVillage, uWave: shared.uWave }), [shared]);
  const winMat = useShader(W.windows, winU, { toneMapped: false });
  const glowU = useMemo(() => ({ uLit: shared.uVillage, uScale: shared.uScale, uWave: shared.uWave }), [shared]);
  const glowMat = useShader(W.glows, glowU, { ...ADDITIVE, vertexColors: true });
  return (
    <>
      <mesh geometry={built.cabins} material={kit.tinted} castShadow receiveShadow raycast={() => null} />
      <mesh geometry={built.solid} material={solidMat} castShadow receiveShadow raycast={() => null} />
      <mesh geometry={built.glass} material={winMat} raycast={() => null} />
      <points geometry={built.glow} material={glowMat} frustumCulled={false} raycast={() => null} />
      <Smoke key={low ? "low" : "high"} chimneys={built.smoke} shared={shared} perChimney={low ? 7 : 16} />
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

/** Kenney snowy pines (three variants), merged into one mesh */
function Pines({ village, low }: { village: Village; low: boolean }) {
  const kit = useKit();
  const geo = buildOnce(kit, `pines:${low}`, () => {
    const k = new KitBuilder(kit);
    const names = ["tree-snow-a", "tree-snow-b", "tree-snow-c"] as const;
    village.pines.forEach((p, i) => {
      if (low && i % 3) return; // weak/software GPUs: a third of the forest
      const s = p.s * 1.55;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, groundHeight(p.x, p.z) - 0.08, p.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot),
        new THREE.Vector3(s, s * (0.9 + (i % 5) * 0.06), s),
      );
      k.add(names[i % 3], m);
    });
    return k.merge();
  });
  return <mesh geometry={geo} material={kit.tinted} receiveShadow raycast={() => null} />; // far away: no shadow pass
}

/* ───────────────────────── villagers ───────────────────────── */

function Villagers({ village, count, motion }: { village: Village; count: number; motion: boolean }) {
  // Kenney snowmen: half of them in top hats (two instanced meshes; each hides the other half at scale 0)
  const kit = useKit();
  const body = useRef<THREE.InstancedMesh>(null);
  const hat = useRef<THREE.InstancedMesh>(null);
  const cookie = useRef<THREE.InstancedMesh>(null);
  const ball = useRef<THREE.InstancedMesh>(null);

  const people = useMemo(() => village.villagers.slice(0, count), [village, count]);
  const carolers = useMemo(() => people.filter((p) => p.role === "carol"), [people]);
  const nCarry = people.filter((p) => p.role === "carry").length;
  const nBuild = people.filter((p) => p.role === "build").length;

  const hidden = useMemo(() => new THREE.Matrix4().makeScale(0, 0, 0), []);
  const o = useMemo(() => new THREE.Object3D(), []);
  const child = useMemo(() => new THREE.Matrix4(), []);
  const tmp = useMemo(() => new THREE.Matrix4(), []);
  const yaws = useMemo(() => new Float32Array(people.length).fill(NaN), [people]);
  useFrame((state, dt) => {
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
        const w = stroll(STREETS[p.a], p.b, p.c, Math.abs(p.speed), t);
        x = w.x;
        z = w.z;
        yaw = turn(yaws, i, w.yaw, dt);
        const step = Math.sin(t * 5.5 + ph) * w.pace;
        hop = Math.abs(step) * 0.05;
        roll = step * 0.07;
      } else if (p.role === "plaza") {
        const R = WORLD.plaza - 0.9 + p.c * 0.4;
        const th = p.b * 6.28 + (p.speed * t) / R;
        x = Math.cos(th) * R;
        z = Math.sin(th) * R;
        const s = Math.sign(p.speed);
        yaw = Math.atan2(-Math.sin(th) * s, Math.cos(th) * s);
        const step = Math.sin(t * 5.5 + ph);
        hop = Math.abs(step) * 0.05;
        roll = step * 0.07;
      } else if (p.role === "shop") {
        const f = village.fronts[p.a];
        const lx = (p.b - 0.5) * f.w;
        const lz = 1.15 + (p.c + 0.65) * 0.3;
        x = f.x + Math.cos(f.rot) * lx + Math.sin(f.rot) * lz;
        z = f.z - Math.sin(f.rot) * lx + Math.cos(f.rot) * lz;
        yaw = f.rot + Math.PI + Math.sin(t * 0.35 + ph) * 0.45;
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
        const ang = CAROL.angle + (k - (n - 1) / 2) * 0.085;
        const rr = CAROL.radius + (k % 2) * 0.35;
        x = Math.cos(ang) * rr;
        z = Math.sin(ang) * rr;
        yaw = faceCenter(x, z);
        roll = Math.sin(t * 2.4) * 0.09; // swaying in time together
        hop = Math.max(0, Math.sin(t * 4.8)) * 0.025;
      } else {
        const h = village.huts[p.a];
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
      const k = p.scale * 0.8; // kit snowman is 1.06 m; ours stand ~0.85 m
      o.scale.set(k, k * squash, k);
      o.updateMatrix();
      body.current!.setMatrixAt(i, i % 2 ? hidden : o.matrix);
      hat.current!.setMatrixAt(i, i % 2 ? o.matrix : hidden);
      if (p.role === "carry") {
        // a gingerbread friend held up in front
        child.makeTranslation(0, 0.42, 0.38).scale(new THREE.Vector3(0.55, 0.55, 0.55));
        cookie.current!.setMatrixAt(ci++, tmp.multiplyMatrices(o.matrix, child));
      }
    });
    for (const m of [body, hat, cookie, ball]) {
      m.current!.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <instancedMesh ref={body} args={[kit.geo.snowman, kit.mat, people.length]} castShadow frustumCulled={false} raycast={() => null} />
      <instancedMesh ref={hat} args={[kit.geo["snowman-hat"], kit.mat, people.length]} castShadow frustumCulled={false} raycast={() => null} />
      <instancedMesh ref={cookie} args={[kit.geo["gingerbread-man"], kit.mat, Math.max(1, nCarry)]} count={nCarry} frustumCulled={false} raycast={() => null} />
      <instancedMesh ref={ball} args={[undefined, undefined, Math.max(1, nBuild)]} count={nBuild} castShadow frustumCulled={false} raycast={() => null}>
        <sphereGeometry args={[1, 18, 12]} />
        <meshStandardMaterial color={SNOW} roughness={0.95} />
      </instancedMesh>
    </>
  );
}

/** Walk out along a street and back: eases to a stop at each end, turns round, heads back on the other side. */
function stroll(st: Street, phase: number, side: number, speed: number, t: number) {
  const span = st.length - 3;
  const th = phase * Math.PI * 2 + (speed * t * Math.PI) / span;
  const s = 1.5 + span * (0.5 - 0.5 * Math.cos(th));
  const q = streetAt(st, s);
  const dir = Math.sin(th) >= 0 ? 1 : -1;
  const off = side * dir; // keep to one side of the lane each way
  return { x: q.x - q.tz * off, z: q.z + q.tx * off, yaw: Math.atan2(q.tx * dir, q.tz * dir), pace: Math.abs(Math.sin(th)) };
}

/** damped heading per walker, so turning round at the end of a street is a turn, not a snap */
function turn(yaws: Float32Array, i: number, target: number, dt: number) {
  const cur = Number.isNaN(yaws[i]) ? target : yaws[i];
  const d = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
  yaws[i] = cur + d * (1 - Math.exp(-Math.min(dt, 0.1) * 4));
  return yaws[i];
}

/* ───────────────────────── chimney smoke ───────────────────────── */

function Smoke({ chimneys, shared, perChimney }: { chimneys: number[]; shared: Shared; perChimney: number }) {
  const geo = useGeometry(() => {
    const n = chimneys.length / 4;
    const pos = new Float32Array(n * perChimney * 3);
    const rand = new Float32Array(n * perChimney);
    const thresh = new Float32Array(n * perChimney);
    const r = rng(31);
    for (let c = 0; c < n; c++)
      for (let k = 0; k < perChimney; k++) {
        const i = c * perChimney + k;
        pos.set([chimneys[c * 4] + (r() - 0.5) * 0.1, chimneys[c * 4 + 1], chimneys[c * 4 + 2] + (r() - 0.5) * 0.1], i * 3);
        rand[i] = (k + r() * 0.6) / perChimney; // evenly staggered puffs
        thresh[i] = chimneys[c * 4 + 3];
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aRand", new THREE.BufferAttribute(rand, 1));
    g.setAttribute("aThresh", new THREE.BufferAttribute(thresh, 1));
    return g;
  });
  const u = useMemo(() => ({ uTime: shared.uTime, uScale: shared.uScale, uLit: shared.uVillage }), [shared]);
  const mat = useShader(W.smoke, u, { transparent: true, depthWrite: false });
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={3} raycast={() => null} />;
}

/* ───────────────────────── elves ───────────────────────── */

const SKIN = "#f0c8a8";
function elfGeometry() {
  const b = new Builder();
  const I = new THREE.Matrix4();
  for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(0.05, 0.04, 0.09), b.at(I, s * 0.035, 0.02, 0.015), "#2a1a12"); // boots
  for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 6), b.at(I, s * 0.035, 0.08, 0), "#e8e2d0"); // striped legs
  b.add(new THREE.ConeGeometry(0.085, 0.2, 10), b.at(I, 0, 0.2, 0), "#2f7a4f"); // tunic
  b.add(new THREE.CylinderGeometry(0.058, 0.06, 0.02, 10), b.at(I, 0, 0.17, 0), "#1b1209"); // belt
  b.add(new THREE.BoxGeometry(0.02, 0.018, 0.01), b.at(I, 0, 0.17, 0.06), "#e8c27a"); // buckle
  b.add(new THREE.SphereGeometry(0.058, 12, 10), b.at(I, 0, 0.33, 0), SKIN);
  for (const s of [-1, 1]) b.add(new THREE.ConeGeometry(0.016, 0.06, 5), b.at(I, s * 0.064, 0.34, -0.005, 0, 0, s * -1.3), SKIN); // pointy ears
  b.add(new THREE.SphereGeometry(0.012, 6, 5), b.at(I, 0, 0.325, 0.058), "#e89a88"); // nose
  for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(0.015, 0.013, 0.12, 5), b.at(I, s * 0.07, 0.22, 0.03, -0.6, 0, s * 0.35), "#2f7a4f"); // arms
  return mergeGeometries(b.solid)!;
}
function elfHatGeometry() {
  const b = new Builder();
  const I = new THREE.Matrix4();
  b.add(new THREE.ConeGeometry(0.06, 0.17, 10), b.at(I, 0, 0.44, -0.02, -0.35), "#ffffff");
  b.add(new THREE.TorusGeometry(0.055, 0.014, 6, 14), b.at(I, 0, 0.37, 0, Math.PI / 2), "#ffffff");
  b.add(new THREE.SphereGeometry(0.02, 8, 6), b.at(I, 0, 0.51, -0.08), "#ffffff");
  return mergeGeometries(b.solid)!;
}

function Elves({ village, count, motion }: { village: Village; count: number; motion: boolean }) {
  const body = useRef<THREE.InstancedMesh>(null);
  const hat = useRef<THREE.InstancedMesh>(null);
  const gift = useRef<THREE.InstancedMesh>(null);
  const geos = useMemo(() => ({ body: elfGeometry(), hat: elfHatGeometry() }), []);
  useEffect(() => () => Object.values(geos).forEach((g) => g.dispose()), [geos]);
  const kit = useKit();
  const elves = useMemo(() => village.elves.slice(0, count), [village, count]);
  const yaws = useMemo(() => new Float32Array(elves.length).fill(NaN), [elves]);

  useLayoutEffect(() => {
    const c = new THREE.Color();
    elves.forEach((e, i) => {
      hat.current!.setColorAt(i, c.set(e.hat));
    });
    hat.current!.instanceColor!.needsUpdate = true;
  }, [elves]);

  const o = useMemo(() => new THREE.Object3D(), []);
  const child = useMemo(() => new THREE.Matrix4(), []);
  const tmp = useMemo(() => new THREE.Matrix4(), []);
  useFrame((state, dt) => {
    const t = motion ? state.clock.elapsedTime : 0;
    const ws = village.workshop;
    const gs = village.gifts;
    elves.forEach((e, i) => {
      const ph = e.seed * 2.3;
      let x: number;
      let z: number;
      let yaw: number;
      let hop = 0;
      let pitch = 0;
      let gy = 0.24;
      let gz = 0.13;
      if (e.role === "haul") {
        // presents from the workshop down to the square and back, at a busy little trot
        const w = stroll(STREETS[0], e.b, e.c, Math.abs(e.speed), t);
        x = w.x;
        z = w.z;
        yaw = turn(yaws, i, w.yaw, dt);
        hop = Math.abs(Math.sin(t * 9 + ph)) * 0.05 * w.pace;
        gy = 0.3;
      } else {
        const h = e.role === "hammer" ? ws : gs;
        const lx = e.c * (h.w * 0.32);
        const lz = h.d / 2 + (e.role === "hammer" ? 1.1 + e.b * 0.9 : 0.75);
        x = h.x + Math.cos(h.rot) * lx + Math.sin(h.rot) * lz;
        z = h.z - Math.sin(h.rot) * lx + Math.cos(h.rot) * lz;
        yaw = h.rot + Math.PI + (e.b - 0.5) * 0.8;
        if (e.role === "hammer") {
          // tap-tap-tap on a present, with a little hop of pride every so often
          const k = Math.max(0, Math.sin(t * 8 + ph));
          pitch = 0.25 * k * k;
          hop = Math.max(0, Math.sin(t * 0.9 + ph) - 0.92) * 0.6;
          gy = 0.03;
          gz = 0.2;
        } else {
          pitch = 0.12 + 0.06 * Math.sin(t * 3 + ph);
          gy = 0.2;
          gz = 0.14;
        }
      }
      o.position.set(x, meshHeight(x, z) + hop, z);
      o.rotation.set(pitch, yaw, 0, "YXZ");
      o.scale.setScalar(1);
      o.updateMatrix();
      body.current!.setMatrixAt(i, o.matrix);
      hat.current!.setMatrixAt(i, o.matrix);
      child.makeRotationY(e.role === "wrap" ? t * 0.8 + ph : 0.3).scale(new THREE.Vector3(0.3, 0.3, 0.3)).setPosition(0, gy - 0.04, gz);
      gift.current!.setMatrixAt(i, tmp.multiplyMatrices(o.matrix, child));
    });
    for (const m of [body, hat, gift]) m.current!.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh ref={body} args={[geos.body, undefined, elves.length]} castShadow frustumCulled={false} raycast={() => null}>
        <meshStandardMaterial vertexColors roughness={0.85} flatShading />
      </instancedMesh>
      <instancedMesh ref={hat} args={[geos.hat, undefined, elves.length]} frustumCulled={false} raycast={() => null}>
        <meshStandardMaterial roughness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh ref={gift} args={[kit.geo["present-a-cube"], kit.mat, elves.length]} castShadow frustumCulled={false} raycast={() => null} />
    </>
  );
}

/* ───────────────────────── reindeer ───────────────────────── */

function Reindeer({ village, motion }: { village: Village; motion: boolean }) {
  const N = 5;
  const kit = useKit();
  const body = useRef<THREE.InstancedMesh>(null);
  const yaws = useMemo(() => new Float32Array(N).fill(NaN), []);
  const P = useMemo(() => frame(village.paddock.x, village.paddock.z, village.paddock.rot), [village]);
  const o = useMemo(() => new THREE.Object3D(), []);
  const v = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, dt) => {
    const t = motion ? state.clock.elapsedTime : 0;
    for (let i = 0; i < N; i++) {
      // amble along slow Lissajous loops inside the fence; stop and graze for a while every so often
      const ph = i * 1.9;
      const graze = THREE.MathUtils.smoothstep(Math.sin(t * 0.21 + ph), 0.1, 0.6);
      const tau = t * 0.05 + ph; // slow enough that a grazing deer reads as standing
      const lx = Math.sin(tau * (1 + i * 0.13)) * (PADDOCK.w / 2 - 0.8);
      const lz = Math.sin(tau * (0.8 + i * 0.07) + i) * (PADDOCK.d / 2 - 0.7);
      const dx = Math.cos(tau * (1 + i * 0.13)) * (1 + i * 0.13) * (PADDOCK.w / 2 - 0.8);
      const dz = Math.cos(tau * (0.8 + i * 0.07) + i) * (0.8 + i * 0.07) * (PADDOCK.d / 2 - 0.7);
      v.set(lx, 0, lz).applyMatrix4(P);
      o.position.set(v.x, meshHeight(v.x, v.z), v.z);
      // grazing: nose down, a little nibbling bob (the kit reindeer is one piece, so the whole deer dips)
      o.rotation.set(graze * (0.2 + Math.sin(t * 3 + ph) * 0.025), turn(yaws, i, village.paddock.rot + Math.atan2(dx, dz), dt), 0, "YXZ");
      o.scale.setScalar(i === 4 ? 0.7 : 0.95); // a calf
      o.updateMatrix();
      body.current!.setMatrixAt(i, o.matrix);
    }
    body.current!.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh ref={body} args={[kit.geo.reindeer, kit.mat, N]} castShadow frustumCulled={false} raycast={() => null} />
    </>
  );
}

/* ───────────────────────── toy train round the tree ───────────────────────── */

const TRACK = 1.95;
const CARS = [
  ["train-locomotive", 0.67],
  ["train-tender", 0.34],
  ["train-wagon", 0.72],
  ["train-wagon-logs", 0.72],
  ["train-wagon", 0.72],
] as const;

function ToyTrain({ motion, mode }: { motion: boolean; mode: "hero" | "explore" }) {
  const kit = useKit();
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const rails = useGeometry(() => {
    const b = new Builder();
    const I = new THREE.Matrix4();
    for (const r of [TRACK - 0.075, TRACK + 0.075]) b.add(new THREE.TorusGeometry(r, 0.012, 5, 160), b.at(I, 0, meshHeight(r, 0) + 0.035, 0, Math.PI / 2), "#9aa6b8");
    for (let a = 0; a < Math.PI * 2; a += 0.065) {
      const x = Math.cos(a) * TRACK;
      const z = Math.sin(a) * TRACK;
      b.add(new THREE.BoxGeometry(0.24, 0.02, 0.05), b.at(I, x, meshHeight(x, z) + 0.012, z, 0, -a), "#6b4428");
    }
    return mergeGeometries(b.solid)!;
  });
  // cumulative arc offsets (radians behind the locomotive's centre)
  const offs = useMemo(() => {
    let acc = 0;
    return CARS.map(([, len], i) => {
      if (i) acc += (CARS[i - 1][1] / 2 + 0.04 + len / 2) / TRACK;
      return acc;
    });
  }, []);
  useFrame((state) => {
    const t = motion ? state.clock.elapsedTime : 0;
    const head = t * 0.22 + 0.6;
    CARS.forEach((_, i) => {
      const m = refs.current[i];
      if (!m) return;
      const a = head - offs[i];
      const x = Math.cos(a) * TRACK;
      const z = Math.sin(a) * TRACK;
      m.position.set(x, meshHeight(x, z) + 0.04 + (motion ? Math.abs(Math.sin(t * 11 + i)) * 0.004 : 0), z);
      m.rotation.set(0, -a - Math.PI / 2, 0); // model's +x along the direction of travel
    });
  });
  // the track runs where the snow globe's glass would be: the train takes a break while the globe is on
  const globe = useViewer((s) => s.globe) && mode === "explore";
  return (
    <group visible={!globe}>
      <mesh geometry={rails} receiveShadow raycast={() => null}>
        <meshStandardMaterial vertexColors roughness={0.6} metalness={0.2} />
      </mesh>
      {CARS.map(([name], i) => (
        <mesh key={i} ref={(m) => void (refs.current[i] = m)} geometry={kit.geo[name]} material={kit.mat} castShadow raycast={() => null} />
      ))}
    </group>
  );
}

/* ───────────────────────── polar bears ───────────────────────── */

const BEAR = "#ece7da";
function bearGeometry() {
  const b = new Builder();
  const I = new THREE.Matrix4();
  b.add(new THREE.SphereGeometry(0.3, 16, 12), b.at(I, 0, 0.45, 0, 0, 0, 0, 1, 0.95, 1.65), BEAR);
  b.add(new THREE.SphereGeometry(0.2, 14, 10), b.at(I, 0, 0.6, 0.55, 0, 0, 0, 0.9, 0.9, 1.15), BEAR);
  b.add(new THREE.SphereGeometry(0.09, 10, 8), b.at(I, 0, 0.56, 0.76, 0, 0, 0, 0.9, 0.8, 1.1), BEAR);
  b.add(new THREE.SphereGeometry(0.03, 6, 5), b.at(I, 0, 0.58, 0.85), "#14161c");
  for (const s of [-1, 1]) {
    b.add(new THREE.SphereGeometry(0.02, 6, 5), b.at(I, s * 0.07, 0.66, 0.7), "#14161c");
    b.add(new THREE.SphereGeometry(0.05, 8, 6), b.at(I, s * 0.12, 0.76, 0.5), BEAR);
  }
  for (const sx of [-0.17, 0.17]) for (const sz of [-0.3, 0.3]) b.add(new THREE.CylinderGeometry(0.085, 0.075, 0.34, 8), b.at(I, sx, 0.17, sz), BEAR);
  return mergeGeometries(b.solid)!;
}

function Bears({ village, motion }: { village: Village; motion: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useGeometry(bearGeometry);
  const o = useMemo(() => new THREE.Object3D(), []);
  useFrame((state) => {
    const t = motion ? state.clock.elapsedTime : 0;
    const [cx, cz] = village.pond;
    const away = Math.atan2(cz, cx); // the side of the pond away from town
    const R = POND.size + 1.5;
    const place = (i: number, x: number, z: number, yaw: number, s: number, pitch = 0, lift = 0) => {
      o.position.set(x, meshHeight(x, z) + lift, z);
      o.rotation.set(pitch, yaw, 0, "YXZ");
      o.scale.setScalar(s);
      o.updateMatrix();
      ref.current!.setMatrixAt(i, o.matrix);
    };
    // mother sits at the far bank watching the skaters, head turning now and then
    const sa = away + 0.5;
    const sx = cx + Math.cos(sa) * (POND.size + 1.1);
    const sz = cz + Math.sin(sa) * (POND.size + 1.1);
    place(0, sx, sz, Math.atan2(cx - sx, cz - sz) + Math.sin(t * 0.3) * 0.25, 1.05, -0.55, 0.12);
    // father pads slowly round the pond
    const th = away - t * 0.06;
    const fx = cx + Math.cos(th) * R;
    const fz = cz + Math.sin(th) * R;
    place(1, fx, fz, Math.atan2(Math.sin(th), -Math.cos(th)), 1, 0, Math.abs(Math.sin(t * 2.2)) * 0.02);
    // the cub bounds after him, tumbling into a roll every so often
    const lag = th + 0.42;
    const bx = cx + Math.cos(lag) * (R + 0.35 * Math.sin(t * 1.3));
    const bz = cz + Math.sin(lag) * (R + 0.35 * Math.sin(t * 1.3));
    const tumble = Math.max(0, Math.sin(t * 0.5) - 0.85) / 0.15;
    o.rotation.z = 0;
    place(2, bx, bz, Math.atan2(Math.sin(lag), -Math.cos(lag)), 0.5, 0, Math.abs(Math.sin(t * 4.5)) * 0.1);
    if (tumble > 0) {
      o.rotateZ(tumble * Math.PI * 2);
      o.updateMatrix();
      ref.current!.setMatrixAt(2, o.matrix);
    }
    ref.current!.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[geo, undefined, 3]} castShadow frustumCulled={false} raycast={() => null}>
      <meshStandardMaterial vertexColors roughness={0.95} emissive="#b8d2f2" emissiveIntensity={0.05} flatShading />
    </instancedMesh>
  );
}

/* ───────────────────────── Santa ───────────────────────── */

const SANTA = { period: 45, first: 10, duration: 15, radius: 30 };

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

/**
 * Santa's flyover. Catch him (tap the sleigh) and he loops the loop, Rudolph's nose flashes, his trail turns to a
 * rainbow, "Ho Ho Ho!" writes itself in the sky, and he drops a present (Gift) for you.
 */
function Santa({ shared, motion, catchable }: { shared: Shared; motion: boolean; catchable: boolean }) {
  const group = useRef<THREE.Group>(null);
  const label = useRef<THREE.Group>(null);
  const geo = useGeometry(santaGeometry);
  const N = 70;
  const trail = useMemo(() => ({ pos: new Float32Array(N * 3), age: Float32Array.from({ length: N }, (_, i) => i / N) }), []);
  const trailGeo = useRef<THREE.BufferGeometry>(null);
  const u = useMemo(() => ({ uScale: shared.uScale, uOn: { value: 0 }, uRainbow: { value: 0 } }), [shared]);
  const trailMat = useShader(W.trail, u, ADDITIVE);
  const nose = useMemo(() => ({ uScale: { value: 1 }, uLit: { value: 1 } }), []);
  const noseMat = useShader(W.glows, nose, { ...ADDITIVE, vertexColors: true });
  const a = useMemo(() => new THREE.Vector3(), []);
  const b = useMemo(() => new THREE.Vector3(), []);
  const wasFlying = useRef(false);
  const sang = useRef(-2); // the last pass with bells
  const hover = useMemo(() => !isTouch(), []);
  const caughtAt = useSky((s) => s.caughtAt);
  const [overhead, setOverhead] = useState(false); // React only hears the start/end of a pass
  const copy = useT();
  // ?debug (automated checks): first pass after 3 s instead of 10
  const first = useMemo(() => (new URLSearchParams(window.location.search).has("debug") ? 3 : SANTA.first), []);

  useFrame(() => {
    const t = shared.uTime.value;
    const phase = (t - first) % SANTA.period;
    const flying = motion && t > first && phase < SANTA.duration;
    const pass = Math.floor((t - first) / SANTA.period);
    if (flying && !wasFlying.current && pass - sang.current >= 2) {
      // every other pass (starting with the first one you can hear): sleigh bells and a music-box carol
      if (sound.bells(SANTA.duration - phase)) {
        sang.current = pass;
        if (phase < 2) sound.carol(2 - phase);
      }
    }
    if (flying !== wasFlying.current) setOverhead(flying);
    wasFlying.current = flying;
    if (!group.current) return;
    group.current.visible = flying;
    u.uOn.value = flying ? 1 : 0;
    const c = useSky.getState().caughtAt;
    const age = c === null ? 1e9 : (performance.now() - c) / 1000;
    nose.uScale.value = shared.uScale.value * (1 + (age < 1.6 ? 2.5 * Math.abs(Math.sin(age * 11)) * (1 - age / 1.6) : 0));
    u.uRainbow.value = 1 - THREE.MathUtils.smoothstep(age, 3.5, 5);
    if (!flying) return;
    santaAt(phase, a);
    santaAt(phase + 0.05, b);
    group.current.position.copy(a);
    group.current.lookAt(b);
    if (age < 1.4) {
      // caught: a barrel roll with a little hop
      const k = THREE.MathUtils.smoothstep(age, 0, 1.3);
      group.current.rotateZ(k * Math.PI * 2);
      group.current.position.y += Math.sin(Math.PI * k) * 1.2;
    }
    label.current?.position.set(a.x, a.y - 2.2, a.z); // under the sleigh: he flies near the top of the view
    for (let i = 0; i < N; i++) {
      santaAt(Math.max(0, phase - 0.04 - i * 0.03), b);
      trail.pos.set([b.x + Math.sin(i * 12.9) * 0.12, b.y + 0.25 + Math.cos(i * 7.3) * 0.12, b.z + Math.sin(i * 3.1) * 0.12], i * 3);
    }
    trailGeo.current!.attributes.position.needsUpdate = true;
  });

  return (
    <>
      <group ref={group} name="flying-santa" visible={false}>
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
        {/* far away and moving: a generous invisible target (raycasts ignore visibility, hence the guard) */}
        {catchable && (
          <mesh
            position={[0, 0.8, 1.6]}
            onClick={(e) => {
              if (e.delta > 6 || !group.current?.visible) return;
              e.stopPropagation();
              const p = group.current.position;
              // the present floats down to just in front of you, off to one side of the view, and waits there:
              // aimed through the screen so it's in sight from wherever you are
              const ray = new THREE.Raycaster();
              ray.setFromCamera(new THREE.Vector2((Math.random() < 0.5 ? -1 : 1) * 0.5, -0.05), e.camera);
              const to = ray.ray.at(THREE.MathUtils.clamp(e.camera.position.length() * 0.6, 1.5, 5), new THREE.Vector3());
              to.y = Math.max(to.y - 0.4, groundHeight(to.x, to.z) + 0.3); // parachute above, present at eye level
              catchSanta([p.x, p.y, p.z], [to.x, to.y, to.z]);
            }}
            onPointerOver={hover ? () => group.current?.visible && (document.body.style.cursor = "pointer") : undefined}
            onPointerOut={hover ? () => (document.body.style.cursor = "") : undefined}
          >
            <sphereGeometry args={[3.6, 12, 10]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        )}
      </group>
      <group ref={label}>
        {caughtAt !== null ? (
          <Html key={caughtAt} center pointerEvents="none" zIndexRange={[6, 0]}>
            <HoHoHo />
          </Html>
        ) : (
          catchable &&
          overhead && (
            // until he's been caught once: a small nudge that he's tappable
            <Html center pointerEvents="none" zIndexRange={[6, 0]}>
              <p className="santa-hint select-none whitespace-nowrap rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-[0.25em]">
                {copy.tapSanta}
              </p>
            </Html>
          )
        )}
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

const SPARKS = [[-120, -6], [-70, 44], [-10, -26], [48, 46], [96, -16], [128, 24]];

/** "Ho Ho Ho!" written in the sky: gold letters spring up one by one among twinkles, then drift up and fade. */
function HoHoHo() {
  const t = useT();
  return (
    <div className="ho select-none whitespace-nowrap text-center" aria-hidden>
      <p className="font-display text-[2.6rem] leading-none">
        {Array.from(t.hoho).map((ch, i) => (
          <span key={i} className="ho-letter" style={{ "--i": i } as React.CSSProperties}>
            {ch === " " ? "\u00a0" : ch}
          </span>
        ))}
      </p>
      <p className="ho-sub mt-2 font-mono text-[10px] uppercase tracking-[0.4em]">{t.merry}</p>
      {SPARKS.map(([x, y], k) => (
        <span key={k} className="ho-spark" style={{ left: `calc(50% + ${x}px)`, top: `${y}px`, "--k": k } as React.CSSProperties}>
          ✦
        </span>
      ))}
    </div>
  );
}

/**
 * The present the flying Santa drops: floats down under a little parachute (the town's lights ripple meanwhile)
 * to just in front of you, and hovers there glowing until you tap it; then it opens an omikuji. Always mounted (parked
 * under the ground when there's no present) so its shaders compile with the rest of the scene, not mid-fall.
 */
function Gift() {
  const box = useRef<THREE.Group>(null);
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const landed = useRef(false);
  const hover = useMemo(() => !isTouch(), []);
  const lines = useMemo(() => {
    return mergeGeometries(
      [0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const top = new THREE.Vector3(Math.cos(a) * 0.5, 0.95, Math.sin(a) * 0.5);
        const bottom = new THREE.Vector3(Math.cos(a) * 0.12, 0.17, Math.sin(a) * 0.12);
        const dir = new THREE.Vector3().subVectors(top, bottom);
        const c = new THREE.CylinderGeometry(0.006, 0.006, dir.length(), 4);
        c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
        return c.translate((top.x + bottom.x) / 2, (top.y + bottom.y) / 2, (top.z + bottom.z) / 2);
      }),
    )!;
  }, []);
  useEffect(() => () => lines.dispose(), [lines]);

  useFrame(({ clock }) => {
    if (!box.current || !glow.current) return;
    const g = useSky.getState().gift;
    if (!g) {
      box.current.position.set(0, -200, 0);
      landed.current = false;
      return;
    }
    const age = (performance.now() - g.at) / 1000;
    const p = Math.min(age / GIFT_FALL, 1);
    const across = THREE.MathUtils.smoothstep(p, 0, 1);
    const down = 1 - (1 - p) * (1 - p); // slows as the parachute bites
    const sway = (1 - p) * 0.6;
    box.current.position.set(
      THREE.MathUtils.lerp(g.from[0], g.to[0], across) + Math.sin(age * 1.7) * sway,
      THREE.MathUtils.lerp(g.from[1], g.to[1], down),
      THREE.MathUtils.lerp(g.from[2], g.to[2], across) + Math.cos(age * 1.3) * sway,
    );
    box.current.rotation.z = Math.sin(age * 1.7) * 0.3 * (1 - p);
    if (p >= 1) {
      if (!landed.current) sound.landed();
      landed.current = true;
      box.current.rotation.z = Math.sin(clock.elapsedTime * 1.4) * 0.06;
      box.current.position.y += Math.sin(clock.elapsedTime * 1.8) * 0.05; // bobbing on its parachute: tap me
    }
    glow.current.opacity = p < 1 ? 0.1 : 0.16 + 0.08 * Math.sin(clock.elapsedTime * 3);
  });

  return (
    <group ref={box} name="santa-gift" position={[0, -200, 0]} scale={0.65}>
      <mesh position={[0, 0.17, 0]} raycast={() => null}>
        <boxGeometry args={[0.32, 0.32, 0.32]} />
        <meshStandardMaterial color="#c8323c" roughness={0.5} emissive="#5a0f16" emissiveIntensity={0.6} />
      </mesh>
      <mesh position={[0, 0.17, 0]} raycast={() => null}>
        <boxGeometry args={[0.34, 0.34, 0.07]} />
        <meshStandardMaterial color="#e8c27a" metalness={0.6} roughness={0.3} emissive="#6b4d10" emissiveIntensity={0.6} />
      </mesh>
      <mesh position={[0, 0.17, 0]} rotation-y={Math.PI / 2} raycast={() => null}>
        <boxGeometry args={[0.34, 0.34, 0.07]} />
        <meshStandardMaterial color="#e8c27a" metalness={0.6} roughness={0.3} emissive="#6b4d10" emissiveIntensity={0.6} />
      </mesh>
      <group>
        <mesh position={[0, 0.95, 0]} raycast={() => null}>
          <sphereGeometry args={[0.55, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#f3f7fd" roughness={0.8} emissive="#c8323c" emissiveIntensity={0.25} side={THREE.DoubleSide} />
        </mesh>
        <mesh geometry={lines} raycast={() => null}>
          <meshBasicMaterial color="#e8eef8" />
        </mesh>
      </group>
      <mesh position={[0, 0.2, 0]} raycast={() => null}>
        <sphereGeometry args={[0.42, 16, 12]} />
        <meshBasicMaterial ref={glow} color={[1.1, 0.8, 0.4]} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      {/* tap target: only once it has landed */}
      <mesh
        position={[0, 0.25, 0]}
        onClick={(e) => {
          if (e.delta > 6 || !landed.current) return;
          e.stopPropagation();
          void openGift();
        }}
        onPointerOver={hover ? () => landed.current && (document.body.style.cursor = "pointer") : undefined}
        onPointerOut={hover ? () => (document.body.style.cursor = "") : undefined}
      >
        <sphereGeometry args={[0.9, 12, 10]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
    </group>
  );
}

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
