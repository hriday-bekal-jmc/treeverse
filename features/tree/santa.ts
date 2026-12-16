// The Santa hunt: ten Santas, the same spots for everyone, so the leaderboard is fair. Five hide inside the
// tree (zoom in among the branches; the needles near the camera fade so you can look inside), five around
// the town (zoom toward a spot to travel there).
import { radiusAt, rng } from "./geometry";
import { buildVillage, groundHeight } from "@/features/world/village";

export { SANTA_COUNT } from "@/lib/game";
export const SANTA_SIZE = 0.17; // m tall inside the tree: small enough to hide, big enough to tap once you're inside

export type SantaSpot = { id: number; position: [number, number, number]; yaw: number; scale: number; where: string };

/** A spot well inside the silhouette at height y; faces outward, looking at whoever peeks in. */
function inTree(seed: number, y: number) {
  const r = rng(seed);
  const angle = r() * Math.PI * 2;
  const rad = radiusAt(y) * (0.42 + r() * 0.18);
  const x = Math.cos(angle) * rad;
  const z = Math.sin(angle) * rad;
  return { position: [x, y - SANTA_SIZE / 2, z] as [number, number, number], yaw: Math.atan2(x, z) };
}

const onGround = (x: number, z: number, lift = 0): [number, number, number] => [x, groundHeight(x, z) + lift, z];
const facingTree = (x: number, z: number) => Math.atan2(-x, -z);

let spots: SantaSpot[] | null = null;

export function santaSpots(): SantaSpot[] {
  if (spots) return spots;
  const v = buildVillage();
  const w = v.workshop;
  const [fx, fz] = [Math.sin(w.rot), Math.cos(w.rot)]; // the workshop's front faces back down the street
  // beside a market stall on the lane toward the front-right
  const st = v.stalls[1] ?? v.stalls[0];
  const [sx, sz] = [st.x + Math.cos(st.rot) * 1.35, st.z - Math.sin(st.rot) * 1.35];
  const [px, pz] = v.pond;
  const away = Math.hypot(px, pz);
  const T = SANTA_SIZE;
  const town = 0.34;
  spots = [
    { id: 1, ...inTree(101, 0.78), scale: T, where: "low in the tree" },
    { id: 2, ...inTree(202, 1.2), scale: T, where: "inside the tree" },
    { id: 3, ...inTree(303, 1.62), scale: T, where: "inside the tree" },
    { id: 4, ...inTree(404, 2.05), scale: T, where: "high in the tree" },
    { id: 5, ...inTree(505, 2.3), scale: T * 0.85, where: "near the top" },
    // behind the presents at the back of the tree
    { id: 6, position: [-0.32, 0, -1.2], yaw: Math.atan2(-0.32, -1.2), scale: 0.2, where: "behind the presents" },
    // the hardest one: tucked behind Santa's workshop at the far end of the main street, peeking round a back
    // corner. Not drawn from the tree (too far), and the building hides him until you walk round its side
    { id: 7, position: onGround(w.x - fx * (w.d / 2 + 0.3) + fz * (w.w / 2 - 0.3), w.z - fz * (w.d / 2 + 0.3) - fx * (w.w / 2 - 0.3)), yaw: w.rot + Math.PI, scale: town, where: "behind Santa's workshop" },
    // out on the frozen pond, on the far side
    { id: 8, position: onGround(px + (px / away) * 1.6, pz + (pz / away) * 1.6, 0.02), yaw: facingTree(px, pz), scale: town, where: "on the pond" },
    // with the reindeer
    { id: 9, position: onGround(v.paddock.x + 1.2, v.paddock.z - 0.6), yaw: v.paddock.rot, scale: town, where: "in the reindeer paddock" },
    { id: 10, position: onGround(sx, sz), yaw: st.rot, scale: town * 0.85, where: "by the market stalls" },
  ];
  return spots;
}
