// Hidden Santa: a tiny Santa tucked inside the foliage at a random spot each visit (session only, nothing stored).
// You only see him by zooming into the tree; the needles near the camera fade so you can look inside.
import { radiusAt, rng } from "./geometry";

export const SANTA_SIZE = 0.17; // m tall: small enough to hide, big enough to tap once you're inside

/** Where Santa hides for a given seed: well inside the silhouette, between the lower and upper branches. */
export function santaSpot(seed: number) {
  const r = rng(seed);
  const y = 0.7 + r() * 1.35;
  const angle = r() * Math.PI * 2;
  const depth = 0.42 + r() * 0.18; // fraction of the silhouette radius at that height
  const rad = radiusAt(y) * depth;
  const x = Math.cos(angle) * rad;
  const z = Math.sin(angle) * rad;
  // stands on a branch, faces outward so he's looking at whoever peeks in
  return { position: [x, y - SANTA_SIZE / 2, z] as [number, number, number], yaw: Math.atan2(x, z) };
}



