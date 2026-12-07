import { describe, expect, it } from "vitest";
import { TREE, buildAnchors, buildFoliage, nearestAnchor, radiusAt } from "@/features/tree/geometry";
import { daysUntilChristmas } from "@/lib/event";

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
