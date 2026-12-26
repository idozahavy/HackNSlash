import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { emptyFrame, type Action, type InputFrame } from "../src/input/actions";
import { DODGE } from "../src/sim/player";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * "Remember any press" (user decision): an attack or heavy pressed at any point during a dodge roll comes out as soon as
 * the roll ends, on the first frame an attack was legal before, no earlier; one press, the latest, with the stick and
 * the lock of that moment.
 */
type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

/** Hold / tap script: `[action, from, to]` holds an action over frames [from, to) (its press on `from`). */
type Holds = readonly (readonly [Action, number, number])[];

async function rolling(opts: { imp?: [number, number]; lock?: boolean } = {}) {
  const h = await headlessWorld(1);
  const w = h.world;
  for (const t of w.targets) t.kill(1e9);
  w.setAi(false);
  w.player.place(new Vector3(0, 0, -8), 0);
  let imp: number | null = null;
  if (opts.imp) {
    imp = w.spawn("imp", 1, { x: opts.imp[0], z: opts.imp[1] })[0]!;
    w.enemyById(imp)!.hp = w.enemyById(imp)!.hpMax = 1e6;
  }
  play(h, 2, []);
  if (opts.lock) play(h, 2, [["lock", 0, 1]]);
  w.drainEvents();
  return { h, w, imp };
}

function play(h: H, frames: number, holds: Holds, stick: (i: number) => [number, number] = () => [0, 0], each?: (i: number, inp: InputFrame) => void) {
  const events: Ev[] = [];
  const moves: { at: number; move: string }[] = [];
  const roll: boolean[] = [];
  const state: string[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = emptyFrame(0);
    [inp.moveX, inp.moveY] = stick(i);
    for (const [a, from, to] of holds) {
      if (i >= from && i < to) inp.held[a] = true;
      if (i === from) inp.pressed[a] = true;
    }
    each?.(i, inp);
    h.world.step(inp, 1 / 60);
    roll.push(h.world.player.dodge.active);
    state.push(h.world.player.combat.state);
    for (const e of h.world.drainEvents()) {
      events.push({ ...e, at: i });
      if (e.type === "moveStart" && e.actor === 0) moves.push({ at: i, move: e.move });
    }
  }
  /** First frame after the roll: the one an attack comes out on. */
  const end = roll.lastIndexOf(true) + 1;
  return { events, moves, roll, state, end };
}
const back = (): [number, number] => [0, -1];

