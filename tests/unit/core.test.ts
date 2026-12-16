import { describe, expect, it } from "vitest";
import { TREE, buildAnchors, buildFoliage, nearestAnchor, radiusAt } from "@/features/tree/geometry";
import { adventDay, daysUntilChristmas, snowCoverage } from "@/lib/event";
import { buildFlake, seedFromText } from "@/features/tree/snowflake";
import { buildChain, buildSnowTufts } from "@/features/tree/geometry";

describe("anchors", () => {
  const anchors = buildAnchors();

  it("are stable, unique and deterministic", () => {
    expect(anchors).toHaveLength(160);
    expect(new Set(anchors.map((a) => a.key)).size).toBe(160);
    expect(anchors[0].key).toBe("a001");
    expect(buildAnchors()).toEqual(anchors);
  });

  it("sit on the silhouette within tree bounds, with unit normals", () => {
    for (const a of anchors) {
      const [x, y, z] = a.position;
      expect(y).toBeGreaterThan(TREE.foliageBase);
      expect(y).toBeLessThan(TREE.height);
      expect(Math.hypot(x, z)).toBeCloseTo(radiusAt(y) * 0.97 + 0.05, 2);
      expect(Math.hypot(...a.normal)).toBeCloseTo(1, 3);
    }
  });

  it("cover every side and height band", () => {
    for (const r of ["front", "right", "back", "left"]) expect(anchors.some((a) => a.region === r)).toBe(true);
    for (const b of ["low", "mid", "high"]) expect(anchors.some((a) => a.band === b)).toBe(true);
  });

  it("snap to nearest free anchor", () => {
    const a = anchors[42];
    expect(nearestAnchor(anchors, a.position)?.key).toBe(a.key);
    expect(nearestAnchor(anchors, a.position, (k) => k === a.key)?.key).not.toBe(a.key);
    expect(nearestAnchor(anchors, a.position, () => true)).toBeNull();
  });
});

describe("foliage", () => {
  it("is deterministic and scales with density", () => {
    const hi = buildFoliage(7, 1);
    expect(buildFoliage(7, 1).positions).toEqual(hi.positions);
    expect(buildFoliage(7, 0.5).count).toBeLessThan(hi.count);
    expect(hi.positions.length).toBe(hi.count * 3);
  });
});

describe("daysUntilChristmas (Asia/Tokyo)", () => {
  const tz = "Asia/Tokyo";
  it("counts by Tokyo calendar date, not UTC", () => {
    expect(daysUntilChristmas(new Date("2026-12-07T00:00:00Z"), tz)).toBe(18);
    // Tokyo midnight Dec 1 = Nov 30 15:00 UTC (spec §16)
    expect(daysUntilChristmas(new Date("2026-11-30T14:59:59Z"), tz)).toBe(25);
    expect(daysUntilChristmas(new Date("2026-11-30T15:00:00Z"), tz)).toBe(24);
  });
  it("is 0 on Christmas and rolls to next year after", () => {
    expect(daysUntilChristmas(new Date("2026-12-24T15:00:00Z"), tz)).toBe(0);
    expect(daysUntilChristmas(new Date("2026-12-25T15:00:00Z"), tz)).toBe(364);
  });
});

describe("snow build-up", () => {
  const tz = "Asia/Tokyo";
  it("follows the Tokyo Advent day", () => {
    expect(adventDay(new Date("2026-11-30T14:59:00Z"), tz)).toBe(0);
    expect(adventDay(new Date("2026-11-30T15:00:00Z"), tz)).toBe(1);
    expect(adventDay(new Date("2026-12-30T00:00:00Z"), tz)).toBe(25);
    expect(adventDay(new Date("2027-01-05T00:00:00Z"), tz)).toBe(25);
    expect(snowCoverage(0)).toBeCloseTo(0.3);
    expect(snowCoverage(25)).toBe(1);
  });

  it("tufts reveal progressively by order", () => {
    const t = buildSnowTufts(buildFoliage(7, 0.3).sites);
    const visible = (c: number) => t.order.filter((o) => o < c).length;
    expect(visible(0)).toBe(0);
    expect(visible(0.5)).toBeGreaterThan(t.count * 0.3);
    expect(visible(1.01)).toBe(t.count);
  });
});

