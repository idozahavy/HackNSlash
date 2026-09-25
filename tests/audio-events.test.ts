import { describe, expect, it } from "vitest";
import { playEvents } from "../src/audio/eventSounds";
import type { Sfx } from "../src/audio/sfx";
import type { GameEvent } from "../src/combat/events";

function recorder() {
  const calls: Array<[string, unknown]> = [];
  const sfx = { play: (name: string, opts?: unknown) => calls.push([name, opts]) } as unknown as Sfx;
  return { sfx, calls };
}

const P = { x: 1, y: 0, z: 2 };

describe("event -> sound mapping", () => {
  it("maps hits by weapon, weight and reaction", () => {
    const { sfx, calls } = recorder();
    const hit = (over: Partial<Extract<GameEvent, { type: "hit" }>>): GameEvent => ({
      type: "hit", attacker: 0, target: 1, move: "blade.s1", weapon: "blade", damage: 10, reaction: "flinch", pos: P, dir: P, heavy: false, killed: false, ...over,
    });
    playEvents(sfx, [hit({}), hit({ heavy: true, reaction: "launch" }), hit({ weapon: "gauntlets", reaction: "slam" })], () => null);
    expect(calls.map((c) => c[0])).toEqual(["hit", "hitHeavy", "launch", "hitBlunt", "slam"]);
    expect(calls[0]![1]).toEqual({ pos: P });
  });

  it("places swings at the actor and centres them when the actor is unknown", () => {
    const { sfx, calls } = recorder();
    playEvents(sfx, [{ type: "swing", actor: 0, move: "blade.s4", weapon: "blade", heavy: true }, { type: "swing", actor: 9, move: "blade.s1", weapon: "blade", heavy: false }], (id) => (id === 0 ? P : null));
    expect(calls).toEqual([["swingHeavy", { pos: P }], ["swing", {}]]);
  });

  it("rank changes, lock and silent events", () => {
    const { sfx, calls } = recorder();
    playEvents(sfx, [
      { type: "styleRank", rank: 4, up: true },
      { type: "styleRank", rank: 3, up: false },
      { type: "lock", target: 2 },
      { type: "lock", target: null },
      { type: "moveStart", actor: 0, move: "blade.s1" },
      { type: "reactionAvailable", command: null },
    ], () => null);
    expect(calls).toEqual([["rankUp", { rank: 4 }], ["rankDown", undefined], ["lockOn", undefined], ["lockOff", undefined]]);
  });
});
