// The snowman village around the tree: a pure, deterministic layout (same seed → same village),
// plus the ground height field and how lively the village is on a given Advent day.
import { rng } from "@/features/tree/geometry";

export const WORLD = {
  /** the town square around the tree; its edge is a lamp-lit ring */
  plaza: 7,
  /** street width (m) */
  street: 2.4,
  /** direction to the visible moon: low (~12°) so it sits in frame from the default camera */
  moonDir: [-0.36, 0.21, -0.91] as [number, number, number],
  /** moonlight for shadows: same bearing, higher, so shadows fall short and soft instead of across the foreground */
  shadowDir: [-0.42, 0.62, -0.66] as [number, number, number],
  /** ground mesh: size (m) and segments, shared by the mesh and meshHeight() */
  groundSize: 110,
  groundSegs: 220,
};

// angles around the tree (0 = +x, +π/2 = +z toward the default camera). Behind the tree is -π/2.
export const POND = { angle: -Math.PI / 2 - 0.8, radius: 13, size: 2.4 };
export const PADDOCK = { angle: -Math.PI / 2 + 1.0, radius: 16, w: 5.6, d: 4.2 };
export const CAROL = { angle: -Math.PI / 2 - 0.6, radius: 6.1 };

/** 0..1 village liveliness: builds up through December, busiest 15–18 Dec, then settles. */
export function activity(day: number) {
  if (day <= 0) return 0.15;
  if (day < 15) return 0.15 + (0.85 * (day - 1)) / 14;
  if (day <= 18) return 1;
  return 0.75;
}
export const villagerCount = (act: number, low: boolean) => Math.round((low ? 0.5 : 1) * (6 + 42 * act));
export const elfCount = (act: number, low: boolean) => Math.round((low ? 0.5 : 1) * (4 + 14 * act));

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

/* ───────── streets: gently bending lanes radiating from the square ───────── */

export type Street = { name: string; pts: [number, number][]; acc: number[]; length: number };

function makeStreet(name: string, angle: number, bend: number, length: number): Street {
  const pts: [number, number][] = [polar(angle, WORLD.plaza - 0.6)];
  const acc = [0];
  for (let s = 1; s <= length; s++) {
    const head = angle + bend * (s / length);
    const [x, z] = pts[s - 1];
    pts.push([x + Math.cos(head), z + Math.sin(head)]);
    acc.push(s);
  }
  return { name, pts, acc, length };
}

/** 0 main street (shops → Santa's workshop), 1 market lane, 2 west lane, 3 south lane */
export const STREETS: Street[] = [
  makeStreet("main", -Math.PI / 2 + 0.3, 0.16, 22),
  makeStreet("market", 0.42, -0.3, 24),
  makeStreet("west", Math.PI - 0.3, 0.26, 24),
  makeStreet("south", Math.PI / 2 + 0.75, -0.24, 20),
];

/** point + unit tangent at arc length s along a street (clamped) */
export function streetAt(st: Street, s: number) {
  const c = Math.min(Math.max(s, 0), st.length - 1e-6);
  const i = Math.floor(c);
  const f = c - i;
  const [x0, z0] = st.pts[i];
  const [x1, z1] = st.pts[i + 1];
  const tx = x1 - x0;
  const tz = z1 - z0;
  const l = Math.hypot(tx, tz) || 1;
  return { x: x0 + tx * f, z: z0 + tz * f, tx: tx / l, tz: tz / l };
}

/** distance from x,z to the nearest street centreline (and that street's index) */
export function streetDist(x: number, z: number) {
  let d = Infinity;
  let idx = 0;
  STREETS.forEach((st, k) => {
    const e = streetDistTo(st, x, z);
    if (e < d) [d, idx] = [e, k];
  });
  return { d, idx };
}

/** Street bounds, for skipping streets that are nowhere near a point. */
const BOXES = STREETS.map((st) => {
  const xs = st.pts.map((p) => p[0]);
  const zs = st.pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
});

