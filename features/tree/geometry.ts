// Procedural placeholder tree (DEMO). Pure functions, deterministic by seed, no three.js import,
// so the same data drives rendering, picking and tests. Units: meters, Y-up, ground at y=0, +Z front.

export const TREE = {
  height: 3.1, // top of foliage
  foliageBase: 0.38,
  radius: 1.22,
  starY: 3.22,
} as const;

export function rng(seed: number) {
  // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Foliage silhouette radius at height y. */
export function radiusAt(y: number) {
  const t = Math.min(1, Math.max(0, (y - TREE.foliageBase) / (TREE.height - TREE.foliageBase)));
  return TREE.radius * Math.pow(1 - t, 1.05);
}

export type Foliage = {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  tips: Float32Array;
  count: number;
};

/** Branch-structured point cloud: tiers of drooping fronds plus a dark inner fill for density. */
export function buildFoliage(seed = 7, density = 1): Foliage {
  const r = rng(seed);
  const pos: number[] = [];
  const col: number[] = [];
  const size: number[] = [];
  const tip: number[] = [];
  const push = (x: number, y: number, z: number, s: number, c: [number, number, number], sz: number) => {
    pos.push(x, y, z);
    col.push(...c);
    size.push(sz);
    tip.push(s);
  };

  const tiers = 17;
  for (let i = 0; i < tiers; i++) {
    const tt = i / (tiers - 1);
    const y = TREE.foliageBase + 0.05 + Math.pow(tt, 0.92) * (TREE.height - TREE.foliageBase - 0.12);
    const rTier = radiusAt(y) * 1.08 + 0.06;
    const branches = Math.round((7 + rTier * 22) * Math.sqrt(density));
    const offset = r() * Math.PI * 2;
    for (let b = 0; b < branches; b++) {
      const a = offset + (b / branches) * Math.PI * 2 + (r() - 0.5) * 0.35;
      const len = rTier * (0.78 + 0.3 * r());
      const droop = 0.22 * len + 0.05;
      const pts = Math.round((60 + len * 170) * density);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let k = 0; k < pts; k++) {
        const s = Math.pow(r(), 0.8);
        const radial = s * len;
        const lat = (r() - 0.5) * (0.03 + 0.26 * s * len);
        const yy = y + 0.12 * s * len - droop * s * s + (r() - 0.5) * 0.06 * (0.4 + s);
        const x = ca * radial - sa * lat;
        const z = sa * radial + ca * lat;
        const v = 0.78 + 0.4 * r();
        let c: [number, number, number];
        if (s > 0.72 && r() < 0.03) {
          c = [0.62 * v, 0.66 * v, 0.6 * v]; // frost tip
        } else {
          const hue = r() * 0.04;
          c = [
            (0.008 + 0.07 * s * s) * v,
            (0.045 + 0.2 * s) * v,
            (0.022 + hue + 0.07 * s) * v,
          ];
        }
        push(x, yy, z, s, c, (0.015 + 0.012 * r()) * (1.15 - 0.3 * s));
      }
    }
  }

  // inner fill so the cloud reads as a solid mass
  const fill = Math.round(9000 * density);
  for (let i = 0; i < fill; i++) {
    const y = TREE.foliageBase + r() * (TREE.height - TREE.foliageBase - 0.1);
    const a = r() * Math.PI * 2;
    const rr = radiusAt(y) * 0.72 * Math.sqrt(r());
    const v = 0.6 + 0.4 * r();
    push(Math.cos(a) * rr, y, Math.sin(a) * rr, 0.1, [0.008 * v, 0.04 * v, 0.022 * v], 0.045);
  }

  return {
    positions: new Float32Array(pos),
    colors: new Float32Array(col),
    sizes: new Float32Array(size),
    tips: new Float32Array(tip),
    count: size.length,
  };
}

export type Garland = { positions: Float32Array; phases: Float32Array; slots: Float32Array; count: number };

/** Spiral fairy-light garland hugging the silhouette. `slots` picks a palette color per bulb. */
export function buildGarland(seed = 11, count = 460, turns = 6.5): Garland {
  const r = rng(seed);
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const slots = new Float32Array(count);
  const y0 = TREE.foliageBase + 0.1;
  const y1 = TREE.height - 0.28;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const a = t * turns * Math.PI * 2;
    const y = y0 + Math.pow(t, 0.85) * (y1 - y0) - 0.05 * Math.abs(Math.sin(a * 4));
    const rr = radiusAt(y) * 0.98 + 0.04;
    positions.set([Math.cos(a) * rr, y, Math.sin(a) * rr], i * 3);
    phases[i] = r();
    slots[i] = Math.floor(r() * 4);
  }
  return { positions, phases, slots, count };
}

export type Region = "front" | "right" | "back" | "left";
export type Band = "low" | "mid" | "high";
export type Anchor = {
  key: string;
  position: [number, number, number];
  normal: [number, number, number];
  region: Region;
  band: Band;
  size: "sm" | "md" | "lg";
};

/** Area-weighted golden-angle sockets on the cone surface (stable keys a001…). */
export function buildAnchors(count = 160): Anchor[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const top = TREE.height - 0.22;
  const span = top - (TREE.foliageBase + 0.12);
  const slope = TREE.radius / (TREE.height - TREE.foliageBase);
  const out: Anchor[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const y = top - span * Math.sqrt(t); // lateral cone area grows with distance² from apex
    const a = i * golden;
    const rr = radiusAt(y) * 0.97 + 0.05;
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    const n = normalize([Math.cos(a), slope, Math.sin(a)]);
    const deg = (Math.atan2(x, z) * 180) / Math.PI; // 0 = +Z front
    const region: Region =
      Math.abs(deg) <= 45 ? "front" : Math.abs(deg) >= 135 ? "back" : deg > 0 ? "right" : "left";
    const h = (y - TREE.foliageBase) / (TREE.height - TREE.foliageBase);
    out.push({
      key: `a${String(i + 1).padStart(3, "0")}`,
      position: [round(x), round(y), round(z)],
      normal: n.map(round) as [number, number, number],
      region,
      band: h < 0.34 ? "low" : h < 0.67 ? "mid" : "high",
      size: rr < 0.4 ? "sm" : rr < 0.8 ? "md" : "lg",
    });
  }
  return out;
}

export function nearestAnchor(
  anchors: Anchor[],
  p: [number, number, number],
  isTaken: (key: string) => boolean = () => false,
): Anchor | null {
  let best: Anchor | null = null;
  let bestD = Infinity;
  for (const a of anchors) {
    if (isTaken(a.key)) continue;
    const dx = a.position[0] - p[0];
    const dy = a.position[1] - p[1];
    const dz = a.position[2] - p[2];
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}

/** Decorative demo baubles (part of the placeholder tree, not user ornaments). */
export function buildBaubles(seed = 23, count = 46) {
  const r = rng(seed);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const top = TREE.height - 0.35;
  const span = top - (TREE.foliageBase + 0.1);
  return Array.from({ length: count }, (_, i) => {
    const t = (i + r() * 0.8) / count;
    const y = top - span * Math.sqrt(t);
    const a = i * golden + 1.3 + r() * 0.4;
    const rr = radiusAt(y) * 0.9 + 0.02;
    return {
      position: [Math.cos(a) * rr, y - 0.03, Math.sin(a) * rr] as [number, number, number],
      scale: 0.042 + 0.035 * r() * (0.4 + (1 - y / TREE.height)),
      slot: Math.floor(r() * 4),
    };
  });
}

function normalize(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
const round = (n: number) => Math.round(n * 1e4) / 1e4;
