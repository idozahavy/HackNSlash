import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { COMBO_TIMING as T } from "../src/combat/moves/blade";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { DUMMY_HP } from "../src/sim/actors";
import { ARENA_RADIUS } from "../src/sim/arenaColliders";
import { RESPAWN_FRAMES } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<H["world"]["snapshot"]>;

/** Dummy 1 stands at (0, 0, 2); the others at (+-4, 0, 5). */
async function setup(opts: { at?: [number, number]; lock?: boolean; seed?: number } = {}) {
  const h = await headlessWorld(opts.seed ?? 1);
  const [x, z] = opts.at ?? [0, 0.3];
  h.world.player.place(new Vector3(x, 0, z), 0);
  h.idle(2);
  if (opts.lock) h.run([{ at: 0, tap: ["lock"] }], 2);
  h.world.drainEvents();
  return h;
}

/** Runs a script frame by frame; returns every snapshot and every event (with its frame). */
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
const taps = (...frames: number[]) => frames.map((at) => ({ at, tap: ["attack"] }));
const dummy = (s: Snap, id = 1) => s.targets.find((t) => t.id === id)!;
/** Frames a predicate stays true from the first frame it holds. */
const runLength = (snaps: Snap[], pred: (s: Snap) => boolean) => {
  const first = snaps.findIndex(pred);
  if (first < 0) return 0;
  const end = snaps.findIndex((s, i) => i > first && !pred(s));
  return (end < 0 ? snaps.length : end) - first;
};