/** streetDist(x, z).d when it is under `max`, else Infinity. The ground mesh asks this ~100k times at load, and
 *  most of the ground is far from every street: the bounds test skips those without walking each street. */
export function streetDistWithin(x: number, z: number, max: number) {
  let d = Infinity;
  STREETS.forEach((st, k) => {
    const [x0, z0, x1, z1] = BOXES[k];
    if (x < x0 - max || x > x1 + max || z < z0 - max || z > z1 + max) return;
    d = Math.min(d, streetDistTo(st, x, z));
  });
  return d < max ? d : Infinity;
}

/** 0..1: how much x,z is packed street/square (1) vs. loose drifted snow (0) */
export function pathMask(x: number, z: number) {
  const r = Math.hypot(x, z);
  const half = WORLD.street / 2;
  const street = 1 - smooth(half - 0.25, half + 0.55, streetDistWithin(x, z, half + 0.55));
  const plaza = (1 - smooth(WORLD.plaza - 0.4, WORLD.plaza + 0.4, r)) * smooth(2.2, 3.4, r);
  return Math.max(street, plaza);
}

/** Snow surface height: soft wind drifts, flat under the tree, packed flat on streets, rising to hills far out. */
export function groundHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  const drift = vnoise(x * 0.16, z * 0.16) * 0.5 + vnoise(x * 0.45 + 7, z * 0.45 - 3) * 0.2 + vnoise(x * 1.3, z * 1.3) * 0.05;
  const path = pathMask(x, z);
  const [px, pz] = polar(POND.angle, POND.radius);
  const pond = 1 - smooth(POND.size * 0.9, POND.size + 1.2, Math.hypot(x - px, z - pz));
  let h = (drift - 0.35) * 0.55 * smooth(1.8, 4.5, r) * (1 - 0.9 * path);
  h = h * (1 - pond) - 0.04 * pond;
  return h + smooth(30, 55, r) * 3.2 * (0.6 + 0.4 * vnoise(x * 0.05, z * 0.05));
}

let grid: Float32Array | null = null;
/** Height of the actual (triangulated) ground mesh at x,z — what decals and walkers must sit on. */
export function meshHeight(x: number, z: number) {
  const N = WORLD.groundSegs + 1;
  const step = WORLD.groundSize / WORLD.groundSegs;
  const half = WORLD.groundSize / 2;
  if (!grid) {
    // ponytail: one-off ~50k groundHeight() calls on first use, then O(1) lookups per walker per frame
    grid = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) grid[j * N + i] = groundHeight(i * step - half, j * step - half);
  }
  const g = grid;
  const gx = Math.min(Math.max((x + half) / step, 0), N - 1.001);
  const gz = Math.min(Math.max((z + half) / step, 0), N - 1.001);
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const at = (i: number, j: number) => g[j * N + i];
  // PlaneGeometry splits each quad along the same diagonal; match it
  if (fx + fz <= 1) return at(ix, iz) + (at(ix + 1, iz) - at(ix, iz)) * fx + (at(ix, iz + 1) - at(ix, iz)) * fz;
  return at(ix + 1, iz + 1) + (at(ix, iz + 1) - at(ix + 1, iz + 1)) * (1 - fx) + (at(ix + 1, iz) - at(ix + 1, iz + 1)) * (1 - fz);
}

export type ShopKind = "bakery" | "toys" | "cocoa" | "gifts";
export type Hut = {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  wall: string;
  seed: number;
  kind: "house" | ShopKind | "workshop" | "stable";
  /** Kenney cabin: cells along the front (each cell is `S` m; always 2 cells deep) */
  cells: number;
  S: number;
};

