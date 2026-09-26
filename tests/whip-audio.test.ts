import { describe, expect, it } from "vitest";
import { playEvents } from "../src/audio/eventSounds";
import type { Sfx } from "../src/audio/sfx";
import type { GameEvent } from "../src/combat/events";

const P = { x: 1, y: 0, z: 2 };

function recorder() {
  const calls: Array<[string, unknown]> = [];
  const sfx = { play: (name: string, opts?: unknown) => calls.push([name, opts]) } as unknown as Sfx;
  return { sfx, calls };
}

describe("whip sounds (round 9)", () => {
  it("a whip swing cracks (lower and louder for heavies), a light lash lands as a slap, a heavy one as a heavy hit", () => {
    const { sfx, calls } = recorder();
    const hit = (heavy: boolean, reaction: "flinch" | "launch" = "flinch"): GameEvent => ({
      type: "hit", attacker: 0, target: 1, move: "whip.l1", weapon: "whip", damage: 8, reaction, pos: P, dir: P, heavy, killed: false,
    });
    playEvents(sfx, [
      { type: "swing", actor: 0, move: "whip.l1", weapon: "whip", heavy: false },
      { type: "swing", actor: 0, move: "whip.h1", weapon: "whip", heavy: true },
      hit(false),
      hit(true, "launch"),
    ], () => P);
    expect(calls.map((c) => c[0])).toEqual(["whipCrack", "whipCrack", "whipHit", "hitHeavy", "launch"]);
    expect(calls[0]![1]).toEqual({ pos: P, pitch: 0, gain: 1 });
    expect(calls[1]![1]).toEqual({ pos: P, pitch: -3, gain: 1.2 });
  });

  it("the lash catching someone zips (a reel lower than a pull)", () => {
    const { sfx, calls } = recorder();
    playEvents(sfx, [
      { type: "lash", kind: "pull", actor: 0, target: 3, pos: P },
      { type: "lash", kind: "reel", actor: 0, target: 3, pos: P },
    ], () => null);
    expect(calls).toEqual([["whipReel", { pos: P, pitch: 0 }], ["whipReel", { pos: P, pitch: -2 }]]);
  });
});
