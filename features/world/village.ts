// The snowman village around the tree: a pure, deterministic layout (same seed → same village),
// plus the ground height field and how lively the village is on a given Advent day.
import { rng } from "@/features/tree/geometry";

export const WORLD = {
  /** footpath circling the tree */
  ring: 8.4,
  /** direction to the visible moon: low (~12°) so it sits in frame from the default camera */
  moonDir: [-0.36, 0.21, -0.91] as [number, number, number],
  /** moonlight for shadows: same bearing, higher, so shadows fall short and soft instead of across the foreground */
  shadowDir: [-0.42, 0.62, -0.66] as [number, number, number],
  /** ground mesh: size (m) and segments, shared by the mesh and meshHeight() */
  groundSize: 110,
  groundSegs: 220,
};

// angles on the ring (0 = +x, +π/2 = +z toward the default camera). Behind the tree is -π/2.
export const MARKET = { angle: -Math.PI / 2 + 0.85, radius: 10.6 };
export const POND = { angle: -Math.PI / 2 - 0.95, radius: 12.2, size: 2.4 };
export const CAROL = { angle: -Math.PI / 2 + 2.1, radius: 9.4 };

/** 0..1 village liveliness: builds up through December, busiest 15–18 Dec, then settles. */
export function activity(day: number) {
  if (day <= 0) return 0.15;
  if (day < 15) return 0.15 + (0.85 * (day - 1)) / 14;
  if (day <= 18) return 1;
  return 0.75;
}
export const villagerCount = (act: number, low: boolean) => Math.round((low ? 0.5 : 1) * (6 + 42 * act));

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const polar = (angle: number, radius: number): [number, number] => [Math.cos(angle) * radius, Math.sin(angle) * radius];

function hash2(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, z: number) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Snow surface height: soft wind drifts, flat under the tree, packed along the path, rising to hills far out. */
export function groundHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  const drift = vnoise(x * 0.16, z * 0.16) * 0.5 + vnoise(x * 0.45 + 7, z * 0.45 - 3) * 0.2 + vnoise(x * 1.3, z * 1.3) * 0.05;
  const path = Math.exp(-((r - WORLD.ring) ** 2) / 0.5);
  const [px, pz] = polar(POND.angle, POND.radius);
  const pond = 1 - smooth(POND.size * 0.9, POND.size + 1.2, Math.hypot(x - px, z - pz));
  let h = (drift - 0.35) * 0.55 * smooth(1.8, 4.5, r) * (1 - 0.85 * path);
  h = h * (1 - pond) - 0.04 * pond;
  return h + smooth(22, 50, r) * 3.2 * (0.6 + 0.4 * vnoise(x * 0.05, z * 0.05));
}

/** Height of the actual (triangulated) ground mesh at x,z — what decals must sit on. */
export function meshHeight(x: number, z: number) {
  const step = WORLD.groundSize / WORLD.groundSegs;
  const half = WORLD.groundSize / 2;
  const gx = (x + half) / step;
  const gz = (z + half) / step;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const at = (i: number, j: number) => groundHeight(i * step - half, j * step - half);
  // PlaneGeometry splits each quad along the same diagonal; match it
  if (fx + fz <= 1) return at(ix, iz) + (at(ix + 1, iz) - at(ix, iz)) * fx + (at(ix, iz + 1) - at(ix, iz)) * fz;
  return at(ix + 1, iz + 1) + (at(ix, iz + 1) - at(ix + 1, iz + 1)) * (1 - fx) + (at(ix + 1, iz) - at(ix + 1, iz + 1)) * (1 - fz);
}

export type Hut = { x: number; z: number; rot: number; w: number; d: number; h: number; wall: string; seed: number };
export type Stall = { x: number; z: number; rot: number; kind: "gingerbread" | "cocoa" | "ornaments" };
export type Villager = {
  role: "walk" | "carry" | "shop" | "skate" | "carol" | "build";
  seed: number;
  /** role params: ring angle / pond radius / stall+slot / caroler slot / hut index */
  a: number;
  b: number;
  speed: number;
  scale: number;
  hat: string;
  scarf: string;
};

const WALLS = ["#8a2b2b", "#2e5240", "#5a3a26", "#d9cbb0", "#2c4a6e", "#7a2430", "#4a3222"];
export const ACCENTS = ["#c8323c", "#2f7a4f", "#e8c27a", "#8fc3ec", "#f4f1ea", "#b8323a"];
const ROLES: Villager["role"][] = ["walk", "shop", "skate", "carry", "carol", "build", "walk", "shop", "carry", "skate", "carol", "walk"];

const angDist = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** rotation.y that turns an object's +z front to face the tree at the origin */
export const faceCenter = (x: number, z: number) => Math.atan2(-x, -z);

