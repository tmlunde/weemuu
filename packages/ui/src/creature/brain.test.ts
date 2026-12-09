import { describe, expect, it } from "vitest";
import { Creature, DEFS } from "./brain.ts";
import { temperamentFor } from "./temperament.ts";

/** Steps a creature `secs` seconds at 60 fps and reads its hop's phase. */
function phaseAfter(attendFor: number, secs: number): string | null {
  const def = DEFS.weemuu!;
  const c = new Creature(def, () => 0.5, { ...temperamentFor({ key: "weemuu", seed: "w", energy: def.energy, calm: def.calm }), needs: "hop", fidget: 0.0001 });
  c.attendFor = attendFor;
  c.setState("needs-you");
  for (let t = 0; t < secs; t += 1 / 60) c.update(1 / 60, t);
  return (c as unknown as { hop: { phase: string } | null }).hop?.phase ?? null;
}

describe("a face that waits for the owner", () => {
  it("hops, waves, then attends: 8 s by default, 30 s when the board's faces are small (alive Work page)", () => {
    expect(phaseAfter(8, 14)).not.toBe("attend");
    expect(phaseAfter(30, 14)).toBe("attend");
    expect(phaseAfter(30, 25)).toBe("attend");
  });
});
