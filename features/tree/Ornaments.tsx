"use client";

// Ornaments people have hung (from the server), one per branch socket. Tapping the tree near one selects
// its branch, and the card shows who hung it and their message.
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useGame } from "@/stores/game";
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
