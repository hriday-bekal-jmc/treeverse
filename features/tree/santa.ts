// The Santa hunt: ten Santas, the same spots for everyone, so the leaderboard is fair. There are two sets of
// spots; the admin picks which one is live (switching starts everyone's count again). Tree Santas hide among the
// branches (zoom in; the needles near the camera fade so you can look inside), town ones around the village
// (zoom toward a spot to travel there).
import { radiusAt, rng } from "./geometry";
import { POND, buildVillage, groundHeight, type Village } from "@/features/world/village";

export { SANTA_COUNT } from "@/lib/game";
export const SANTA_SIZE = 0.17; // m tall inside the tree: small enough to hide, big enough to tap once you're inside

export type SantaLayout = 1 | 2;
export type SantaSpot = {
  id: number;
  position: [number, number, number];
  yaw: number;
  scale: number;
  /** drawn only when the camera is this close (m): each Santa is ~20 draw calls, ten add up on phones */
  near: number;
  where: string;
};

const INSIDE = 4.5; // tree Santas inside the needles: invisible from further out anyway
const SURFACE = 9; // peeking out of the needles: visible from the opening view
const TOWN = 28;

/** A spot well inside the silhouette at height y; faces outward, looking at whoever peeks in. */
function inTree(seed: number, y: number) {
  const r = rng(seed);
  return treeAt(r() * Math.PI * 2, y, 0.42 + r() * 0.18);
}

/** In the tree at angle a (0 = +x, π/2 = front, toward the opening camera), `depth` of the way out to the needles' surface. */
function treeAt(a: number, y: number, depth: number) {
  const rad = radiusAt(y) * depth;
  const [x, z] = [Math.cos(a) * rad, Math.sin(a) * rad];
  return { position: [x, y - SANTA_SIZE / 2, z] as [number, number, number], yaw: Math.atan2(x, z) };
}

const onGround = (x: number, z: number, lift = 0): [number, number, number] => [x, groundHeight(x, z) + lift, z];
const facingTree = (x: number, z: number) => Math.atan2(-x, -z);
const deg = (d: number) => (d * Math.PI) / 180;

/** On the plaza at angle a, in front of the bench there (benches sit 5.6 m out) */
function plaza(a: number) {
  const [x, z] = [Math.cos(a) * 4.8, Math.sin(a) * 4.8];
  return { position: onGround(x, z), yaw: facingTree(x, z) };
}

/** Behind a building, peeking round one of its back corners (side ±1); hidden from its front */
function behind(h: Village["huts"][number], side: 1 | -1) {
  const [fx, fz] = [Math.sin(h.rot), Math.cos(h.rot)]; // its front
  const back = h.d / 2 + 0.3;
  const across = (h.w / 2 - 0.3) * side;
  return { position: onGround(h.x - fx * back + fz * across, h.z - fz * back - fx * across), yaw: h.rot + Math.PI };
}

const cache = new Map<SantaLayout, SantaSpot[]>();

export function santaSpots(layout: SantaLayout = 1): SantaSpot[] {
  if (!cache.has(layout)) cache.set(layout, layout === 1 ? set1() : set2());
  return cache.get(layout)!;
}

/** The first hunt (Dec 2026, before the contest) */
function set1(): SantaSpot[] {
  const v = buildVillage();
  // beside a market stall on the lane toward the front-right
  const st = v.stalls[1] ?? v.stalls[0];
  const [sx, sz] = [st.x + Math.cos(st.rot) * 1.35, st.z - Math.sin(st.rot) * 1.35];
  const [px, pz] = v.pond;
  const away = Math.hypot(px, pz);
  const T = SANTA_SIZE;
  const town = 0.34;
  return [
    { id: 1, ...inTree(101, 0.78), scale: T, near: INSIDE, where: "low in the tree" },
    { id: 2, ...inTree(202, 1.2), scale: T, near: INSIDE, where: "inside the tree" },
    { id: 3, ...inTree(303, 1.62), scale: T, near: INSIDE, where: "inside the tree" },
    { id: 4, ...inTree(404, 2.05), scale: T, near: INSIDE, where: "high in the tree" },
    { id: 5, ...inTree(505, 2.3), scale: T * 0.85, near: INSIDE, where: "near the top" },
    // behind the presents at the back of the tree
    { id: 6, position: [-0.32, 0, -1.2], yaw: Math.atan2(-0.32, -1.2), scale: 0.2, near: TOWN, where: "behind the presents" },
    // the hardest one: behind Santa's workshop at the far end of the main street, peeking round a back corner
    { id: 7, ...behind(v.workshop, 1), scale: town, near: TOWN, where: "behind Santa's workshop" },
    // out on the frozen pond, on the far side
    { id: 8, position: onGround(px + (px / away) * 1.6, pz + (pz / away) * 1.6, 0.02), yaw: facingTree(px, pz), scale: town, near: TOWN, where: "on the pond" },
    // with the reindeer
    { id: 9, position: onGround(v.paddock.x + 1.2, v.paddock.z - 0.6), yaw: v.paddock.rot, scale: town, near: TOWN, where: "in the reindeer paddock" },
    { id: 10, position: onGround(sx, sz), yaw: st.rot, scale: town * 0.85, near: TOWN, where: "by the market stalls" },
  ];
}

/**
 * The contest: three easy ones to get you hooked (on the plaza and peeking out of the tree, all near the opening
 * view), four medium (inside the tree halfway, or a short walk into town), three hard (deep in the tree, or tucked
 * behind a building).
 */
function set2(): SantaSpot[] {
  const v = buildVillage();
  const T = SANTA_SIZE;
  const town = 0.34;
  const [px, pz] = v.pond;
  const toTree = Math.hypot(px, pz);
  const pond = onGround(px - (px / toTree) * (POND.size + 0.8), pz - (pz / toTree) * (POND.size + 0.8), 0.02);
  const bakery = v.huts.find((h) => h.kind === "bakery") ?? v.huts[1];
  return [
    // easy
    { id: 1, ...plaza(deg(56.5)), scale: town, near: TOWN, where: "plaza, front-right bench" },
    { id: 2, ...treeAt(deg(115), 1.0, 0.82), scale: T * 1.15, near: SURFACE, where: "peeking out of the tree, front-left" },
    { id: 3, ...plaza(deg(191.5)), scale: town, near: TOWN, where: "plaza, left bench" },
    // medium
    { id: 4, ...treeAt(deg(268), 1.45, 0.6), scale: T, near: INSIDE, where: "halfway into the tree, at the back" },
    { id: 5, position: pond, yaw: facingTree(pond[0], pond[2]), scale: town, near: TOWN, where: "at the frozen pond's near edge" },
    // across the market lane from its last stall
    { id: 6, position: onGround(20.4, 5.6), yaw: facingTree(20.4, 5.6), scale: town, near: TOWN, where: "market lane, past the stalls" },
    { id: 7, ...treeAt(deg(40), 1.9, 0.6), scale: T * 0.9, near: INSIDE, where: "halfway into the tree, high front-right" },
    // hard
    { id: 8, ...treeAt(deg(290), 0.75, 0.45), scale: T, near: INSIDE, where: "deep in the tree, low at the back" },
    { id: 9, ...behind(bakery, 1), scale: town, near: TOWN, where: "behind the bakery" },
    { id: 10, ...behind(v.workshop, -1), scale: town, near: TOWN, where: "behind Santa's workshop" },
  ];
}
