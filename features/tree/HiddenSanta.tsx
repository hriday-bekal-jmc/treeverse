"use client";

// A tiny Santa hiding inside the tree. From outside the needles hide him (and the tree's invisible tap shell
// catches taps first), so you have to zoom in among the branches to spot and tap him. His lantern twinkles
// now and then through the gaps as a clue.
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { hideSanta, useViewer } from "@/stores/viewer";
import { SANTA_SIZE, santaSpot } from "./santa";

const RED = "#b3202c";
const WHITE = "#f4f1ea";
const SKIN = "#f0c8a8";
const BURST = 28;

export function HiddenSanta({ motion }: { motion: boolean }) {
  const seed = useViewer((s) => s.santa.seed);
  const foundAt = useViewer((s) => s.santa.foundAt);
  useEffect(() => {
    if (useViewer.getState().santa.seed !== 0) return;
    // ?santa=<seed> pins the hiding spot (testing, or sharing "find him here" later)
    const pinned = Number(new URLSearchParams(location.search).get("santa"));
    hideSanta(Number.isInteger(pinned) && pinned > 0 ? pinned : undefined);
  }, []);
  const spot = useMemo(() => santaSpot(seed), [seed]);

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const wave = useRef<THREE.Group>(null);
  const lantern = useRef<THREE.MeshBasicMaterial>(null);
  const burst = useRef<THREE.InstancedMesh>(null);
  const dirs = useMemo(
    () =>
      Array.from({ length: BURST }, (_, i) => {
        const a = (i / BURST) * Math.PI * 2;
        const up = 0.4 + ((i * 7) % 5) * 0.15;
        return new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize().multiplyScalar(0.5 + ((i * 3) % 4) * 0.12);
      }),
    [],
  );
  const burstColors = useMemo(() => ["#ffd890", "#ff8a8a", "#a8e0ff", "#b8ffcf"], []);
  useEffect(() => {
    const c = new THREE.Color();
    for (let i = 0; i < BURST; i++) burst.current!.setColorAt(i, c.set(burstColors[i % burstColors.length]).multiplyScalar(2.2));
    burst.current!.instanceColor!.needsUpdate = true;
  }, [burstColors]);
  const o = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    const t = motion ? state.clock.elapsedTime : 0;
    const age = foundAt === null ? -1 : (performance.now() - foundAt) / 1000;
    if (!root.current || !body.current || !head.current || !wave.current || !lantern.current || !burst.current) return;

    if (age < 0) {
      // hiding: breathes, leans out to peek every few seconds, looks around
      const peek = THREE.MathUtils.smoothstep(Math.sin(t * 0.9), 0.55, 0.95);
      body.current.rotation.z = peek * 0.32 * Math.sign(Math.sin(t * 0.45));
      body.current.position.y = 0;
      body.current.rotation.y = 0;
      head.current.rotation.y = Math.sin(t * 0.7) * 0.5;
      wave.current.rotation.z = 0.5;
      // the lantern clue: a soft warm pulse, with a brief brighter twinkle every ~7 s
      const tw = Math.exp(-(((t % 7) - 0.3) ** 2) * 18);
      lantern.current.color.setRGB(1.6 + 2.4 * tw, 1.05 + 1.4 * tw, 0.45 + 0.5 * tw);
    } else {
      // found! a happy hop with a spin, then he keeps waving
      const hop = motion ? Math.abs(Math.sin(age * 7)) * Math.exp(-age * 1.6) * 0.5 : 0;
      body.current.position.y = hop;
      body.current.rotation.y = motion ? Math.min(age / 0.9, 1) * Math.PI * 2 : 0;
      body.current.rotation.z = 0;
      head.current.rotation.y = 0;
      wave.current.rotation.z = 2.4 + (motion ? Math.sin(t * 9) * 0.35 : 0);
      lantern.current.color.setRGB(3.2, 2.2, 0.9);
    }

    // sparkle burst from where he stands
    const show = age >= 0 && age < 1.8 && motion;
    burst.current.visible = show;
    if (show) {
      for (let i = 0; i < BURST; i++) {
        const d = dirs[i];
        o.position.set(d.x * age, d.y * age - 0.35 * age * age + 0.6, d.z * age);
        o.scale.setScalar(0.05 * (1 - age / 1.8));
        o.updateMatrix();
        burst.current.setMatrixAt(i, o.matrix);
      }
      burst.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={root} position={spot.position} rotation-y={spot.yaw} scale={SANTA_SIZE}>
      <group ref={body}>
        {/* boots */}
        {[-0.09, 0.09].map((x) => (
          <mesh key={x} position={[x, 0.04, 0.03]} raycast={() => null}>
            <boxGeometry args={[0.12, 0.08, 0.2]} />
            <meshStandardMaterial color="#14161c" roughness={0.5} />
          </mesh>
        ))}
        {/* coat, trim, belt + buckle */}
        <mesh position={[0, 0.33, 0]} scale={[1, 1.1, 0.95]} raycast={() => null}>
          <sphereGeometry args={[0.26, 20, 16]} />
          <meshStandardMaterial color={RED} roughness={0.75} />
        </mesh>
        <mesh position={[0, 0.12, 0]} rotation-x={Math.PI / 2} raycast={() => null}>
          <torusGeometry args={[0.19, 0.05, 8, 24]} />
          <meshStandardMaterial color={WHITE} roughness={0.95} />
        </mesh>
        <mesh position={[0, 0.33, 0]} raycast={() => null}>
          <cylinderGeometry args={[0.262, 0.262, 0.06, 24]} />
          <meshStandardMaterial color="#1b1209" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.33, 0.25]} raycast={() => null}>
          <boxGeometry args={[0.08, 0.07, 0.03]} />
          <meshStandardMaterial color="#e8c27a" metalness={0.6} roughness={0.3} />
        </mesh>
        {/* head: face, beard, nose, eyes, hat with brim and pompom */}
        <group ref={head} position={[0, 0.66, 0]}>
          <mesh raycast={() => null}>
            <sphereGeometry args={[0.13, 18, 14]} />
            <meshStandardMaterial color={SKIN} roughness={0.7} />
          </mesh>
          <mesh position={[0, -0.07, 0.06]} scale={[1, 1.05, 0.75]} raycast={() => null}>
            <sphereGeometry args={[0.12, 16, 12]} />
            <meshStandardMaterial color={WHITE} roughness={0.95} />
          </mesh>
          <mesh position={[0, 0.0, 0.13]} raycast={() => null}>
            <sphereGeometry args={[0.028, 10, 8]} />
            <meshStandardMaterial color="#e8968a" roughness={0.6} />
          </mesh>
          {[-0.045, 0.045].map((x) => (
            <mesh key={x} position={[x, 0.04, 0.115]} raycast={() => null}>
              <sphereGeometry args={[0.014, 8, 6]} />
              <meshStandardMaterial color="#14161c" />
            </mesh>
          ))}
          <mesh position={[0, 0.1, 0]} rotation-x={Math.PI / 2} raycast={() => null}>
            <torusGeometry args={[0.12, 0.035, 8, 20]} />
            <meshStandardMaterial color={WHITE} roughness={0.95} />
          </mesh>
          <mesh position={[0, 0.24, -0.04]} rotation-x={-0.45} raycast={() => null}>
            <coneGeometry args={[0.12, 0.3, 16]} />
            <meshStandardMaterial color={RED} roughness={0.75} />
          </mesh>
          <mesh position={[0, 0.35, -0.12]} raycast={() => null}>
            <sphereGeometry args={[0.04, 10, 8]} />
            <meshStandardMaterial color={WHITE} roughness={0.95} />
          </mesh>
        </group>
        {/* left arm holds the lantern; right arm waves once he's found */}
        <group position={[-0.24, 0.45, 0]} rotation-z={-0.35}>
          <mesh position={[0, -0.12, 0]} raycast={() => null}>
            <capsuleGeometry args={[0.05, 0.16, 4, 8]} />
            <meshStandardMaterial color={RED} roughness={0.75} />
          </mesh>
          <mesh position={[0.02, -0.3, 0.04]} raycast={() => null}>
            <boxGeometry args={[0.08, 0.1, 0.08]} />
            <meshStandardMaterial color="#3b2a1e" roughness={0.6} />
          </mesh>
          <mesh position={[0.02, -0.3, 0.04]} raycast={() => null}>
            <sphereGeometry args={[0.035, 10, 8]} />
            <meshBasicMaterial ref={lantern} color={[1.6, 1.05, 0.45]} toneMapped={false} />
          </mesh>
        </group>
        <group ref={wave} position={[0.24, 0.45, 0]} rotation-z={0.5}>
          <mesh position={[0, -0.12, 0]} raycast={() => null}>
            <capsuleGeometry args={[0.05, 0.16, 4, 8]} />
            <meshStandardMaterial color={RED} roughness={0.75} />
          </mesh>
          <mesh position={[0, -0.25, 0]} raycast={() => null}>
            <sphereGeometry args={[0.05, 10, 8]} />
            <meshStandardMaterial color={WHITE} roughness={0.9} />
          </mesh>
        </group>
      </group>

      {/* generous invisible tap target (~0.15 m) */}
      <mesh
        position={[0, 0.45, 0]}
        onClick={(e) => {
          if (e.delta > 6) return; // a drag, not a tap
          e.stopPropagation();
          const s = useViewer.getState().santa;
          if (s.foundAt === null) useViewer.getState().set({ santa: { ...s, foundAt: performance.now() } });
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => (document.body.style.cursor = "")}
      >
        <sphereGeometry args={[0.85, 12, 10]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>

      <instancedMesh ref={burst} args={[undefined, undefined, BURST]} visible={false} frustumCulled={false} raycast={() => null}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
