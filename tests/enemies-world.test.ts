import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { GUARD } from "../src/combat/guard";
import type { GameEvent } from "../src/combat/events";
import { COMBO_TIMING as T } from "../src/combat/moves/blade";
import { ENEMIES } from "../src/combat/moves/enemies";
import { STYLE } from "../src/combat/style";
import { PLAYER_ID, type EnemyKind } from "../src/combat/types";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { ARENA_RADIUS } from "../src/sim/arenaColliders";
import { CORPSE_FRAMES } from "../src/sim/enemies";
import { HERO } from "../src/sim/player";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Ev = GameEvent & { at: number };
type HitEv = Extract<GameEvent, { type: "hit" }> & { at: number };

/** A world with the training dummies broken for good (out of the way) and the hero placed. */
async function arena(opts: { seed?: number; at?: [number, number]; yaw?: number } = {}) {
  const h = await headlessWorld(opts.seed ?? 1);
  for (const t of h.world.targets) t.kill(1e9);
  const [x, z] = opts.at ?? [0, -8];
  h.world.player.place(new Vector3(x, 0, z), opts.yaw ?? 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/**
 * Runs frame by frame: a script for the hero, optionally a guard callback (hold guard this frame?) and a
 * per-frame hook. Returns every snapshot and event (with its frame).
 */
function play(h: H, frames: number, opts: { script?: unknown[]; guard?: (i: number, w: World) => boolean } = {}) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(opts.script ?? [])));
  const snaps: Snap[] = [];
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(0);
    if (opts.guard?.(i, h.world)) inp.held.guard = true;
    h.world.step(inp, 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  const hits = events.filter((e): e is HitEv => e.type === "hit");
  return { snaps, events, last: snaps.at(-1)!, hits, onHero: hits.filter((e) => e.target === PLAYER_ID) };
}

const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);
const enemy = (s: Snap, id: number) => s.enemies.find((e) => e.id === id)!;
const taps = (...frames: number[]) => frames.map((at) => ({ at, tap: ["attack"] }));

