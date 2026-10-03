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

  it("scythe (round 9): reaping whoosh, slicing hit (heavy keeps the heavy thud), orbit throw whir, hook yank", () => {
    const { sfx, calls } = recorder();
    playEvents(sfx, [
      { type: "swing", actor: 0, move: "scythe.s1", weapon: "scythe", heavy: false },
      { type: "swing", actor: 0, move: "scythe.h3", weapon: "scythe", heavy: true },
      { type: "hit", attacker: 0, target: 1, move: "scythe.s1", weapon: "scythe", damage: 11, reaction: "flinch", pos: P, dir: P, heavy: false, killed: false },
      { type: "hit", attacker: 0, target: 1, move: "scythe.s4", weapon: "scythe", damage: 24, reaction: "knockback", pos: P, dir: P, heavy: true, killed: false },
      { type: "projectile", id: 1, kind: "scytheOrbit", owner: 0, pos: P },
      { type: "hook", actor: 0, target: 1, pos: P, to: P },
    ], (id) => (id === 0 ? P : null));
    expect(calls.map((c) => c[0])).toEqual(["reapSwing", "reapSwing", "reapHit", "reapHit", "hitHeavy", "reapSwing", "hookYank"]);
    expect(calls[1]![1]).toEqual({ pos: P, pitch: -3, gain: 1.2 });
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
      { type: "lock", target: 2, armed: true, press: true },
      { type: "lock", target: null, armed: true, press: false }, // the fight is over, still armed: silent
      { type: "lock", target: null, armed: false, press: true },
      { type: "moveStart", actor: 0, move: "blade.s1" },
      { type: "reactionAvailable", command: null },
    ], () => null);
    expect(calls).toEqual([["rankUp", { rank: 4 }], ["lockOn", undefined], ["lockOff", undefined]]);
  });

  it("a style rank drop plays nothing (user decision: no sound on lowering style rank)", () => {
    const { sfx, calls } = recorder();
    playEvents(sfx, [{ type: "styleRank", rank: 2, up: false }, { type: "styleRank", rank: 1, up: false }], () => null);
    expect(calls).toEqual([]);
  });

  it("G with nothing in range (armed, no target) gets a softer, lower lock-on chirp; the automatic pick chirps normally", () => {
    const { sfx, calls } = recorder();
    playEvents(sfx, [{ type: "lock", target: null, armed: true, press: true }], () => null);
    playEvents(sfx, [{ type: "lock", target: 4, armed: true, press: false }], () => null);
    expect(calls.map((c) => c[0])).toEqual(["lockOn", "lockOn"]);
    const soft = calls[0]![1] as { gain: number; pitch: number };
    expect(soft.gain).toBeLessThan(1);
    expect(soft.pitch).toBeLessThan(0);
    expect(calls[1]![1]).toBeUndefined();
  });

  it("a lock switch ticks once instead of also chirping lock-on", () => {
    const { sfx, calls } = recorder();
    playEvents(sfx, [{ type: "lockSwitch", from: 1, to: 2 }, { type: "lock", target: 2, armed: true, press: false }], () => null);
    expect(calls).toEqual([["lockSwitch", undefined]]);
  });

  it("Explosion bursts once per swing; its victims still get their own impacts", () => {
    const { sfx, calls } = recorder();
    const victim = (target: number): GameEvent => ({
      type: "hit", attacker: 0, target, move: "ability.explosion", weapon: "blade", damage: 30, reaction: "knockback", pos: P, dir: P, heavy: true, killed: false,
    });
    playEvents(sfx, [{ type: "swing", actor: 0, move: "ability.explosion", weapon: "blade", heavy: true }, victim(1), victim(2), victim(3)], () => P);
    expect(calls.filter((c) => c[0] === "explosion")).toEqual([["explosion", { pos: P }]]);
    expect(calls.map((c) => c[0])).toEqual(["explosion", "hitHeavy", "hitHeavy", "hitHeavy"]);
  });

  it("Round 8 mobility, gravity, reflect and cast-fail sounds", () => {
    const { sfx, calls } = recorder();
    playEvents(sfx, [
      { type: "spell", actor: 0, spell: "gravity", pos: P },
      { type: "airJump", actor: 0, pos: P },
      { type: "rush", actor: 0, pos: P },
      { type: "dodge", actor: 0, pos: P, dir: P },
      { type: "perfectDodge", actor: 0, pos: P, attacker: 3 },
      { type: "reflect", id: 7, kind: "bullet", by: "guard", pos: P, target: 3 },
      { type: "reflect", id: 8, kind: "bullet", by: "attack", pos: P, target: 3 },
      { type: "castFail", reason: "mp", slot: "fire" },
      { type: "throw", actor: 0, target: 2, thrown: true, pos: P },
      { type: "throw", actor: 0, target: 2, thrown: false, pos: P },
    ], () => null);
    expect(calls.map((c) => c[0])).toEqual(["gravity", "airJump", "rush", "dodge", "perfectDodge", "reflect", "reflect", "deny", "swingHeavy"]);
    const [guardReflect, batReflect] = calls.filter((c) => c[0] === "reflect").map((c) => c[1] as { pitch: number; gain: number });
    expect(guardReflect!.gain).toBeGreaterThan(batReflect!.gain);
    expect(guardReflect!.pitch).toBeLessThan(batReflect!.pitch);
  });
});
