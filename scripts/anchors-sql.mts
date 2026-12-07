// Prints the SQL VALUES rows for the procedural tree's anchors, used by supabase/seed.sql.
// Regenerate after changing features/tree/geometry.ts:  node scripts/anchors-sql.mts > tmp && splice into seed.sql (see README)
import { buildAnchors } from "../features/tree/geometry.ts";

const arr = (v: number[]) => `'{${v.join(",")}}'`;
console.log(
  buildAnchors()
    .map((a) => `  ('${a.key}', ${arr(a.position)}, ${arr(a.normal)}, '${a.size}', '${a.region}', '${a.band}')`)
    .join(",\n"),
);