describe("enemies in the headless World", () => {
  it("an imp swarm reaches an idle hero, surrounds him and hits him (interrupting his attack)", async () => {
    const h = await arena();
    const ids = h.world.spawn("imp", 6, { x: 0, z: -1 });
    expect(ids).toHaveLength(6);
    const r = play(h, 320);
    expect(r.onHero.length).toBeGreaterThanOrEqual(3);
    expect(new Set(r.onHero.map((e) => e.attacker)).size).toBeGreaterThanOrEqual(2);
    expect(r.onHero.every((e) => ids.includes(e.attacker) && e.move.startsWith("imp."))).toBe(true);
    expect(of(r, "playerHurt").length).toBe(r.onHero.length);
    expect(r.last.player.hp).toBe(100 - r.onHero.reduce((s, e) => s + e.damage, 0));
    expect(of(r, "enemyTell").length).toBeGreaterThanOrEqual(r.onHero.length);
    // Normal (round 12 review): the waiting imps stand in the camera's frame (yaw 0 here: +z), close by
    const s = r.snaps[300]!;
    const p = s.player.pos;
    const bearing = (e: { pos: number[] }) => Math.atan2(e.pos[0]! - p[0]!, e.pos[2]! - p[2]!);
    for (const e of s.enemies) {
      expect(Math.hypot(e.pos[0]! - p[0]!, e.pos[2]! - p[2]!)).toBeLessThan(5);
      if (e.state === "move" || e.state === "idle") expect(Math.abs(bearing(e))).toBeLessThan((100 * Math.PI) / 180);
    }
    // Hard: they surround him (largest empty arc well under 180 degrees)
    const hh = await arena();
    hh.world.setDifficulty({ ai: "hard" });
    hh.world.spawn("imp", 6, { x: 0, z: -1 });
    const sh = play(hh, 320).snaps[300]!;
    const angles = sh.enemies.map((e) => Math.atan2(e.pos[0] - sh.player.pos[0], e.pos[2] - sh.player.pos[2])).sort((a, b) => a - b);
    const gaps = angles.map((a, i) => (i === 0 ? a + 2 * Math.PI - angles.at(-1)! : a - angles[i - 1]!));
    expect(Math.max(...gaps)).toBeLessThan(Math.PI * 0.8);
    hh.dispose();
    // a hit interrupts the hero's move
    const h2 = await arena();
    h2.world.spawn("imp", 1, { x: 0, z: -6.5 });
    const firstHit = play(h2, 200).onHero[0]!.at;
    const h3 = await arena();
    h3.world.spawn("imp", 1, { x: 0, z: -6.5 });
    const r3 = play(h3, firstHit + 2, { script: taps(firstHit - 3) });
    expect(r3.snaps[firstHit - 1]!.player.move).toBe("blade.s1");
    expect(r3.last.player.move).toBe(null);
    expect(r3.last.player.state).toBe("hurt");
    for (const x of [h, h2, h3]) x.dispose();
  });

  // round 12: the attack director replaced the round 7 tokens (2 melee, ranged free); on Normal every attack shares
  // the 2 slots, so the cap still holds here (the presets: tests/director-world.test.ts)
  it("at most 2 attackers at once (attack director, Normal), and they take turns", async () => {
    const h = await arena();
    h.world.spawn("imp", 8, { x: 0, z: -3 });
    h.world.spawn("brute", 1, { x: 3, z: -8 });
    const r = play(h, 600);
    const busy = (s: Snap) => s.enemies.filter((e) => e.state === "windup" || e.state === "attack" || e.state === "recover").length;
    expect(Math.max(...r.snaps.map(busy))).toBe(2);
    expect(Math.max(...r.snaps.map((s) => s.tokens))).toBeLessThanOrEqual(2);
    expect(new Set(r.onHero.map((e) => e.attacker)).size).toBeGreaterThanOrEqual(4);
    h.dispose();
  });

  it("guard blocks a frontal imp hit: no damage, a guard event, pushback; from behind it lands", async () => {
    const h = await arena();
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    const r = play(h, 160, { guard: () => true });
    const guards = of(r, "guard");
    expect(guards.length).toBeGreaterThanOrEqual(1);
    expect(guards[0]).toMatchObject({ defender: PLAYER_ID, attacker: imp, perfect: false });
    expect(r.onHero).toEqual([]);
    expect(r.last.player.hp).toBe(100);
    expect(r.snaps[guards[0]!.at]!.player.guard.up).toBe(true);
    expect(r.last.player.pos[2]).toBeLessThan(-8.1); // slid back a little
    expect(enemy(r.last, imp!).reaction).not.toBe("stagger");
    // same setup, hero guarding with his back to the imp
    const b = await arena({ yaw: Math.PI });
    b.world.spawn("imp", 1, { x: 0, z: -6.5 });
    const rb = play(b, 160, { guard: () => true });
    expect(of(rb, "guard")).toEqual([]);
    expect(rb.onHero.length).toBeGreaterThanOrEqual(1);
    h.dispose();
    b.dispose();
  });

  it("perfect guard (raised just before the hit) staggers the attacker and opens the Counter window", async () => {
    const h = await arena();
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    let raise = -1;
    const r = play(h, 200, {
      guard: (i, w) => {
        const e = w.enemyById(imp!)!;
        if (raise < 0 && e.enemy.state === "windup" && e.enemy.tell > 0 && e.enemy.tell <= 4) raise = i;
        return raise >= 0;
      },
    });
    const g = of(r, "guard")[0]!;
    expect(g).toMatchObject({ defender: PLAYER_ID, attacker: imp, perfect: true });
    expect(g.at - raise).toBeLessThan(GUARD.perfectWindow);
    expect(r.snaps[g.at]!.player.guard.lastPerfect).toBeGreaterThanOrEqual(0);
    expect(r.onHero).toEqual([]);
    const staggered = r.snaps.filter((s) => enemy(s, imp!).reaction === "stagger");
    expect(staggered.length).toBeGreaterThanOrEqual(GUARD.stagger - 2);
    expect(enemy(r.snaps[g.at + 5]!, imp!).state).toBe("hurt");
    const counter = of(r, "reactionAvailable");
    expect(counter.map((e) => e.command)).toEqual(["counter", null]);
    expect(counter[0]!.at).toBe(g.at);
    const recovered = r.snaps.findIndex((s, i) => i > g.at && enemy(s, imp!).reaction !== "stagger");
    expect(counter[1]!.at).toBe(recovered); // the window closes when the stagger ends
    expect(r.snaps[g.at + 1]!.counter).toMatchObject({ target: imp });
    // held for long before the hit = plain block, no stagger
    const late = await arena();
    late.world.spawn("imp", 1, { x: 0, z: -6.5 });
    const rl = play(late, 200, { guard: () => true });
    expect(of(rl, "guard")[0]!.perfect).toBe(false);
    expect(of(rl, "reactionAvailable")).toEqual([]);
    h.dispose();
    late.dispose();
  });

  it("the brute's shield blocks frontal blade hits; the launcher, Eclipse Breaker and hits from behind get through", async () => {
    const setup = async (behind = false) => {
      const h = await arena();
      const [brute] = h.world.spawn("brute", 1, { x: 0, z: -5.8 });
      h.world.setAi(false);
      if (behind) h.world.player.place(new Vector3(0, 0, -3.6), Math.PI);
      h.idle(2);
      h.world.drainEvents();
      return { h, id: brute! };
    };
    // frontal string: all blocked
    const f = await setup();
    const rf = play(f.h, 70, { script: taps(0, 8, 22) });
    expect(rf.snaps[1]!.enemies[0]!.guarding).toBe(true);
    expect(of(rf, "guard").map((e) => [e.defender, e.attacker, e.perfect])).toEqual([[f.id, 0, false], [f.id, 0, false], [f.id, 0, false]]);
    expect(rf.hits).toEqual([]);
    expect(enemy(rf.last, f.id).hp).toBe(ENEMIES.brute.hp);
    // launcher: breaks the guard and launches it
    const l = await setup();
    const rl = play(l.h, 60, { script: [{ at: 0, tap: ["lock"] }, { at: 2, move: [0, -1], tap: ["attack"] }, { at: 4, move: [0, 0] }] });
    expect(rl.snaps[1]!.lock).toBe(l.id);
    expect(of(rl, "guardBreak")).toMatchObject([{ defender: l.id }]);
    expect(rl.hits[0]).toMatchObject({ target: l.id, move: "blade.launcher", reaction: "launch" });
    expect(Math.max(...rl.snaps.map((s) => enemy(s, l.id).pos[1]))).toBeGreaterThan(2);
    // Eclipse Breaker (charged): the s1 before it is blocked, the breaker lands
    const c = await setup();
    const rc = play(c.h, 26 + T.charge1 + 40, { script: [{ at: 0, press: ["attack"] }, { at: 26 + T.charge1 + 5, release: ["attack"] }] });
    expect(of(rc, "guard")).toHaveLength(1);
    expect(of(rc, "guardBreak")).toHaveLength(1);
    expect(rc.hits).toMatchObject([{ target: c.id, move: "blade.charge", reaction: "stagger", damage: 34 }]);
    // from behind: lands
    const b = await setup(true);
    const rb = play(b.h, 30, { script: taps(0) });
    expect(of(rb, "guard")).toEqual([]);
    expect(rb.hits).toMatchObject([{ target: b.id, move: "blade.s1", damage: 10 }]);
    for (const x of [f, l, c, b]) x.h.dispose();
  });

  it("brute attacks are armored against light hits but still take damage", async () => {
    // first run: when does it start its attack?
    const h = await arena();
    const [brute] = h.world.spawn("brute", 1, { x: 0, z: -5.9 });
    const started = play(h, 200).snaps.findIndex((s) => enemy(s, brute!).state === "windup");
    expect(started).toBeGreaterThan(0);
    // same run again, slashing it during the windup: damage lands, the attack goes on
    const h2 = await arena();
    h2.world.spawn("brute", 1, { x: 0, z: -5.9 });
    const r2 = play(h2, started + 12, { script: taps(started + 1) });
    expect(r2.hits.find((e) => e.target === brute)).toMatchObject({ move: "blade.s1", damage: 10 });
    expect(of(r2, "guard")).toEqual([]);
    expect(enemy(r2.last, brute!).state).not.toBe("hurt");
    expect(enemy(r2.last, brute!).move).not.toBe(null);
    h.dispose();
    h2.dispose();
  });

  it("a wisp hovers out of sword reach, its orbs hit a standing hero, and air attacks juggle it down to the floor", async () => {
    const h = await arena();
    const [wisp] = h.world.spawn("wisp", 1, { x: 0, z: -2 });
    const r = play(h, 360);
    expect(r.snaps.every((s) => enemy(s, wisp!).pos[1] > 3)).toBe(true);
    expect(of(r, "projectile").some((e) => e.kind === "orb" && e.owner === wisp)).toBe(true);
    expect(r.onHero.some((e) => e.attacker === wisp && e.move === "wisp.cast")).toBe(true);
    expect(r.last.player.hp).toBeLessThan(100);
    // ground slashes cannot reach it; a jump + air attack can
    const j = await arena();
    const [w2] = j.world.spawn("wisp", 1, { x: 0, z: -6.4 });
    j.world.setAi(false);
    const ground = play(j, 40, { script: taps(0) });
    expect(ground.hits).toEqual([]);
    const air = play(j, 200, { script: [{ at: 0, tap: ["jump"] }, ...taps(12, 20)] });
    expect(air.hits[0]).toMatchObject({ target: w2, move: "blade.a1", reaction: "juggle" });
    expect(Math.min(...air.snaps.map((s) => enemy(s, w2!).pos[1]))).toBe(0); // knocked to the floor
    expect(air.snaps.some((s) => enemy(s, w2!).down)).toBe(true);
    const back = play(j, 200);
    expect(enemy(back.last, w2!).pos[1]).toBeCloseTo(ENEMIES.wisp.hover, 5); // floated back up
    h.dispose();
    j.dispose();
  });

  it("the sword throw reaches a wisp", async () => {
    const h = await arena();
    const [wisp] = h.world.spawn("wisp", 1, { x: 0, z: -3 });
    h.world.setAi(false);
    const r = play(h, 90, { script: [{ at: 0, tap: ["lock"] }, { at: 2, move: [1, 0], tap: ["attack"] }, { at: 4, move: [0, 0] }] });
    expect(r.hits.some((e) => e.target === wisp && e.move === "blade.throw")).toBe(true);
    h.dispose();
  });

  it("gunner bullets hit an idle hero, but a frontal guard blocks them", async () => {
    const run = async (guard: boolean) => {
      const h = await arena();
      const [gunner] = h.world.spawn("gunner", 1, { x: 0, z: 0 });
      const r = play(h, 240, { guard: () => guard });
      h.dispose();
      return { r, gunner: gunner! };
    };
    const open = await run(false);
    expect(of(open.r, "shot").some((e) => e.actor === open.gunner)).toBe(true);
    expect(open.r.onHero.some((e) => e.attacker === open.gunner && e.move === "gunner.shot")).toBe(true);
    expect(open.r.last.player.hp).toBeLessThan(100);
    // it aims before firing (telegraph + aim toward the hero)
    const aiming = open.r.snaps.find((s) => enemy(s, open.gunner).tell > 0)!;
    expect(enemy(aiming, open.gunner).aim[2]).toBeLessThan(-0.8);
    const guarded = await run(true);
    expect(guarded.r.onHero).toEqual([]);
    expect(of(guarded.r, "guard").some((e) => e.attacker === guarded.gunner)).toBe(true);
    expect(guarded.r.last.player.hp).toBe(100);
  });

  it("the gunner backs away from a close hero", async () => {
    const h = await arena();
    const [g] = h.world.spawn("gunner", 1, { x: 0, z: -5.5 });
    const r = play(h, 50);
    const d = (s: Snap) => Math.hypot(enemy(s, g!).pos[0] - s.player.pos[0], enemy(s, g!).pos[2] - s.player.pos[2]);
    expect(d(r.last)).toBeGreaterThan(d(r.snaps[0]!) + 1);
    h.dispose();
  });

  it("taking damage drops the style rank two ranks (playtest 2 #2)", async () => {
    const h = await arena();
    // high enough that the drain (it runs all the time now) still leaves a rank of A or so when the imp lands its hit
    h.world.style.points = STYLE.rankAt[6]! + 1;
    h.world.style.rank = 6;
    h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    const r = play(h, 150);
    const first = r.onHero[0]!;
    const before = r.snaps[first.at - 1]!.style.rank;
    expect(before).toBeGreaterThanOrEqual(2);
    expect(r.snaps[first.at]!.style.rank).toBe(before - 2);
    expect(of(r, "styleRank").some((e) => !e.up && e.at === first.at)).toBe(true);
    h.dispose();
  });

  it("at 0 HP the hero is knocked down, cannot be hit while down, and gets up ~2 s later with full HP", async () => {
    const h = await arena();
    h.world.spawn("imp", 4, { x: 0, z: -5 });
    h.world.player.hp = 5;
    const r = play(h, 420);
    const ko = r.onHero[0]!;
    expect(r.snaps[ko.at]!.player).toMatchObject({ hp: 0, hurt: { ko: true } });
    const downAt = r.snaps.findIndex((s) => s.player.hurt.down);
    expect(downAt).toBeGreaterThan(ko.at);
    const upAt = r.snaps.findIndex((s, i) => i > downAt && s.player.hp === 100);
    expect(upAt - downAt).toBeGreaterThanOrEqual(HERO.koFrames - 2);
    expect(upAt - ko.at).toBeLessThan(HERO.koFrames + 60);
    // no hits land from the knockout until the wake-up invulnerability ends
    const safeUntil = upAt + HERO.getUpFrames + HERO.wakeInvuln;
    expect(r.onHero.filter((e) => e.at > ko.at && e.at < safeUntil)).toEqual([]);
    const awake = r.snaps[upAt + HERO.getUpFrames + 1]!.player;
    expect(awake).toMatchObject({ hp: 100, state: "free", hurt: { reaction: null, down: false, ko: false } });
    h.dispose();
  });

  it("enemies die at 0 HP (death event), stop acting, and their corpse leaves after a moment", async () => {
    const h = await arena();
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.6 });
    h.world.setAi(false);
    h.world.enemyById(imp!)!.hp = 5;
    const r = play(h, 30, { script: taps(0) });
    expect(of(r, "death")).toMatchObject([{ actor: imp, kind: "imp" }]);
    expect(r.hits.find((e) => e.target === imp)?.killed).toBe(true);
    expect(enemy(r.last, imp!)).toMatchObject({ alive: false, state: "dead", hp: 0 });
    expect(r.last.lock).toBe(null);
    play(h, CORPSE_FRAMES);
    expect(h.world.enemies).toEqual([]);
    expect(h.world.targets.some((t) => t.id === imp)).toBe(false);
    h.dispose();
  });

  it("lock-on and the soft target include enemies", async () => {
    const h = await arena();
    const [g] = h.world.spawn("gunner", 1, { x: 0, z: -4 });
    h.world.setAi(false);
    const r = play(h, 5, { script: [{ at: 0, tap: ["lock"] }] });
    expect(r.last.lock).toBe(g);
    play(h, 3, { script: [{ at: 0, tap: ["lock"] }] });
    expect(h.world.snapshot().soft).toBe(g);
    h.dispose();
  });

  it("sandbox API: spawn validates and clips, setAi(false) freezes the AI, clearEnemies empties the arena", async () => {
    const h = await arena();
    const w = h.world;
    expect(() => w.spawn("dragon" as EnemyKind, 1)).toThrow(/unknown enemy kind/);
    expect(() => w.spawn("imp", 0)).toThrow();
    expect(() => w.spawn("imp", 2.5)).toThrow();
    expect(w.spawn("imp", 40)).toHaveLength(30);
    expect(w.spawn("gunner", 5)).toHaveLength(5);
    const spawned = w.drainEvents().filter((e) => e.type === "spawn");
    expect(spawned).toHaveLength(35);
    for (const e of w.enemies) expect(Math.hypot(e.pos.x, e.pos.z)).toBeLessThanOrEqual(ARENA_RADIUS - e.radius - 0.5 + 1e-9);
    w.setAi(false);
    const idle = play(h, 120);
    expect(idle.events.filter((e) => e.type === "moveStart" || e.type === "projectile")).toEqual([]);
    expect(idle.snaps.every((s) => s.tokens === 0)).toBe(true);
    w.setAi(true);
    play(h, 90);
    w.clearEnemies();
    expect(w.enemies).toEqual([]);
    expect(w.targets.every((t) => t.kind === "dummy")).toBe(true);
    expect(w.snapshot().projectiles.filter((p) => p.owner !== PLAYER_ID)).toEqual([]);
    expect(w.tokens.count).toBe(0);
    h.dispose();
  });

  it("is deterministic with enemies: same seed + same script = identical snapshots", async () => {
    const script = [
      ...taps(0, 8, 22), { at: 30, tap: ["lock"] }, { at: 50, move: [0, -1], press: ["attack"] }, { at: 51, move: [0, 0] }, { at: 70, release: ["attack"] },
      ...taps(90, 96, 102), { at: 140, press: ["guard"] }, { at: 220, release: ["guard"] }, { at: 260, move: [1, 0.3] }, { at: 330, move: [0, 0] },
      ...taps(340, 348, 362),
    ];
    const runOnce = async () => {
      const h = await headlessWorld(3);
      h.world.player.place(new Vector3(0, 0, -8), 0);
      h.world.spawn("imp", 5, { x: 0, z: -4 });
      h.world.spawn("wisp", 1);
      h.world.spawn("brute", 1, { x: -5, z: -8 });
      h.world.spawn("gunner", 1, { x: 6, z: -2 });
      const r = play(h, 480, { script });
      h.dispose();
      return r;
    };
    const a = await runOnce();
    const b = await runOnce();
    expect(a.snaps).toEqual(b.snaps);
    expect(a.events).toEqual(b.events);
    // a real fight (the attack director paces the crowd on Normal since round 12: fewer blows than the old 2-melee rule)
    expect(a.onHero.length).toBeGreaterThanOrEqual(2);
    expect(a.hits.filter((e) => e.attacker === PLAYER_ID).length).toBeGreaterThan(3);
  });
});