describe("snowflakes", () => {
  it("are deterministic per text and differ between texts", () => {
    const a = buildFlake(seedFromText("Hot cocoa for everyone"));
    expect(buildFlake(seedFromText("Hot cocoa for everyone"))).toEqual(a);
    expect(buildFlake(seedFromText("Hot cocoa for everyone!"))).not.toEqual(a);
  });
  it("stay inside the unit disc", () => {
    for (let s = 0; s < 200; s++)
      for (const g of buildFlake(s).segs)
        for (const [x, y] of [[g.x1, g.y1], [g.x2, g.y2]]) expect(Math.hypot(x, y)).toBeLessThanOrEqual(1.0001);
  });
  it("paper chain links are evenly spaced", () => {
    const links = buildChain();
    expect(links.length).toBeGreaterThan(100);
    const gaps = links.slice(1).map((l, i) => Math.hypot(...l.position.map((v, k) => v - links[i].position[k]) as [number, number, number]));
    for (const g of gaps) expect(g).toBeLessThan(0.07);
  });
});

it("shaders never sqrt a possibly-negative value (NaN on D3D -> bloom flashes the frame)", async () => {
  const S = await import("@/features/tree/shaders");
  const src = JSON.stringify(S);
  expect(src.match(/sqrt\((?!max\()/g) ?? []).toEqual([]);
  expect(src.match(/pow\((?!max\(|abs\(|clamp\()/g) ?? []).toEqual([]); // pow(negative, y) is NaN too
});

describe("entrance intro timeline", async () => {
  const { INTRO_DONE, INTRO_END, introSeconds, introState } = await import("@/features/tree/intro");
  it("starts with no snowflake and the tree dark, ends exactly at rest", () => {
    expect(introState(0)).toMatchObject({ appear: 0, lit: 0 });
    expect(introState(INTRO_END)).toBe(INTRO_DONE);
    expect(introState(null)).toBe(INTRO_DONE);
    expect(introSeconds(Infinity, 5000)).toBe(0); // waiting for first frame = held at t=0
  });
  it("light only starts once the snowflake is placed, then pours down from the top", () => {
    let prev = Infinity;
    for (let t = 0; t < INTRO_END; t += 0.05) {
      const s = introState(t);
      if (s.appear < 1) expect(s.lit).toBe(0);
      expect(s.line).toBeLessThanOrEqual(prev);
      prev = s.line;
    }
    expect(introState(0).line).toBeGreaterThan(3.1); // starts above the treetop: all dark
    expect(introState(INTRO_END - 0.01).line).toBeLessThan(0); // ends below the trunk: all lit
  });
});

describe("Santa hunt", async () => {
  const { santaSpots, SANTA_COUNT } = await import("@/features/tree/santa");
  const { radiusAt, TREE } = await import("@/features/tree/geometry");
  const { buildVillage, footprint } = await import("@/features/world/village");
  const v = buildVillage();
  const sets = [1, 2] as const;

  it("each set has ten fixed spots, numbered 1–10, the same for everyone", () => {
    for (const n of sets) {
      expect(santaSpots(n).map((s) => s.id)).toEqual(Array.from({ length: SANTA_COUNT }, (_, i) => i + 1));
      expect(santaSpots(n)).toBe(santaSpots(n));
    }
  });
  it("set 1 hasn't moved (players already found Santas there)", () => {
    const at = (id: number) => santaSpots(1)[id - 1].position.map((n) => +n.toFixed(2));
    expect(at(1)).toEqual([0.38, 0.7, 0.43]);
    expect(at(6)).toEqual([-0.32, 0, -1.2]);
    expect([at(7)[0], at(7)[2]]).toEqual([16.46, -30.07]);
    expect([at(10)[0], at(10)[2]]).toEqual([9.5, 6.85]);
  });
  it("tree Santas are inside the tree's silhouette", () => {
    for (const n of sets)
      for (const s of santaSpots(n).filter((s) => s.near < 10)) {
        const [x, y, z] = s.position;
        const mid = y + s.scale / 2;
        expect(mid).toBeGreaterThan(TREE.foliageBase + 0.2);
        expect(mid).toBeLessThan(TREE.height - 0.5);
        expect(Math.hypot(x, z)).toBeLessThan(radiusAt(mid) * 0.85);
      }
  });
  it("set 2's town Santas stand in the open, not inside a building", () => {
    for (const s of santaSpots(2).filter((s) => s.near > 10)) {
      const [x, , z] = s.position;
      for (const h of v.huts) {
        // in the hut's own frame: outside its walls
        const [fx, fz] = [Math.sin(h.rot), Math.cos(h.rot)];
        const along = (x - h.x) * fx + (z - h.z) * fz;
        const across = (x - h.x) * fz - (z - h.z) * fx;
        expect(Math.abs(along) > h.d / 2 || Math.abs(across) > h.w / 2).toBe(true);
        expect(Math.hypot(h.x - x, h.z - z)).toBeGreaterThan(footprint(h) * 0.6);
      }
      for (const st of v.stalls) expect(Math.hypot(st.x - x, st.z - z)).toBeGreaterThan(1.3);
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(39); // camera bounds are ±40
    }
  });
});

describe("village", async () => {
  const V = await import("@/features/world/village");
  it("liveliness builds through Advent, peaks 15–18 Dec, then settles", () => {
    expect(V.activity(0)).toBeLessThan(V.activity(5));
    expect(V.activity(5)).toBeLessThan(V.activity(14));
    for (const d of [15, 16, 17, 18]) expect(V.activity(d)).toBe(1);
    expect(V.activity(20)).toBeLessThan(1);
    expect(V.activity(20)).toBeGreaterThan(V.activity(8));
    expect(V.villagerCount(1, false)).toBeGreaterThan(V.villagerCount(V.activity(1), false));
  });
  it("is deterministic, and a busier day only adds villagers", () => {
    const a = V.buildVillage();
    const b = V.buildVillage();
    expect(b).toEqual(a);
    expect(V.buildVillage(2025, 10).villagers).toEqual(a.villagers.slice(0, 10));
  });
  it("lays the town out on streets: buildings off the roads, the square, pond, paddock and each other", () => {
    const v = V.buildVillage();
    const [px, pz] = v.pond;
    expect(v.huts.filter((h) => h.kind !== "house").map((h) => h.kind).sort()).toEqual(["bakery", "cocoa", "gifts", "stable", "toys", "workshop"]);
    expect(v.stalls.length).toBeGreaterThanOrEqual(3);
    expect(v.huts.length).toBeGreaterThan(25);
    v.huts.forEach((h, i) => {
      // every wall corner stays off every street
      for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        const lx = (sx * h.w) / 2;
        const lz = (sz * h.d) / 2;
        const x = h.x + Math.cos(h.rot) * lx + Math.sin(h.rot) * lz;
        const z = h.z - Math.sin(h.rot) * lx + Math.cos(h.rot) * lz;
        expect(V.streetDist(x, z).d).toBeGreaterThan(V.WORLD.street / 2);
      }
      expect(Math.hypot(h.x, h.z) - V.footprint(h)).toBeGreaterThan(V.WORLD.plaza + 0.5);
      expect(Math.hypot(h.x - px, h.z - pz)).toBeGreaterThan(V.POND.size + 1.4);
      expect(Math.hypot(h.x - v.paddock.x, h.z - v.paddock.z)).toBeGreaterThan(3);
      v.stalls.forEach((s) => expect(Math.hypot(h.x - s.x, h.z - s.z)).toBeGreaterThan(1.8));
      v.huts.slice(i + 1).forEach((o) => expect(Math.hypot(h.x - o.x, h.z - o.z)).toBeGreaterThan(V.footprint(h) + V.footprint(o) - 0.4));
    });
  });
  it("puts walkers on the streets and the elves' shops exist", () => {
    const v = V.buildVillage();
    for (const st of V.STREETS) for (let s = 0; s < st.length; s += 0.5) expect(V.pathMask(V.streetAt(st, s).x, V.streetAt(st, s).z)).toBeGreaterThan(0.95);
    expect(v.workshop.kind).toBe("workshop");
    expect(v.gifts.kind).toBe("gifts");
    expect(V.elfCount(1, false)).toBeGreaterThan(V.elfCount(0.15, false));
    expect(V.buildVillage(2025, 48, 6).elves).toEqual(v.elves.slice(0, 6));
  });

  it("ground is flat under the tree and footprints sit on the mesh", () => {
    for (const [x, z] of [[0, 0], [1, 0.5], [-1.2, -0.8]]) expect(Math.abs(V.groundHeight(x, z))).toBeLessThan(1e-9);
    const prints = V.buildFootprints();
    expect(prints.length).toBeGreaterThan(15);
    for (const f of prints) expect(Math.abs(V.meshHeight(f.x, f.z) - V.groundHeight(f.x, f.z))).toBeLessThan(0.08);
  });
});

describe("ground street mask", () => {
  it("the bounds shortcut agrees with the full street distance across the ground", async () => {
    const { streetDist, streetDistWithin, WORLD } = await import("@/features/world/village");
    const max = WORLD.street / 2 + 0.55;
    for (let x = -55; x <= 55; x += 0.7)
      for (let z = -55; z <= 55; z += 0.7) {
        const d = streetDist(x, z).d;
        expect(streetDistWithin(x, z, max)).toBe(d < max ? d : Infinity);
      }
  });
});
