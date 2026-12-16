"use client";

// Ornaments people have hung (from the server), one per branch socket. Tapping the tree near one selects
// its branch, and the card shows who hung it and their message.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useGame } from "@/stores/game";
import { useViewer } from "@/stores/viewer";
import { santaSpots } from "./santa";
import type { OrnamentKind } from "@/lib/game";
import { buildAnchors } from "./geometry";

const anchorByKey = new Map(buildAnchors().map((a) => [a.key, a]));

const SIZE = { sm: 0.034, md: 0.044, lg: 0.054 };
const KINDS: OrnamentKind[] = ["bauble", "star", "bell"];

function bauble() {
  const cap = new THREE.CylinderGeometry(0.22, 0.22, 0.25, 12).translate(0, 1, 0);
  const loop = new THREE.TorusGeometry(0.14, 0.04, 6, 12).translate(0, 1.2, 0);
  return mergeGeometries([new THREE.SphereGeometry(1, 24, 16), cap, loop].map((g) => g.toNonIndexed()))!;
}

function star() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.5 : 1.25;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.08, bevelSegments: 2 }).center();
}

function bell() {
  const pts = [
    [0, -0.95],
    [0.95, -0.95],
    [0.9, -0.75],
    [0.7, -0.3],
    [0.55, 0.3],
    [0.5, 0.65],
    [0.3, 0.9],
    [0, 0.95],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const clapper = new THREE.SphereGeometry(0.2, 10, 8).translate(0, -1.05, 0);
  return mergeGeometries([new THREE.LatheGeometry(pts, 24), clapper].map((g) => g.toNonIndexed()))!;
}

export function UserOrnaments() {
  const ornaments = useGame((s) => s.ornaments);
  const geos = useMemo(() => ({ bauble: bauble(), star: star(), bell: bell() }), []);
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ metalness: 0.35, roughness: 0.28, envMapIntensity: 1.6 });
    // a soft glow in each ornament's own colour, so they read at night
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\ntotalEmissiveRadiance += vColor.rgb * 0.35;\n#endif",
      );
    };
    return m;
  }, []);
  const meshes = useRef<Partial<Record<OrnamentKind, THREE.InstancedMesh | null>>>({});

  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    const counts = { bauble: 0, star: 0, bell: 0 };
    for (const orn of Object.values(ornaments)) {
      const a = anchorByKey.get(orn.anchor_key);
      const m = meshes.current[orn.kind];
      if (!a || !m) continue;
      const s = SIZE[a.size];
      const [nx, , nz] = a.normal;
      // hangs just outside the needles, a little below its socket, facing out
      o.position.set(a.position[0] + nx * 0.03, a.position[1] - s * 0.9, a.position[2] + nz * 0.03);
      o.lookAt(o.position.x + nx, o.position.y, o.position.z + nz);
      o.scale.setScalar(s);
      o.updateMatrix();
      const i = counts[orn.kind]++;
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.set(orn.color));
    }
    for (const k of KINDS) {
      const m = meshes.current[k];
      if (!m) continue;
      m.count = counts[k];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }, [ornaments]);

  return KINDS.map((k) => (
    <instancedMesh
      key={k}
      ref={(m) => {
        meshes.current[k] = m;
      }}
      args={[geos[k], mat, 160]}
      castShadow
      frustumCulled={false}
      raycast={() => null}
    />
  ));
}

const TAG_NEAR = 2.2; // m: name tags only once you've come up to that part of the tree
const TAG_MAX = 6;
const TAG_CLEAR = 70; // px kept between a tag and a Santa you can see

/** just under the ornament, clear of the needles */
const tagAt = (a: { position: [number, number, number]; normal: [number, number, number]; size: keyof typeof SIZE }): [number, number, number] => [
  a.position[0] + a.normal[0] * 0.03,
  a.position[1] - SIZE[a.size] * 2.6,
  a.position[2] + a.normal[2] * 0.03,
];

/**
 * Who hung what: a small name under each ornament, only when you're close and it faces you (not through the
 * tree), a handful at a time. Tags never take a tap, and one that would sit on a Santa you can see stays hidden.
 * The selected ornament's card already says who, so its tag steps aside.
 */
export function OrnamentTags() {
  const ornaments = useGame((s) => s.ornaments);
  const found = useGame((s) => s.found);
  const layout = useGame((s) => s.layout);
  const group = useRef<THREE.Group>(null);
  const [shown, setShown] = useState<string[]>([]);
  const last = useRef("");
  const tick = useRef(1);
  // drawn from the same distances HiddenSantas uses (tree Santas only up close)
  const santas = useMemo(
    () => santaSpots(layout).filter((s) => !found.includes(s.id)).map((s) => ({ at: new THREE.Vector3(...s.position), near: s.near })),
    [found, layout],
  );
  const p = useMemo(() => new THREE.Vector3(), []);
  const q = useMemo(() => new THREE.Vector3(), []);
  const to = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, size }, dt) => {
    if ((tick.current += dt) < 0.25 || !group.current) return; // a few checks a second is plenty
    tick.current = 0;
    const v = useViewer.getState();
    const seen = santas.filter((s) => s.at.distanceTo(camera.position) < s.near).map((s) => s.at.clone().project(camera));
    const near: [number, string][] = [];
    if (v.introAt === null)
      for (const o of Object.values(ornaments)) {
        const a = anchorByKey.get(o.anchor_key);
        if (!a || o.anchor_key === v.selected) continue;
        group.current.localToWorld(p.set(...tagAt(a)));
        const d = p.distanceTo(camera.position);
        if (d > TAG_NEAR) continue;
        to.subVectors(camera.position, p).setY(0).normalize();
        if (to.x * a.normal[0] + to.z * a.normal[2] < 0.2) continue; // round the far side of the tree
        q.copy(p).project(camera);
        if (seen.some((s) => Math.hypot(((s.x - q.x) * size.width) / 2, ((s.y - q.y) * size.height) / 2) < TAG_CLEAR)) continue;
        near.push([d, o.anchor_key]);
      }
    const next = near.sort((x, y) => x[0] - y[0]).slice(0, TAG_MAX).map((x) => x[1]);
    if (next.join() !== last.current) {
      last.current = next.join();
      setShown(next);
    }
  });

  return (
    <group ref={group}>
      {shown.map((k) => {
        const o = ornaments[k];
        const a = anchorByKey.get(k);
        if (!o || !a) return null;
        return (
          <Html key={k} center pointerEvents="none" zIndexRange={[5, 0]} position={tagAt(a)}>
            <span className="tag-in block max-w-28 select-none truncate whitespace-nowrap rounded-full bg-night/65 px-2 py-0.5 text-[10px] leading-4 text-snow/90 backdrop-blur-sm">
              {o.name}
            </span>
          </Html>
        );
      })}
    </group>
  );
}