/** footprint of a kit cabin of n cells at scale S: log corners stick out 0.2 cells, eaves 0.28 cells */
export const cabinSize = (cells: number, S: number) => ({ w: (cells + 0.4) * S, d: 2.56 * S, h: S });
export type Stall = { x: number; z: number; rot: number; kind: "gingerbread" | "cocoa" | "ornaments" };
/** a spot in front of a counter or shop window where shoppers gather */
export type Front = { x: number; z: number; rot: number; w: number };
export type Villager = {
  role: "walk" | "plaza" | "carry" | "shop" | "skate" | "carol" | "build";
  seed: number;
  /** role params: street index / pond radius / front index / caroler slot / house index */
  a: number;
  b: number;
  /** sideways offset on the street */
  c: number;
  speed: number;
  scale: number;
  hat: string;
  scarf: string;
};
export type Elf = { role: "haul" | "hammer" | "wrap"; seed: number; b: number; c: number; speed: number; hat: string; gift: string };

/** wood tints multiplied over the kit's log texture, so neighbouring cabins differ */
const WALLS = ["#ffffff", "#f0c8b8", "#c8d2e0", "#ffe2c0", "#d0dcc4", "#e8c0c0", "#b8a89a"];
export const ACCENTS = ["#c8323c", "#2f7a4f", "#e8c27a", "#8fc3ec", "#f4f1ea", "#b8323a"];
const ROLES: Villager["role"][] = ["walk", "shop", "plaza", "skate", "carry", "carol", "build", "walk", "shop", "carry", "plaza", "skate", "carol", "walk"];
const SHOPS: ShopKind[] = ["bakery", "toys", "cocoa", "gifts"];

/** rotation.y that turns an object's +z front to face the tree at the origin */
export const faceCenter = (x: number, z: number) => Math.atan2(-x, -z);
/** rotation.y that turns +z to face direction (fx, fz) */
const facing = (fx: number, fz: number) => Math.atan2(fx, fz);
export const footprint = (h: { w: number; d: number }) => Math.hypot(h.w, h.d) / 2;

