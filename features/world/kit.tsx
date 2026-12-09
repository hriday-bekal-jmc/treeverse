"use client";

// Kenney "Holiday Kit" (CC0, www.kenney.nl) — public/models/kenney. Every model shares one colour-atlas texture,
// so the whole town can be merged/instanced against a single material.
import { useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const KIT_PIECES = [
  "cabin-wall",
  "cabin-wall-wreath",
  "cabin-window-a",
  "cabin-window-b",
  "cabin-window-large",
  "cabin-doorway",
  "cabin-overhang-door-rotate",
  "cabin-door-rotate",
  "cabin-corner-logs",
  "cabin-wall-roof",
  "cabin-roof-snow",
  "cabin-roof-snow-chimney",
  "cabin-roof-top",
  "snowman",
  "snowman-hat",
  "reindeer",
  "tree-snow-a",
  "tree-snow-b",
  "tree-snow-c",
  "lantern",
  "bench",
  "sled",
  "sled-long",
  "snow-pile",
  "snow-bunker",
  "rocks-medium",
  "rocks-small",
  "candy-cane-red",
  "candy-cane-green",
  "nutcracker",
  "gingerbread-man",
  "gingerbread-woman",
  "present-a-cube",
  "present-b-cube",
  "present-a-round",
  "train-locomotive",
  "train-tender",
  "train-wagon",
  "train-wagon-logs",
  "wreath-decorated",
] as const;
export type KitName = (typeof KIT_PIECES)[number] | "cabin-wall-roof-mirror";

// one list, preloaded and loaded under the same cache key ([loader, ...urls]): preloading each URL on its own
// made useGLTF(list) miss the cache and download every model a second time
const URLS = KIT_PIECES.map((n) => `/models/kenney/${n}.glb`);
useGLTF.preload(URLS);

/** One clean geometry per model (child nodes such as doors and lids baked in; only position/normal/uv kept). */
function flatten(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = new THREE.BufferGeometry();
    for (const a of ["position", "normal", "uv"]) g.setAttribute(a, m.geometry.getAttribute(a).clone());
    if (m.geometry.index) g.setIndex(m.geometry.index.clone());
    g.applyMatrix4(m.matrixWorld);
    parts.push(g);
  });
  const g = parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
  return g;
}

/** a left-right mirrored copy (winding flipped so it isn't inside-out) */
function mirrorX(src: THREE.BufferGeometry) {
  const g = src.clone();
  g.scale(-1, 1, 1);
  const idx = g.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const b = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, b);
  }
  return g;
}

export type Kit = {
  geo: Record<KitName, THREE.BufferGeometry>;
  /** plain atlas material (instanced, animated things) */
  mat: THREE.MeshStandardMaterial;
  /** same, multiplied by a per-vertex tint (merged town: each house gets its own wood tone) */
  tinted: THREE.MeshStandardMaterial;
};

// One Kit for every canvas (landing + viewer stay mounted together): geometry is built once, and three.js
// uploads it to each canvas's GL context on its own.
const kits = new WeakMap<object, Kit>();
function kitFor(gltfs: { scene: THREE.Object3D }[]): Kit {
  const hit = kits.get(gltfs[0]);
  if (hit) return hit;
  const geo = {} as Record<KitName, THREE.BufferGeometry>;
  KIT_PIECES.forEach((n, i) => (geo[n] = flatten(gltfs[i].scene)));
  geo["cabin-wall-roof-mirror"] = mirrorX(geo["cabin-wall-roof"]);
  // every Kenney model uses the same colormap.png; take the first one's texture
  let map: THREE.Texture | null = null;
  gltfs[0].scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.map && !map) map = m.map;
  });
  const base = { map, roughness: 0.85, metalness: 0, envMapIntensity: 0.35 };
  const kit = { geo, mat: new THREE.MeshStandardMaterial(base), tinted: new THREE.MeshStandardMaterial({ ...base, vertexColors: true }) };
  kits.set(gltfs[0], kit);
  return kit;
}

export function useKit(): Kit {
  const gltfs = useGLTF(URLS);
  return useMemo(() => kitFor(gltfs), [gltfs]);
}

/** Build-once cache for heavy static geometry shared by both canvases (keyed by kit + a variant string). */
const built = new WeakMap<Kit, Map<string, unknown>>();
export function buildOnce<T>(kit: Kit, variant: string, make: () => T): T {
  let m = built.get(kit);
  if (!m) built.set(kit, (m = new Map()));
  if (!m.has(variant)) m.set(variant, make());
  return m.get(variant) as T;
}

/** Collects static kit placements and merges them into one tinted mesh (one draw call for every cabin). */
export class KitBuilder {
  parts: THREE.BufferGeometry[] = [];
  constructor(private kit: Kit) {}
  add(name: KitName, m: THREE.Matrix4, tint = "#ffffff") {
    const g = this.kit.geo[name].clone().applyMatrix4(m);
    const c = new THREE.Color(tint);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(col, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
  }
  merge() {
    const g = mergeGeometries(this.parts)!;
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return g;
  }
}