describe("a press during a dodge roll is remembered until the roll ends", () => {
  it("attack at any frame of the roll, its first and last included: one attack, on the roll's first free frame", async () => {
    for (let at = 0; at < DODGE.frames; at++) {
      const { h } = await rolling();
      const r = play(h, 40, [["rush", 0, 1], ["attack", at, at + 1]]);
      expect(r.end, `press at ${at}`).toBe(DODGE.frames); // the roll's own length has not changed
      expect(r.moves, `press at ${at}`).toEqual([{ at: DODGE.frames, move: "blade.s1" }]);
      h.dispose();
    }
  });

  it("no earlier than a press made on the roll's first free frame does today", async () => {
    const { h } = await rolling();
    const r = play(h, 40, [["rush", 0, 1], ["attack", DODGE.frames, DODGE.frames + 1]]);
    expect(r.moves).toEqual([{ at: DODGE.frames, move: "blade.s1" }]);
    h.dispose();
  });

  it("heavy too; of several presses the latest wins, and only one comes out", async () => {
    for (const [holds, first] of [
      [[["heavy", 4, 5]], "heavy"],
      [[["attack", 4, 5], ["heavy", 9, 10]], "heavy"],
      [[["heavy", 4, 5], ["attack", 9, 10]], "attack"],
      [[["attack", 3, 4], ["attack", 7, 8], ["attack", 12, 13]], "attack"],
    ] as [Holds, "heavy" | "attack"][]) {
      const plain = await rolling();
      const want = play(plain.h, 6, [[first, 0, 1]]).moves[0]!.move; // what that press starts standing
      plain.h.dispose();
      const { h } = await rolling();
      const r = play(h, DODGE.frames + 60, [["rush", 0, 1], ...holds]);
      expect(r.moves).toEqual([{ at: DODGE.frames, move: want }]);
      h.dispose();
    }
  });

  it("the stick and the lock are the ones of the roll's end: toward / away at the end pick the command move", async () => {
    // rolls sideways, attack pressed with a neutral stick early on; only then the stick goes toward / away
    for (const dir of [1, -1]) {
      const plain = await rolling({ imp: [0, -4], lock: true });
      const want = play(plain.h, 3, [["attack", 0, 1]], () => [0, dir]).moves[0]!.move;
      plain.h.dispose();
      const { h, w, imp } = await rolling({ imp: [0, -4], lock: true });
      expect(w.lock.target?.id).toBe(imp);
      const r = play(h, 40, [["rush", 0, 1], ["attack", 3, 4]], (i) => (i >= 14 ? [0, dir] : [0, 0]));
      expect(want).not.toBe("blade.s1");
      expect(r.moves[0]).toEqual({ at: DODGE.frames, move: want });
      h.dispose();
    }
  });

  it("held through the roll: it fires once and still charges; let go in the roll it does not charge", async () => {
    const { h } = await rolling();
    const r = play(h, 140, [["rush", 0, 1], ["attack", 5, 120]]);
    expect(r.moves[0]).toEqual({ at: DODGE.frames, move: "blade.s1" });
    expect(r.moves.map((m) => m.move)).toEqual(["blade.s1", "blade.charge"]); // the slash, then the charge let go
    expect(r.events.filter((e) => e.type === "charge").length).toBe(1);
    h.dispose();
    const b = await rolling();
    const q = play(b.h, 140, [["rush", 0, 1], ["attack", 5, 10]]);
    expect(q.moves.map((m) => m.move)).toEqual(["blade.s1"]);
    expect(q.events.filter((e) => e.type === "charge")).toEqual([]);
    b.h.dispose();
  });

  it("attack held from before the roll is no press in it: nothing comes out", async () => {
    const { h } = await rolling();
    // a press the roll cuts off (its buffer goes with the roll, as before)
    const r = play(h, 60, [["attack", 0, 40], ["rush", 0, 1]], undefined, (i, inp) => { if (i === 0) inp.pressed.attack = false; });
    expect(r.moves).toEqual([]);
    h.dispose();
  });

  it("X held into Quick Run: the roll still ends after the dash, and the attack comes out there", async () => {
    const { h } = await rolling();
    const r = play(h, 40, [["rush", 0, 40], ["attack", 4, 5]], back);
    expect(r.end).toBe(DODGE.dashFrames);
    expect(r.moves[0]).toEqual({ at: DODGE.dashFrames, move: "blade.s1" });
    h.dispose();
    const plain = await rolling();
    const q = play(plain.h, 40, [["rush", 0, 40]], back);
    expect(q.end).toBe(DODGE.dashFrames);
    expect(plain.w.player.motion).toBe("rush"); // without a press, as before
    plain.h.dispose();
  });

  it("a hit during the roll, or a jump that comes out first, drops it", async () => {
    const { h, w } = await rolling();
    const hit = play(h, 120, [["rush", 0, 1], ["attack", 4, 5]], undefined, (i) => {
      if (i === 17) w.player.takeHit({ damage: 1, reaction: "flinch", push: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 }, stun: 20, style: 0, heavy: false, blocked: false }, w.frame);
    });
    expect(hit.moves).toEqual([]);
    h.dispose();
    const j = await rolling();
    const jump = play(j.h, 90, [["rush", 0, 1], ["attack", 4, 5], ["jump", 16, 17]]);
    expect(jump.events.some((e) => e.type === "jump" && e.at === 16)).toBe(true);
    expect(jump.moves).toEqual([]);
    j.h.dispose();
  });

  it("raising the guard out of the roll drops it: no slash when the guard comes down", async () => {
    const { h } = await rolling();
    const r = play(h, 90, [["rush", 0, 1], ["attack", 4, 5], ["guard", 10, 50]]);
    expect(r.state[30]).toBe("guard");
    expect(r.moves).toEqual([]);
    h.dispose();
  });

  it("a new roll or the next fight starts clean: a press is never carried into a second roll", async () => {
    const { h } = await rolling();
    const r = play(h, 90, [["rush", 0, 1], ["attack", 4, 5], ["rush", DODGE.frames, DODGE.frames + 1]]);
    expect(r.moves).toEqual([]);
    expect(r.end).toBe(2 * DODGE.frames);
    h.dispose();
  });
});
