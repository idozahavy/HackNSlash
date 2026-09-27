import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { BURST } from "../src/combat/burst";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { headlessWorld } from "./helpers/headlessWorld";

/** Opus audit of the round-9 heavies, headless World: one regression per bug found. */

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<H["world"]["snapshot"]>;

async function setup(at: [number, number] = [0, 0.3]) {
  const h = await headlessWorld(1);
  h.world.player.place(new Vector3(at[0], 0, at[1]), 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

function play(h: H, script: unknown[], frames: number) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: (GameEvent & { at: number })[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(0), 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { snaps, events, last: snaps.at(-1)!, hits: events.filter((e): e is Extract<GameEvent, { type: "hit" }> & { at: number } => e.type === "hit") };
}
const moves = (r: ReturnType<typeof play>) => r.events.flatMap((e) => (e.type === "moveStart" ? [e.move] : []));

/** Parks the three training dummies far away so only the spawned enemies are in reach. */
function parkDummies(h: H) {
  h.world.targets.slice(0, 3).forEach((t, i) => {
    t.pos.set(-14 + i * 2, 0, 12);
    t.prevPos.copyFrom(t.pos);
  });
}

describe("heavies audit: splash (crowd stagger)", () => {
  it("never overwrites the reaction of an enemy the same move hit directly", async () => {
    const h = await setup([0, 0]);
    parkDummies(h);
    h.world.setAi(false);
    const ids = [...h.world.spawn("imp", 1, { x: 0, z: 1.6 }), ...h.world.spawn("imp", 1, { x: 1.0, z: 1.3 })];
    for (const id of ids) h.world.enemyById(id)!.hpMax = h.world.enemyById(id)!.hp = 999;
    h.world.drainEvents();
    // blade string finisher (s4, splash radius 3.5): both imps are in its arc
    const r = play(h, [{ at: 0, tap: ["attack"] }, { at: 14, tap: ["attack"] }, { at: 28, tap: ["attack"] }, { at: 44, tap: ["attack"] }], 80);
    const fin = r.hits.filter((e) => e.move === "blade.s4");
    expect(new Set(fin.map((e) => e.target))).toEqual(new Set(ids));
    // round 11: s4 sweeps right to left, so the two are hit a frame apart; the one the blade has not reached yet is
    // not splashed in between (no stagger, no splash damage just before the direct hit)
    for (let f = fin[0]!.at; f <= fin.at(-1)!.at; f++) for (const id of ids) expect(r.snaps[f]!.enemies.find((e) => e.id === id)!.reaction).not.toBe("stagger");
    const after = r.snaps[fin.at(-1)!.at]!;
    for (const id of ids) expect(after.enemies.find((e) => e.id === id)!.reaction).toBe("knockback"); // was "stagger" for the first one hit
    h.dispose();
  });

  it("round 11: a juggled enemy is splashed too, but kept in the air (a juggle, not a stagger), and takes the splash damage", async () => {
    const h = await setup([0, 0]);
    parkDummies(h);
    h.world.setAi(false);
    const [near] = h.world.spawn("imp", 1, { x: 0, z: 1.6 });
    const [air] = h.world.spawn("imp", 1, { x: -2.2, z: 1.2 });
    const e = h.world.enemyById(air!)!;
    e.body.applyHit({ damage: 0, reaction: "launch", push: { x: 0, y: 14, z: 0 }, dir: { x: 0, y: 0, z: 1 }, stun: 60, style: 0, heavy: false, blocked: false }, h.world.frame);
    h.world.enemyById(near!)!.hp = h.world.enemyById(near!)!.hpMax = 999;
    h.world.drainEvents();
    const r = play(h, [{ at: 0, tap: ["attack"] }, { at: 14, tap: ["attack"] }, { at: 28, tap: ["attack"] }, { at: 44, tap: ["attack"] }], 80);
    const fin = r.hits.find((x) => x.move === "blade.s4" && x.target === near);
    expect(fin).toBeDefined();
    const s = r.snaps[fin!.at]!.enemies.find((x) => x.id === air)!;
    expect(s.airborne).toBe(true);
    expect(s.reaction).toBe("juggle"); // a splash stagger gave a juggled imp a free hang + a grab window: it juggles instead
    const before = r.snaps[fin!.at - 1]!.enemies.find((x) => x.id === air)!;
    expect(before.hp - s.hp).toBe(3); // blade.s4's splash damage
    h.dispose();
  });

  it("round 11: a knocked-down enemy is splashed: it stays down, takes the splash damage, never stands up staggered", async () => {
    const h = await setup([0, 0]);
    parkDummies(h);
    h.world.setAi(false);
    const [near] = h.world.spawn("imp", 1, { x: 0, z: 1.6 });
    const [down] = h.world.spawn("imp", 1, { x: -1, z: 5.2 }); // past the swing, inside the splash round the near imp
    h.world.enemyById(near!)!.hp = h.world.enemyById(near!)!.hpMax = 999;
    const e = h.world.enemyById(down!)!;
    e.hp = e.hpMax = 999;
    h.world.drainEvents();
    // knocked down just before the finisher lands (a long down time so it is still lying there)
    e.body.downFrames = 200;
    e.body.applyHit({ damage: 0, reaction: "knockback", push: { x: 0, y: 4, z: 0 }, dir: { x: 0, y: 0, z: 1 }, stun: 30, style: 0, heavy: false, blocked: false }, h.world.frame);
    const r = play(h, [{ at: 0, tap: ["attack"] }, { at: 14, tap: ["attack"] }, { at: 28, tap: ["attack"] }, { at: 44, tap: ["attack"] }], 80);
    const fin = r.hits.find((x) => x.move === "blade.s4" && x.target === near)!;
    expect(fin).toBeDefined();
    const s = r.snaps[fin.at]!.enemies.find((x) => x.id === down)!;
    expect(r.snaps[fin.at - 1]!.enemies.find((x) => x.id === down)!.down).toBe(true);
    expect(s.down).toBe(true);
    expect(s.reaction).not.toBe("stagger");
    expect(999 - s.hp).toBe(3);
    h.dispose();
  });
});

describe("heavies audit: burst escape", () => {
  it("round 11: no longer breaks a flinch (hit stun): refused with the deny feedback, no meter spent, not kept for later", async () => {
    const h = await setup();
    h.world.giveMeter(1);
    const surge = h.world.surge.value;
    const p = h.world.player;
    p.takeHit({ damage: 5, reaction: "flinch", push: { x: 0, y: 0, z: -1 }, dir: { x: 0, y: 0, z: -1 }, stun: 28, style: 0, heavy: false, blocked: false }, h.world.frame);
    expect(p.hurtActive).toBe(true);
    const r = play(h, [{ at: 1, press: ["guard"] }, { at: 2, tap: ["heavy"] }], 50);
    expect(moves(r)).not.toContain("burst.escape");
    const denied = r.events.filter((e) => e.type === "castFail");
    expect(denied).toMatchObject([{ reason: "stunned", slot: "burst" }]); // one deny per press
    expect(r.snaps[4]!.player.hurt.reaction).toBe("flinch"); // still reeling
    expect(h.world.surge.value).toBe(surge);
    h.dispose();
  });

  it("round 11: no longer breaks a guard-break stagger either; once free again it works", async () => {
    const h = await setup();
    h.world.giveMeter(1);
    const p = h.world.player;
    p.guardBroken(h.world.frame, { x: 0, y: 0, z: -1 });
    expect(p.hurt.reaction).toBe("stagger");
    const r = play(h, [{ at: 1, press: ["guard"] }, { at: 2, tap: ["heavy"] }], 6);
    expect(moves(r)).not.toContain("burst.escape");
    expect(r.events.some((e) => e.type === "castFail" && e.reason === "stunned")).toBe(true);
    // recovered: the same input bursts
    for (let i = 0; i < 120 && p.hurtActive; i++) h.idle(1);
    expect(p.hurtActive).toBe(false);
    const ok = play(h, [{ at: 0, release: ["guard"] }, { at: 1, press: ["guard"] }, { at: 2, tap: ["heavy"] }], 8);
    expect(moves(ok)).toContain("burst.escape");
    h.dispose();
  });

  it("is not lost when pressed during hitstop: it fires on the first free step", async () => {
    const h = await setup();
    h.world.setHitstop(6);
    h.world.giveMeter(1);
    // s1 connects with the dummy at frame 6 -> 6 frames of freeze; guard + heavy pressed inside the freeze
    const r = play(h, [{ at: 0, tap: ["attack"] }, { at: 8, press: ["guard"] }, { at: 9, tap: ["heavy"] }], 30);
    expect(r.hits.some((e) => e.move === "blade.s1")).toBe(true);
    expect(moves(r)).toContain("burst.escape");
    h.dispose();
  });

  it("cuts through the hero's own attack (it is the escape button), and hangs in the air", async () => {
    const h = await setup();
    h.world.giveMeter(2);
    const r = play(h, [{ at: 0, tap: ["heavy"] }, { at: 3, press: ["guard"] }, { at: 4, tap: ["heavy"] }], 10);
    expect(moves(r)).toEqual(["blade.h1", "burst.escape"]);
    // in the air: the burst holds the hero up for its shockwave instead of dropping through it
    const a = await setup();
    a.world.giveMeter(1);
    const air = play(a, [{ at: 0, tap: ["jump"] }, { at: 20, press: ["guard"] }, { at: 21, tap: ["heavy"] }], 40);
    const at = air.events.find((e) => e.type === "burst")!.at;
    const y0 = air.snaps[at]!.player.pos[1]!;
    expect(air.snaps[at + 10]!.player.pos[1]).toBeGreaterThan(y0 - 0.15);
    expect(BURST.cost).toBe(10);
    h.dispose();
    a.dispose();
  });
});

describe("heavies audit: stale buffered presses", () => {
  it("an attack buffered before the guard went up does not fire when the guard drops much later", async () => {
    const h = await setup();
    // s1 s2 s3 s4 (s4 from world frame 44, cancel 30): an attack pressed in s4's recovery has no edge, so it
    // waits in the buffer; the guard rises on the next frame (interrupting s4) and drops 30 frames later
    const string = [0, 14, 28, 44].map((at) => ({ at, tap: ["attack"] }));
    const r = play(h, [...string, { at: 76, tap: ["attack"] }, { at: 77, press: ["guard"] }, { at: 110, release: ["guard"] }], 120);
    expect(moves(r)).toEqual(["blade.s1", "blade.s2", "blade.s3", "blade.s4"]); // s1 fired on the guard release, 34 frames late
    h.dispose();
  });
});

describe("heavy hits do not freeze (user decision, round 9)", () => {
  it("at the 0 ms hitstop setting a heavy string hit never stops the move", async () => {
    const h = await setup();
    expect(h.world.hitstopFrames).toBe(0);
    const r = play(h, [{ at: 0, tap: ["heavy"] }], 20);
    const hit = r.hits.find((e) => e.move === "blade.h1")!;
    expect(hit).toBeDefined();
    const f0 = r.snaps[hit.at]!.player.frame;
    expect(r.snaps[hit.at + 2]!.player.frame).toBe(f0 + 2);
    h.dispose();
  });
});
