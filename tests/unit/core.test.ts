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
  it("starts with the flake at the camera and the tree dark, ends exactly at rest", () => {
    expect(introState(0)).toMatchObject({ fly: 0, lit: 0 });
    expect(introState(INTRO_END)).toBe(INTRO_DONE);
    expect(introState(null)).toBe(INTRO_DONE);
    expect(introSeconds(Infinity, 5000)).toBe(0); // waiting for first frame = held at t=0
  });
  it("light only starts once the flake has landed, then pours down from the top", () => {
    let prev = Infinity;
    for (let t = 0; t < INTRO_END; t += 0.05) {
      const s = introState(t);
      if (s.fly < 1) expect(s.lit).toBe(0);
      expect(s.line).toBeLessThanOrEqual(prev);
      prev = s.line;
    }
    expect(introState(0).line).toBeGreaterThan(3.1); // starts above the treetop: all dark
    expect(introState(INTRO_END - 0.01).line).toBeLessThan(0); // ends below the trunk: all lit
  });
});
