import { describe, expect, it } from "vitest";
import { CAROLS, carolBeats } from "@/lib/sound";

describe("background carols", () => {
  it.each(CAROLS.map((c) => [c.name, c] as const))("%s: melody and bass line are the same length", (_, c) => {
    const [melody, bass] = carolBeats(c);
    expect(melody).toBe(bass);
  });
});