export function buildVillage(seed = 2025, maxVillagers = 48) {
  const r = rng(seed);
  const huts: Hut[] = [];
  const N = 17;
  for (let i = 0; i < N; i++) {
    const angle = (i / N) * Math.PI * 2 + (r() - 0.5) * 0.18;
    const radius = 11.8 + r() * 4.2;
    const w = 2.3 + r() * 1.0;
    const d = 2.0 + r() * 0.7;
    const h = 1.6 + r() * 0.5;
    const wall = WALLS[Math.floor(r() * WALLS.length)];
    if (angDist(angle, MARKET.angle) < 0.5 || angDist(angle, POND.angle) < 0.55) continue;
    const [x, z] = polar(angle, radius);
    huts.push({ x, z, rot: faceCenter(x, z) + (r() - 0.5) * 0.3, w, d, h, wall, seed: Math.floor(r() * 1e6) });
  }

  const stalls: Stall[] = (["gingerbread", "cocoa", "ornaments"] as const).map((kind, i) => {
    const angle = MARKET.angle + (i - 1) * 0.3;
    const [x, z] = polar(angle, MARKET.radius);
    return { x, z, rot: faceCenter(x, z), kind };
  });

  const lamps: [number, number][] = [];
  for (let a = 0; a < Math.PI * 2; a += 0.42) {
    if (angDist(a, POND.angle) < 0.3) continue;
    lamps.push(polar(a + 0.1, WORLD.ring + 0.95));
  }

  const pines: { x: number; z: number; s: number; rot: number }[] = [];
  const pr = rng(seed + 1);
  for (let i = 0; i < 170; i++) {
    const angle = pr() * Math.PI * 2;
    const radius = 18 + Math.sqrt(pr()) * 24;
    const [x, z] = polar(angle, radius);
    pines.push({ x, z, s: 0.9 + pr() * 1.6, rot: pr() * 6.28 });
  }
  for (let i = 0; i < 30; i++) {
    const angle = pr() * Math.PI * 2;
    const radius = 11 + pr() * 6;
    const [x, z] = polar(angle, radius);
    const clear =
      huts.every((h) => Math.hypot(h.x - x, h.z - z) > 2.6) &&
      stalls.every((s) => Math.hypot(s.x - x, s.z - z) > 2.4) &&
      Math.hypot(x - polar(POND.angle, POND.radius)[0], z - polar(POND.angle, POND.radius)[1]) > POND.size + 1.2 &&
      angDist(angle, CAROL.angle) > 0.25;
    if (clear) pines.push({ x, z, s: 0.55 + pr() * 0.5, rot: pr() * 6.28 });
  }

  // distant cabins: warm windows far out in the hills
  const far: [number, number, number][] = [];
  const fr = rng(seed + 2);
  for (let c = 0; c < 26; c++) {
    const angle = fr() * Math.PI * 2;
    const radius = 30 + fr() * 14;
    const [cx, cz] = polar(angle, radius);
    const n = 1 + Math.floor(fr() * 3);
    for (let k = 0; k < n; k++) far.push([cx + (fr() - 0.5) * 1.2, groundHeight(cx, cz) + 0.4 + fr() * 0.6, cz + (fr() - 0.5) * 1.2]);
  }

  // villagers: index i always gets the same role and params, so a busier day only *adds* villagers
  const villagers: Villager[] = [];
  for (let i = 0; i < maxVillagers; i++) {
    const v = rng(1000 + i * 7919);
    const role = ROLES[i % ROLES.length];
    const a =
      role === "skate" ? 0.5 + v() * 1.5 : role === "shop" ? Math.floor(v() * 3) : role === "build" ? Math.floor(v() * huts.length) : v() * Math.PI * 2;
    villagers.push({
      role,
      seed: i,
      a,
      b: v(),
      speed: (0.35 + v() * 0.35) * (v() < 0.5 ? -1 : 1),
      scale: 0.8 + v() * 0.35,
      hat: ACCENTS[Math.floor(v() * ACCENTS.length)],
      scarf: ACCENTS[Math.floor(v() * ACCENTS.length)],
    });
  }

  return { huts, stalls, lamps, pines, far, villagers, pond: polar(POND.angle, POND.radius), carol: polar(CAROL.angle, CAROL.radius) };
}
export type Village = ReturnType<typeof buildVillage>;

/** Footprints walking in from the path to the front of the tree (left foot, right foot…). */
export function buildFootprints(spacing = 0.32) {
  const pts: [number, number][] = [
    [-8.3, 1.2],
    [-6.2, 2.4],
    [-4.0, 2.7],
    [-2.4, 2.2],
    [-1.35, 1.5],
  ];
  // sample a Catmull-Rom through pts by arc length
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const dense: [number, number][] = [];
  for (let s = 0; s < pts.length - 1; s++) {
    const p0 = pts[Math.max(0, s - 1)];
    const p1 = pts[s];
    const p2 = pts[s + 1];
    const p3 = pts[Math.min(pts.length - 1, s + 2)];
    for (let k = 0; k < 40; k++) {
      const t = k / 40;
      dense.push([cr(p0[0], p1[0], p2[0], p3[0], t), cr(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  dense.push(pts[pts.length - 1]);
  const prints: { x: number; z: number; rot: number }[] = [];
  let acc = 0;
  let side = 1;
  for (let i = 1; i < dense.length; i++) {
    const [x0, z0] = dense[i - 1];
    const [x1, z1] = dense[i];
    acc += Math.hypot(x1 - x0, z1 - z0);
    if (acc < spacing) continue;
    acc = 0;
    const tx = x1 - x0;
    const tz = z1 - z0;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    prints.push({ x: x1 + nx * 0.085 * side, z: z1 + nz * 0.085 * side, rot: Math.atan2(tx, tz) });
    side = -side;
  }
  return prints;
}