export function buildVillage(seed = 2025, maxVillagers = 48, maxElves = 18) {
  const r = rng(seed);
  const huts: Hut[] = [];
  const stalls: Stall[] = [];
  const fronts: Front[] = [];
  const half = WORLD.street / 2;
  const [px, pz] = polar(POND.angle, POND.radius);
  const [kx, kz] = polar(PADDOCK.angle, PADDOCK.radius);
  const paddockR = Math.hypot(PADDOCK.w, PADDOCK.d) / 2 + 0.6;

  /** circle-vs-everything clearance test for a new lot of radius rad at x,z */
  const free = (x: number, z: number, rad: number, own = -1) =>
    Math.hypot(x, z) - rad > WORLD.plaza + 0.6 &&
    STREETS.every((st, k) => k === own || streetDistTo(st, x, z) > half + rad + 0.3) &&
    Math.hypot(x - px, z - pz) > POND.size + 1.4 + rad &&
    Math.hypot(x - kx, z - kz) > paddockR + rad &&
    huts.every((o) => Math.hypot(o.x - x, o.z - z) > footprint(o) + rad - 0.35) &&
    stalls.every((o) => Math.hypot(o.x - x, o.z - z) > 1.3 + rad);

  // Santa's workshop closes the main street, looking back down it toward the tree
  {
    const st = STREETS[0];
    const e = streetAt(st, st.length);
    const { w, d, h } = cabinSize(4, 2);
    huts.push({ x: e.x + e.tx * (d / 2 + 0.6), z: e.z + e.tz * (d / 2 + 0.6), rot: facing(-e.tx, -e.tz), w, d, h, wall: "#f0c8b8", seed: 77, kind: "workshop", cells: 4, S: 2 });
  }
  // stable beside the paddock, door toward the paddock
  {
    const [sx, sz] = polar(PADDOCK.angle + 0.02, PADDOCK.radius + PADDOCK.d / 2 + 2.4);
    huts.push({ x: sx, z: sz, rot: faceCenter(sx, sz), ...cabinSize(3, 1.3), wall: "#e8a890", seed: 78, kind: "stable", cells: 3, S: 1.3 });
  }

  // lots along both sides of every street, fronts facing the street; shops first on the main street, stalls on the market lane
  STREETS.forEach((st, k) => {
    for (const side of [-1, 1]) {
      let s = 1.2 + r() * 1.2;
      let n = 0;
      while (s < st.length - 2) {
        const shop = k === 0 && n < 2 ? SHOPS[(side < 0 ? 0 : 2) + n] : null;
        const stall = k === 1 && side > 0 && n < 4;
        const cells = shop ? 3 : r() < 0.45 ? 3 : 2;
        const S = shop ? 1.4 : 1.25 + r() * 0.2;
        const cab = cabinSize(cells, S);
        const w = stall ? 2.2 : cab.w;
        const d = stall ? 1.3 : cab.d;
        const h = cab.h;
        const p = streetAt(st, s + w / 2);
        const nx = -p.tz * side;
        const nz = p.tx * side;
        const off = half + (stall ? 0.7 : 0.9 + r() * 0.4) + d / 2;
        const x = p.x + nx * off;
        const z = p.z + nz * off;
        const rot = facing(-nx, -nz);
        const skip = !shop && !stall && r() < 0.14; // the odd empty lot or alley
        if (!skip && free(x, z, stall ? 1.2 : footprint({ w, d }), k)) {
          if (stall) {
            stalls.push({ x, z, rot, kind: (["gingerbread", "cocoa", "ornaments"] as const)[n % 3] });
            fronts.push({ x, z, rot, w: 1.6 });
          } else {
            huts.push({ x, z, rot, w, d, h, wall: WALLS[Math.floor(r() * WALLS.length)], seed: Math.floor(r() * 1e6), kind: shop ?? "house", cells, S });
            if (shop) fronts.push({ x, z, rot, w: w * 0.7 });
          }
          n++;
        }
        s += w + 0.7 + r() * 1.6;
      }
    }
  });

  // cottages tucked between the lanes, facing the square
  const cr = rng(seed + 3);
  for (let i = 0, kept = 0; i < 60 && kept < 12; i++) {
    const [x, z] = polar(cr() * Math.PI * 2, 10 + cr() * 14);
    const S = 1.2 + cr() * 0.15;
    const cab = cabinSize(2, S);
    if (!free(x, z, footprint(cab) + 0.4)) continue;
    huts.push({ x, z, rot: faceCenter(x, z) + (cr() - 0.5) * 0.6, ...cab, wall: WALLS[Math.floor(cr() * WALLS.length)], seed: Math.floor(cr() * 1e6), kind: "house", cells: 2, S });
    kept++;
  }

  // street lamps: alternate sides every ~5.5 m; a ring of them around the square, gaps at the street mouths
  const lamps: [number, number][] = [];
  STREETS.forEach((st) => {
    for (let s = 2, side = 1; s < st.length - 1; s += 5.5, side = -side) {
      const p = streetAt(st, s);
      lamps.push([p.x - p.tz * side * (half + 0.35), p.z + p.tx * side * (half + 0.35)]);
    }
  });
  const mouths = STREETS.map((st) => Math.atan2(st.pts[1][1], st.pts[1][0]));
  for (let a = 0; a < Math.PI * 2; a += 0.42) {
    if (mouths.some((m) => Math.abs(Math.atan2(Math.sin(a - m), Math.cos(a - m))) < 0.22)) continue;
    lamps.push(polar(a, WORLD.plaza + 0.35));
  }

  // pines: forest out in the hills, small ones in the gaps of town
  const pines: { x: number; z: number; s: number; rot: number }[] = [];
  const pr = rng(seed + 1);
  const pineFree = (x: number, z: number, rad: number) =>
    streetDist(x, z).d > half + rad + 0.4 && free(x, z, rad) && huts.every((o) => Math.hypot(o.x - x, o.z - z) > footprint(o) + rad + 0.5);
  for (let i = 0; i < 260 && pines.length < 150; i++) {
    const [x, z] = polar(pr() * Math.PI * 2, 27 + Math.sqrt(pr()) * 18);
    const s = 0.9 + pr() * 1.6;
    if (pineFree(x, z, 0.5 * s)) pines.push({ x, z, s, rot: pr() * 6.28 });
  }
  for (let i = 0; i < 120; i++) {
    const [x, z] = polar(pr() * Math.PI * 2, 9 + pr() * 18);
    const s = 0.55 + pr() * 0.55;
    if (pineFree(x, z, 0.7 * s)) pines.push({ x, z, s, rot: pr() * 6.28 });
  }

  // distant cabins: warm windows far out in the hills
  const far: [number, number, number][] = [];
  const fr = rng(seed + 2);
  for (let c = 0; c < 26; c++) {
    const [cx, cz] = polar(fr() * Math.PI * 2, 33 + fr() * 12);
    const n = 1 + Math.floor(fr() * 3);
    for (let k = 0; k < n; k++) far.push([cx + (fr() - 0.5) * 1.2, groundHeight(cx, cz) + 0.4 + fr() * 0.6, cz + (fr() - 0.5) * 1.2]);
  }

  const houses = huts.map((h, i) => (h.kind === "house" ? i : -1)).filter((i) => i >= 0);

  // villagers: index i always gets the same role and params, so a busier day only *adds* villagers
  const villagers: Villager[] = [];
  for (let i = 0; i < maxVillagers; i++) {
    const v = rng(1000 + i * 7919);
    const role = ROLES[i % ROLES.length];
    const a =
      role === "skate"
        ? 0.5 + v() * 1.5
        : role === "shop"
          ? Math.floor(v() * fronts.length)
          : role === "build"
            ? houses[Math.floor(v() * houses.length)]
            : Math.floor(v() * STREETS.length);
    villagers.push({
      role,
      seed: i,
      a,
      b: v(),
      c: (v() - 0.5) * 1.3,
      speed: (0.35 + v() * 0.35) * (v() < 0.5 ? -1 : 1),
      scale: 0.8 + v() * 0.35,
      hat: ACCENTS[Math.floor(v() * ACCENTS.length)],
      scarf: ACCENTS[Math.floor(v() * ACCENTS.length)],
    });
  }

  // elves: haul presents down the main street, hammer outside the workshop, wrap at the gift shop
  const elves: Elf[] = [];
  for (let i = 0; i < maxElves; i++) {
    const v = rng(5000 + i * 104729);
    elves.push({
      role: (["haul", "hammer", "haul", "wrap", "haul", "hammer"] as const)[i % 6],
      seed: i,
      b: v(),
      c: (v() - 0.5) * 1.4,
      speed: (0.7 + v() * 0.4) * (v() < 0.5 ? -1 : 1),
      hat: v() < 0.5 ? "#c8323c" : "#2f7a4f",
      gift: ACCENTS[Math.floor(v() * ACCENTS.length)],
    });
  }

  const workshop = huts[0];
  const gifts = huts.find((h) => h.kind === "gifts") ?? workshop;
  return {
    huts,
    stalls,
    fronts,
    lamps,
    pines,
    far,
    villagers,
    elves,
    workshop,
    gifts,
    pond: [px, pz] as [number, number],
    paddock: { x: kx, z: kz, rot: faceCenter(kx, kz) },
    carol: polar(CAROL.angle, CAROL.radius),
  };
}
export type Village = ReturnType<typeof buildVillage>;

export function streetDistTo(st: Street, x: number, z: number) {
  let best = Infinity;
  for (let i = 0; i < st.pts.length - 1; i++) {
    const [ax, az] = st.pts[i];
    const [bx, bz] = st.pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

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