describe("blade moveset on the training dummies (headless World)", () => {
  it("the 4-hit string lands 4 hits on the dummy in front and the finisher knocks it down", async () => {
    const h = await setup();
    const r = play(h, taps(0, 8, 22, 36), 110);
    expect(moves(r)).toEqual(["blade.s1", "blade.s2", "blade.s3", "blade.s4"]);
    expect(r.hits.map((e) => [e.move, e.target])).toEqual([["blade.s1", 1], ["blade.s2", 1], ["blade.s3", 1], ["blade.s4", 1]]);
    expect(r.hits.at(-1)).toMatchObject({ reaction: "knockback", heavy: true, damage: 24 });
    const d = dummy(r.last);
    expect(d.hp).toBe(DUMMY_HP - 56);
    expect(d.down).toBe(true);
    expect(d.pos[2]).toBeGreaterThan(4.5); // knocked back ~4 m
    expect(r.last.readout).toMatchObject({ hits: 4, comboDamage: 56, lastMove: "Sunset Cleave" });
    expect(r.events.filter((e) => e.type === "swing")).toHaveLength(4);
    h.dispose();
  });

  it("s1 + pause + attack gives the sweep", async () => {
    const h = await setup();
    const r = play(h, taps(0, 26 + 20), 110); // s1 ends at 26; press 20 frames later
    expect(moves(r)).toEqual(["blade.s1", "blade.sweep"]);
    expect(r.hits.filter((e) => e.move === "blade.sweep")).toHaveLength(2);
    h.dispose();
  });

  it("s1 s2 + pause + attack gives the flurry (multi-hit, then a knockback finisher)", async () => {
    const h = await setup();
    const r = play(h, taps(0, 8, 13 + 26 + 20), 140);
    expect(moves(r)).toEqual(["blade.s1", "blade.s2", "blade.flurry"]);
    const flurry = r.hits.filter((e) => e.move === "blade.flurry");
    expect(flurry.length).toBeGreaterThanOrEqual(8);
    expect(flurry.at(-1)?.reaction).toBe("knockback");
    h.dispose();
  });

  it("locked on + toward + attack closes the distance with the thrust", async () => {
    const h = await setup({ at: [0, -6], lock: true });
    const r = play(h, [{ at: 0, move: [0, 1], tap: ["attack"] }, { at: 2, move: [0, 0] }], 50);
    expect(moves(r)).toEqual(["blade.thrust"]);
    expect(r.hits).toHaveLength(1);
    expect(r.hits[0]).toMatchObject({ move: "blade.thrust", target: 1, reaction: "knockback" });
    expect(r.last.player.pos[2]).toBeGreaterThan(-1); // travelled 5+ m
    expect(r.last.player.pos[2]).toBeLessThan(2 - 0.9); // stopped on the hit, not through the dummy
    h.dispose();
  });

  it("locked on + away + attack launches the dummy; holding attack makes the hero follow", async () => {
    const launch = (hold: boolean) => async () => {
      const h = await setup({ lock: true });
      const r = play(h, [{ at: 0, move: [0, -1], press: ["attack"] }, { at: 1, move: [0, 0] }, { at: hold ? 30 : 1, release: ["attack"] }], 90);
      h.dispose();
      return r;
    };
    const held = await launch(true)();
    expect(moves(held)).toEqual(["blade.launcher"]);
    expect(held.hits[0]).toMatchObject({ move: "blade.launcher", reaction: "launch" });
    const dApex = Math.max(...held.snaps.map((s) => dummy(s).pos[1]));
    const hApex = Math.max(...held.snaps.map((s) => s.player.pos[1]));
    expect(dApex).toBeGreaterThan(2.5);
    expect(hApex).toBeGreaterThan(2.5);
    expect(held.events.some((e) => e.type === "jump" && e.actor === 0)).toBe(true);
    expect(dummy(held.last).down).toBe(true); // came back down, knocked down
    const tapped = await launch(false)();
    expect(Math.max(...tapped.snaps.map((s) => dummy(s).pos[1]))).toBeGreaterThan(2.5);
    expect(Math.max(...tapped.snaps.map((s) => s.player.pos[1]))).toBeLessThan(0.05);
  });

  it("the air string keeps hero and dummy up longer than a bare launch, but the float budget ends it", async () => {
    const launchScript = [{ at: 0, move: [0, -1], press: ["attack"] }, { at: 1, move: [0, 0] }, { at: 20, release: ["attack"] }];
    const bare = await setup({ lock: true });
    const b = play(bare, launchScript, 200);
    bare.dispose();
    const air = await setup({ lock: true });
    const mash = Array.from({ length: 60 }, (_, i) => ({ at: 34 + i * 6, tap: ["attack"] }));
    const a = play(air, [...launchScript, ...mash], 400);
    air.dispose();
    const upHero = (r: typeof a) => runLength(r.snaps, (s) => !s.player.grounded);
    const upDummy = (r: typeof a) => runLength(r.snaps, (s) => dummy(s).airborne);
    expect(moves(a).slice(0, 4)).toEqual(["blade.launcher", "blade.a1", "blade.a2", "blade.a3"]);
    expect(a.hits.filter((e) => e.move === "blade.a1" || e.move === "blade.a2").every((e) => e.reaction === "juggle")).toBe(true);
    expect(upHero(a)).toBeGreaterThan(upHero(b) + 60);
    expect(upDummy(a)).toBeGreaterThan(upDummy(b) + 10);
    // still mashing, yet the hero comes down once the budget is spent (then fights on the ground)
    expect(upHero(a)).toBeLessThan(T.floatBudget + 90);
    expect(a.last.player.grounded).toBe(true);
    expect(a.snaps.some((s) => s.player.floatLeft === 0)).toBe(true);
  });

  it("the plunge slams the dummy and its landing hit knocks it away", async () => {
    const h = await setup({ lock: true });
    const r = play(h, [
      { at: 0, move: [0, -1], press: ["attack"] }, { at: 1, move: [0, 0] }, { at: 20, release: ["attack"] },
      { at: 36, move: [0, -1], tap: ["attack"] }, { at: 38, move: [0, 0] },
    ], 120);
    expect(moves(r)).toEqual(["blade.launcher", "blade.plunge"]);
    const plunge = r.hits.filter((e) => e.move === "blade.plunge");
    expect(plunge.map((e) => e.reaction)).toEqual(["slam", "knockback"]);
    const land = r.events.find((e) => e.type === "land" && e.actor === 0);
    expect(land).toMatchObject({ hard: true });
    expect(plunge[1]!.at).toBeGreaterThan(land!.at); // the land hit comes from the landing
    expect(r.snaps.some((s) => s.player.move === "blade.plunge" && s.player.land >= 0)).toBe(true);
    expect(r.last.player.state).toBe("free");
    expect(dummy(r.last).down).toBe(true);
    h.dispose();
  });

  it("charge level 1 / 2 by hold duration", async () => {
    const charge = async (holdFrames: number) => {
      const h = await setup();
      const r = play(h, [{ at: 0, press: ["attack"] }, { at: holdFrames, release: ["attack"] }], holdFrames + 70);
      h.dispose();
      return r;
    };
    const lvl = (r: Awaited<ReturnType<typeof charge>>) => r.events.flatMap((e) => (e.type === "charge" ? [e.level] : []));
    const short = await charge(26 + T.charge1 - 5);
    expect(moves(short)).toEqual(["blade.s1"]);
    expect(lvl(short)).toEqual([]);
    const one = await charge(26 + T.charge1 + 5);
    expect(moves(one)).toEqual(["blade.s1", "blade.charge"]);
    expect(lvl(one)).toEqual([1]);
    expect(one.hits.at(-1)).toMatchObject({ move: "blade.charge", reaction: "stagger", heavy: true });
    const two = await charge(26 + T.charge2 + 5);
    expect(moves(two)).toEqual(["blade.s1", "blade.wave"]);
    expect(lvl(two)).toEqual([1, 2]);
    expect(two.events.some((e) => e.type === "projectile" && e.kind === "wave")).toBe(true);
  });

  it("locked on + side + attack throws the blade: it multi-hits, the blade is away, then it returns", async () => {
    const h = await setup({ at: [0, -3], lock: true });
    const r = play(h, [{ at: 0, move: [1, 0], tap: ["attack"] }, { at: 2, move: [0, 0] }, { at: 40, tap: ["attack"] }], 160);
    expect(moves(r)).toEqual(["blade.throw"]); // the press at 40 does nothing: no blade in hand
    const thrown = r.hits.filter((e) => e.move === "blade.throw");
    expect(thrown.length).toBeGreaterThanOrEqual(6);
    const spawn = r.events.find((e) => e.type === "projectile");
    const end = r.events.find((e) => e.type === "projectileEnd");
    expect(spawn).toMatchObject({ kind: "bladeThrow", owner: 0 });
    expect(end).toBeDefined();
    expect(r.snaps[spawn!.at]!.player.bladeOut).toBe(false);
    expect(r.snaps[spawn!.at]!.projectiles).toHaveLength(1);
    expect(r.snaps[end!.at - 1]!.player.bladeOut).toBe(false);
    expect(r.snaps[end!.at]!.player.bladeOut).toBe(true);
    expect(r.last.projectiles).toEqual([]);
    expect(h.world.projectiles).toEqual([]);
    h.dispose();
  });

  it("an unlocked attack at a far enemy lunges to it (KH gap-closer)", async () => {
    const h = await setup({ at: [0, -6] });
    const r = play(h, taps(0), 50);
    expect(moves(r)).toEqual(["blade.lunge"]);
    expect(r.hits).toHaveLength(1);
    expect(r.last.player.pos[2]).toBeGreaterThan(-2);
    h.dispose();
  });

  it("a dummy breaks at 0 HP and respawns at its spawn point ~2 s later", async () => {
    const h = await setup();
    h.world.targets[0]!.hp = 15;
    const r = play(h, [...taps(0, 8, 22)], 60);
    const death = r.events.find((e) => e.type === "death");
    expect(death).toMatchObject({ actor: 1, kind: "dummy" });
    expect(r.hits.find((e) => e.killed)).toBeDefined();
    expect(dummy(r.last).alive).toBe(false);
    h.world.player.place(new Vector3(0, 0, -4), 0); // off the spawn point (a respawn next to the hero is pushed aside)
    const r2 = play(h, [], RESPAWN_FRAMES);
    const spawn = r2.events.find((e) => e.type === "spawn");
    expect(spawn).toMatchObject({ actor: 1, kind: "dummy", pos: { x: 0, y: 0, z: 2 } });
    expect(dummy(r2.last)).toMatchObject({ alive: true, hp: DUMMY_HP, pos: [0, 0, 2], reaction: null });
    h.dispose();
  });

  it("standing dummies block the hero; broken ones do not", async () => {
    const h = await setup({ at: [0, -2] });
    const blocked = play(h, [{ at: 0, move: [0, 1] }], 60);
    expect(blocked.last.player.pos[2]).toBeLessThan(2 - 0.85);
    h.world.targets[0]!.kill(RESPAWN_FRAMES);
    const through = play(h, [{ at: 0, move: [0, 1] }], 40);
    expect(through.last.player.pos[2]).toBeGreaterThan(3);
    h.dispose();
  });

  it("knocked dummies stay inside the arena", async () => {
    const h = await setup({ at: [0, 11] });
    h.world.targets[0]!.pos.set(0, 0, 13.5);
    h.world.targets[0]!.prevPos.set(0, 0, 13.5);
    const r = play(h, taps(0, 8, 22, 36, 60, 68, 82, 96), 200);
    for (const s of r.snaps) for (const t of s.targets) expect(Math.hypot(t.pos[0], t.pos[2])).toBeLessThanOrEqual(ARENA_RADIUS - 0.5 + 1e-6);
    expect(r.hits.length).toBeGreaterThanOrEqual(4);
    h.dispose();
  });

  it("hitstop freezes attacker and victim for hitstopFrames", async () => {
    const h = await setup();
    h.world.hitstopFrames = 4;
    const r = play(h, taps(0), 30);
    const hit = r.hits[0]!;
    const frames = r.snaps.slice(hit.at, hit.at + 6).map((s) => s.player.frame);
    expect(frames).toEqual([6, 6, 6, 6, 6, 7]);
    // the victim holds still on the impact step and the 4 frozen ones, then both resume together
    const zs = r.snaps.slice(hit.at - 1, hit.at + 6).map((s) => dummy(s).pos[2]);
    expect(new Set(zs.slice(0, 6)).size).toBe(1);
    expect(zs[6]).toBeGreaterThan(zs[5]!);
    h.dispose();
  });

  it("jump cancels a move from its interrupt frame, and lock changes are announced", async () => {
    const h = await setup();
    const early = play(h, [...taps(0), { at: 5, tap: ["jump"] }], 20);
    expect(early.snaps[10]!.player.move).toBe("blade.s1");
    expect(early.snaps.every((s) => s.player.grounded)).toBe(true);
    h.idle(60); // past the pause window, so the next tap is a fresh s1 (not the sweep)
    const late = play(h, [...taps(0), { at: 14, tap: ["jump"] }], 20);
    expect(late.snaps[16]!.player.grounded).toBe(false);
    expect(late.snaps[16]!.player.move).toBe(null);
    const lock = play(h, [{ at: 0, tap: ["lock"] }, { at: 5, tap: ["lock"] }], 8);
    expect(lock.events.filter((e) => e.type === "lock").map((e) => (e as { target: number | null }).target)).toEqual([1, null]);
    h.dispose();
  });

  it("style rank climbs with a varied combo and the readout tracks it", async () => {
    const h = await setup({ lock: true });
    const r = play(h, [
      ...taps(0, 8, 22),
      { at: 40, move: [0, -1], press: ["attack"] }, { at: 41, move: [0, 0] }, { at: 60, release: ["attack"] },
      ...taps(76, 88, 100),
    ], 140);
    expect(r.last.style.rank).toBeGreaterThanOrEqual(2);
    expect(r.events.some((e) => e.type === "styleRank" && e.up)).toBe(true);
    expect(r.last.surge).toBeGreaterThan(0);
    expect(r.last.readout.hits).toBe(r.hits.length);
    expect(r.last.readout.styleByMove.map((m) => m.move)).toContain("Rising Moon");
    h.dispose();
  });

  it("is deterministic: same seed + same combat script = identical snapshots", async () => {
    const script = [
      ...taps(0, 8, 22), { at: 30, tap: ["lock"] }, { at: 50, move: [0, -1], press: ["attack"] }, { at: 51, move: [0, 0] }, { at: 70, release: ["attack"] },
      ...taps(90, 96, 102, 108), { at: 130, move: [0, -1], tap: ["attack"] }, { at: 132, move: [0, 0] },
      { at: 200, move: [1, 0], tap: ["attack"] }, { at: 202, move: [0, 0] }, { at: 300, move: [0.5, 1] },
    ];
    const runOnce = async () => {
      const h = await setup({ seed: 7 });
      const r = play(h, script, 420);
      h.dispose();
      return r.snaps;
    };
    const a = await runOnce();
    const b = await runOnce();
    expect(a).toEqual(b);
    expect(a.at(-1)!.readout.hits).toBeGreaterThan(5);
  });
});
