import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { AERO, GRAVITY, MAGNET } from "../src/combat/decks";
import type { GameEvent } from "../src/combat/events";
import { PLAYER_ID } from "../src/combat/types";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { DODGE, MOBILITY, MOVE } from "../src/sim/player";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Ev = GameEvent & { at: number };
type HitEv = Extract<GameEvent, { type: "hit" }> & { at: number };

async function arena(opts: { at?: [number, number]; yaw?: number; dummies?: boolean; seed?: number } = {}) {
  const h = await headlessWorld(opts.seed ?? 1);
  if (opts.dummies === false) for (const t of h.world.targets) t.kill(1e9);
  const [x, z] = opts.at ?? [0, -8];
  h.world.player.place(new Vector3(x, 0, z), opts.yaw ?? 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/** Script run; `tweak(i, inp, w)` may edit each frame's input (reactive tests). */
function play(h: H, frames: number, script: unknown[] = [], tweak?: (i: number, inp: InputFrame, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(0);
    tweak?.(i, inp, h.world);
    h.world.step(inp, 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  const hits = events.filter((e): e is HitEv => e.type === "hit");
  return { snaps, events, last: snaps.at(-1)!, hits, byHero: hits.filter((e) => e.attacker === PLAYER_ID) };
}

const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);
const moves = (r: { events: Ev[] }) => of(r, "moveStart").filter((e) => e.actor === PLAYER_ID).map((e) => e.move);
const taps = (action: string, ...frames: number[]) => frames.map((at) => ({ at, tap: [action] }));
const flat = (s: Snap) => Math.hypot(s.player.vel[0], s.player.vel[2]);

describe("KH mobility (round 8, headless World)", () => {
  it("high jump, one air jump (event, count, higher apex), no second one, landing resets; not while reeling", async () => {
    const h = await arena({ dummies: false });
    const r = play(h, 130, [...taps("jump", 0, 20, 30)]);
    const apex1 = Math.max(...r.snaps.slice(0, 20).map((s) => s.player.pos[1]));
    expect(apex1).toBeGreaterThan(2.5);
    expect(apex1).toBeLessThan((MOVE.jumpSpeed * MOVE.jumpSpeed) / (2 * MOVE.gravity) + 0.05);
    expect(of(r, "airJump")).toMatchObject([{ actor: PLAYER_ID, at: 20 }]);
    expect(r.snaps[20]!.player.airJumps).toBe(1);
    expect(r.snaps[22]!.player.motion).toBe("airJump");
    expect(Math.max(...r.snaps.map((s) => s.player.pos[1]))).toBeGreaterThan(apex1 + 1.5);
    expect(r.last.player).toMatchObject({ grounded: true, airJumps: 0 });
    // knocked into the air: no air jump
    const k = await arena({ dummies: false });
    const p = k.world.player;
    p.takeHit({ damage: 0, reaction: "knockback", push: { x: 0, y: 6, z: 0 }, dir: { x: 0, y: 0, z: 1 }, stun: 30, style: 0, heavy: false, blocked: false }, 0);
    const rk = play(k, 20, taps("jump", 5));
    expect(of(rk, "airJump")).toEqual([]);
    h.dispose();
    k.dispose();
  });

  it("the air jump cancels an air attack past its cancel frame (DMC air hike)", async () => {
    const h = await arena({ dummies: false });
    const r = play(h, 60, [...taps("jump", 0), ...taps("attack", 10), ...taps("jump", 24)]);
    expect(moves(r)).toEqual(["blade.a1"]);
    expect(of(r, "airJump")).toMatchObject([{ at: 24 }]);
    expect(r.snaps[24]!.player.move).toBe(null);
    h.dispose();
  });

  it("glide: holding Jump after the air jump falls at ~2 m/s with faster air control; release or no air jump = normal fall", async () => {
    const h = await arena({ dummies: false, at: [0, -12] });
    const r = play(h, 125, [{ at: 0, tap: ["jump"] }, { at: 20, press: ["jump"], move: [0, 1] }, { at: 100, release: ["jump"] }]);
    const gl = r.snaps.slice(45, 100);
    expect(gl.every((s) => s.player.motion === "glide")).toBe(true);
    expect(Math.min(...gl.map((s) => s.player.vel[1]))).toBeGreaterThanOrEqual(-MOBILITY.glideFall - 1e-6);
    expect(flat(gl.at(-1)!)).toBeCloseTo(MOVE.runSpeed * MOBILITY.glideSpeed, 1);
    expect(r.snaps[110]!.player.motion).toBe("fall");
    expect(r.snaps[110]!.player.vel[1]).toBeLessThan(-MOBILITY.glideFall);
    const n = await arena({ dummies: false });
    const rn = play(n, 60, [{ at: 0, press: ["jump"] }]); // held from the first jump, air jump never used
    expect(rn.snaps.some((s) => s.player.motion === "glide")).toBe(false);
    h.dispose();
    n.dispose();
  });

  it("Quick Run while locked faces the run direction (round 9); a plain locked run still faces the target", async () => {
    const yawOfVel = (s: { player: { vel: number[] } }) => Math.atan2(s.player.vel[0]!, s.player.vel[2]!);
    const diff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const h = await arena({ at: [0, -4] });
    const r = play(h, 60, [{ at: 0, tap: ["lock"] }, { at: 2, move: [1, 0], press: ["rush"] }]);
    const s = r.snaps[38]!; // mid-run: at 18 m/s (decision #13) frame 55 is already at the arena's ring
    expect(s.player.motion).toBe("rush");
    expect(s.lock).not.toBe(null);
    expect(diff(s.player.yaw, yawOfVel(s))).toBeLessThan(0.15);
    const w = await arena({ at: [0, -4] });
    const rw = play(w, 60, [{ at: 0, tap: ["lock"] }, { at: 2, move: [1, 0] }]);
    const sw = rw.snaps[55]!;
    expect(sw.player.motion).toBe("run");
    expect(diff(sw.player.yaw, yawOfVel(sw))).toBeGreaterThan(1); // strafing: facing the dummy, moving sideways
    h.dispose();
    w.dispose();
  });

  it("Rush: a tap rolls (dodge, no run); holding while moving rolls into Quick Run at ~1.6x; not in the air", async () => {
    const h = await arena({ dummies: false, at: [0, -12] });
    const r = play(h, 100, [{ at: 0, move: [0, 1] }, { at: 5, tap: ["rush"] }, { at: 40, press: ["rush"] }, { at: 90, release: ["rush"] }]);
    const dodges = of(r, "dodge");
    expect(dodges.map((e) => e.at)).toEqual([5, 40]);
    expect(dodges[0]!.dir.z).toBeCloseTo(1); // stick direction
    expect(of(r, "rush").map((e) => e.at)).toEqual([40 + DODGE.dashFrames]); // the held roll flows into the run
    expect(r.snaps.slice(5, 5 + DODGE.frames).every((s) => s.player.motion === "dodge")).toBe(true);
    expect(r.snaps[30]!.player.motion).toBe("run");
    expect(r.snaps[70]!.player.motion).toBe("rush");
    expect(flat(r.snaps[70]!)).toBeCloseTo(MOVE.runSpeed * MOBILITY.rushRun, 1);
    expect(r.snaps[95]!.player.motion).toBe("run");
    const a = await arena({ dummies: false });
    const ra = play(a, 30, [{ at: 0, tap: ["jump"] }, { at: 10, tap: ["rush"] }]);
    expect(of(ra, "dodge")).toEqual([]);
    h.dispose();
    a.dispose();
  });

  it("dodge: backward without stick, 15 invulnerable frames, cancel rules (neutral / guard / a connected attack's recovery, not a whiff)", async () => {
    const h = await arena({ dummies: false });
    const r = play(h, 30, taps("rush", 0));
    expect(of(r, "dodge")[0]!.dir.z).toBeCloseTo(-1);
    const h2 = await arena({ dummies: false });
    const vuln: boolean[] = [];
    play(h2, 25, taps("rush", 0), (_i, _inp, w) => vuln.push(w.player.vulnerable));
    // vuln[i] is read before step i: steps 1..15 run with the roll's 15 invulnerable frames
    expect(vuln.slice(1, 16).every((v) => !v)).toBe(true);
    expect(vuln[16]).toBe(true);
    // a whiffed s1 cannot be dodge-cancelled in its recovery; a connected one can
    const whiff = await arena({ dummies: false });
    const rw = play(whiff, 20, [...taps("attack", 0), ...taps("rush", 12)]);
    expect(of(rw, "dodge")).toEqual([]);
    const hit = await arena({ at: [0, 0.3] }); // dummy 1 in reach
    const rh = play(hit, 20, [...taps("attack", 0), ...taps("rush", 12)]);
    expect(rh.byHero[0]).toMatchObject({ move: "blade.s1" });
    expect(of(rh, "dodge")).toMatchObject([{ at: 12 }]);
    expect(rh.snaps[12]!.player.move).toBe(null);
    const g = await arena({ dummies: false });
    const rg = play(g, 20, [{ at: 0, press: ["guard"] }, { at: 10, tap: ["rush"] }]);
    expect(of(rg, "dodge")).toMatchObject([{ at: 10 }]);
    for (const x of [h, h2, whiff, hit, g]) x.dispose();
  });

  it("perfect dodge: a claw that would land during the invulnerable frames is dodged (event, slow-mo, style), no damage", async () => {
    const h = await arena({ dummies: false });
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    let pressed = -1;
    const r = play(h, 160, [], (i, inp, w) => {
      const e = w.enemyById(imp!)!;
      if (pressed < 0 && e.enemy.state === "windup" && e.enemy.tell > 0 && e.enemy.tell <= 2) {
        pressed = i;
        inp.pressed.rush = inp.held.rush = true;
        inp.moveY = 1; // roll into it: still inside the claw's reach when it lands
      }
    });
    expect(pressed).toBeGreaterThan(0);
    const pd = of(r, "perfectDodge");
    expect(pd).toMatchObject([{ actor: PLAYER_ID, attacker: imp }]);
    expect(pd[0]!.at - pressed).toBeLessThan(DODGE.invuln);
    expect(r.snaps[pd[0]!.at]!.slowMo).toBe(DODGE.slowMo);
    expect(r.snaps[pd[0]!.at]!.style.points).toBeGreaterThan(0);
    expect(r.hits.filter((e) => e.target === PLAYER_ID && e.at <= pd[0]!.at + 5)).toEqual([]);
    expect(r.snaps[pd[0]!.at + 10]!.slowMo).toBe(DODGE.slowMo - 10);
    h.dispose();
  });

  it("perfect dodge works on shots too: the bullet flies on through the rolling hero", async () => {
    const h = await arena({ dummies: false });
    const [gunner] = h.world.spawn("gunner", 1, { x: 0, z: 0 });
    let pressed = -1;
    const r = play(h, 200, [], (i, inp, w) => {
      if (pressed >= 0) return;
      const p = w.player.pos;
      const bullet = w.projectiles.find((x) => x.kind === "bullet" && Math.hypot(x.pos.x - p.x, x.pos.z - p.z) < 1.2);
      if (bullet) {
        pressed = i;
        inp.pressed.rush = inp.held.rush = true;
        inp.moveX = 1;
      }
    });
    expect(pressed).toBeGreaterThan(0);
    expect(of(r, "perfectDodge")).toMatchObject([{ attacker: gunner }]);
    expect(r.hits.filter((e) => e.target === PLAYER_ID && e.at < pressed + 10)).toEqual([]);
    h.dispose();
  });

  it("air guard: raising it in the air hangs ~0.3 s, then a slow drift; it blocks shots; landing keeps the guard", async () => {
    const h = await arena({ dummies: false });
    const r = play(h, 160, [{ at: 0, tap: ["jump"] }, { at: 20, press: ["guard"] }]);
    const hang = r.snaps.slice(20, 20 + MOBILITY.airGuardHang).map((s) => s.player.pos[1]);
    expect(new Set(hang).size).toBe(1);
    expect(r.snaps[20]!.player.guard).toMatchObject({ up: true, air: true });
    expect(r.snaps[50]!.player.vel[1]).toBeCloseTo(-MOBILITY.airGuardDrift, 5);
    expect(r.last.player.guard).toMatchObject({ up: true, air: false });
    expect(r.last.player.grounded).toBe(true);
    // a gunner's bullet against the air guard
    const g = await arena({ dummies: false });
    const [gunner] = g.world.spawn("gunner", 1, { x: 0, z: 0 });
    let jumpAt = -1;
    const rg = play(g, 200, [], (i, inp, w) => {
      const e = w.enemyById(gunner!)!;
      if (jumpAt < 0 && e.enemy.tell > 0 && e.enemy.tell <= 16) jumpAt = i;
      if (jumpAt >= 0 && i === jumpAt) inp.pressed.jump = inp.held.jump = true;
      if (jumpAt >= 0 && i >= jumpAt + 8) inp.held.guard = true;
    });
    const blocked = of(rg, "guard").find((e) => e.attacker === gunner);
    expect(blocked).toBeDefined();
    expect(rg.snaps[blocked!.at]!.player.guard.air).toBe(true);
    expect(rg.snaps[blocked!.at]!.player.hp).toBe(100);
    h.dispose();
    g.dispose();
  });

  it("lock switching: wheel / flick jumps right and left in camera space (wrapping), and the lock hops when its target dies", async () => {
    const h = await arena({ dummies: false });
    const [left, mid, right] = [...h.world.spawn("imp", 1, { x: -4, z: -3 }), ...h.world.spawn("imp", 1, { x: 0, z: -3 }), ...h.world.spawn("imp", 1, { x: 4, z: -3 })];
    h.world.setAi(false);
    const r = play(h, 12, [...taps("lock", 0), ...taps("lockNext", 2, 4), ...taps("lockPrev", 6)]);
    expect(r.snaps[0]!.lock).toBe(mid);
    expect([r.snaps[2]!.lock, r.snaps[4]!.lock, r.snaps[6]!.lock]).toEqual([right, left, right]);
    expect(of(r, "lockSwitch").map((e) => [e.from, e.to])).toEqual([[mid, right], [right, left], [left, right]]);
    expect(of(r, "lock").map((e) => e.target)).toEqual([mid, right, left, right]);
    // unlocked: the wheel does nothing
    const free = play(h, 6, [...taps("lock", 0), ...taps("lockNext", 2)]);
    expect(free.last.lock).toBe(null);
    // the locked target dies: the lock hops to the nearest live one
    play(h, 3, taps("lock", 0));
    expect(h.world.lock.target?.id).toBe(mid);
    const e = h.world.enemyById(mid!)!;
    e.mind.cancel(h.world.tokens, 0);
    e.kill();
    const hop = play(h, 2);
    expect(of(hop, "lockSwitch")).toMatchObject([{ from: mid }]);
    expect([left, right]).toContain(hop.last.lock);
    h.dispose();
  });

  it("KH magnetism: a locked combo attack slides into reach (5 m) and hits; not beyond 7 m; not when already in reach", async () => {
    const run = async (gap: number) => {
      const h = await arena({ dummies: false });
      const [imp] = h.world.spawn("imp", 1, { x: 0, z: -8 + gap });
      h.world.setAi(false);
      const r = play(h, 40, [...taps("lock", 0), ...taps("attack", 2)]);
      h.dispose();
      return { r, imp: imp! };
    };
    const near = await run(5);
    const sliding = near.r.snaps.filter((s) => s.player.magnet);
    expect(sliding.length).toBeGreaterThan(5);
    expect(sliding.every((s) => s.player.frame === 0)).toBe(true); // the swing waits for the slide
    expect(near.r.byHero[0]).toMatchObject({ target: near.imp, move: "blade.s1" });
    expect(near.r.last.player.pos[2]).toBeGreaterThan(-8 + 2.5);
    const far = await run(8);
    expect(far.r.snaps.some((s) => s.player.magnet)).toBe(false);
    expect(far.r.byHero).toEqual([]);
    const close = await run(1.8);
    expect(close.r.snaps.some((s) => s.player.magnet)).toBe(false);
    expect(close.r.byHero).toHaveLength(1);
  });

  it("magnetism chains enemy to enemy (lock switch + attack), homes air attacks on a hovering wisp; the dash thrust keeps its role", async () => {
    const h = await arena({ dummies: false });
    const [a, b] = [...h.world.spawn("imp", 1, { x: 0, z: -3 }), ...h.world.spawn("imp", 1, { x: 4, z: -4 })];
    h.world.setAi(false);
    const r = play(h, 80, [...taps("lock", 0), ...taps("attack", 2), ...taps("lockNext", 40), ...taps("attack", 42)]);
    expect(r.byHero.map((e) => [e.target, e.move])).toEqual([[a, "blade.s1"], [b, "blade.s2"]]);
    const w = await arena({ dummies: false });
    const [wisp] = w.world.spawn("wisp", 1, { x: 0, z: -4.5 });
    w.world.setAi(false);
    const rw = play(w, 60, [...taps("lock", 0), ...taps("jump", 2), ...taps("attack", 14)]);
    expect(rw.snaps.some((s) => s.player.magnet && !s.player.grounded)).toBe(true);
    expect(rw.byHero.find((e) => e.target === wisp)).toMatchObject({ move: "blade.a1" });
    const t = await arena({ dummies: false });
    t.world.spawn("imp", 1, { x: 0, z: -3 });
    t.world.setAi(false);
    const rt = play(t, 30, [...taps("lock", 0), { at: 2, move: [0, 1], tap: ["attack"] }, { at: 4, move: [0, 0] }]);
    expect(moves(rt)).toEqual(["blade.thrust"]);
    expect(rt.snaps.some((s) => s.player.magnet)).toBe(false);
    for (const x of [h, w, t]) x.dispose();
  });

  it("swap anytime: blade s2 -> swap mid-swing -> the next attack is gauntlets j3", async () => {
    const h = await arena({ at: [0, 0.3] });
    const r = play(h, 60, [...taps("attack", 0, 8), ...taps("swapNext", 16), ...taps("attack", 20)]);
    expect(moves(r)).toEqual(["blade.s1", "blade.s2", "gauntlets.j3"]);
    expect(of(r, "weaponSwap")).toMatchObject([{ at: 16, weapon: "gauntlets" }]);
    expect(r.snaps[17]!.player).toMatchObject({ move: "blade.s2", weapon: "gauntlets" });
    h.dispose();
  });

  it("Gravity (round 9, KH final-Gravity): pulls a brute and a hovering wisp into a clump above the hero, holds, then crushes (through the brute's shield) and drops them; loadout + MP", async () => {
    const h = await arena({ dummies: false });
    const [brute, wisp] = [...h.world.spawn("brute", 1, { x: 0, z: -4 }), ...h.world.spawn("wisp", 1, { x: 1.2, z: -4 })];
    h.world.setAi(false);
    expect(() => h.world.setSpellLoadout(["fire", "fire", "ice", "heal"])).toThrow();
    h.world.setSpellLoadout(["fire", "ice", "thunder", "gravity"]);
    expect(h.world.player.deck.magic[3]).toMatchObject({ id: "gravity", name: "Gravity", cost: 26 });
    const b0 = h.world.enemyById(brute!)!.pos.clone();
    const r = play(h, 170, [...taps("lock", 0), { at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot4"] }, { at: 6, release: ["magicDeck"] }]);
    expect(of(r, "spell")).toMatchObject([{ spell: "gravity" }]);
    // no more a one-shot dome projectile: a pull, then a crush, both reported as gravityWell events
    expect(of(r, "projectile").some((e) => e.kind === "gravity")).toBe(false);
    const well = of(r, "gravityWell");
    expect(well.some((e) => e.phase === "pull")).toBe(true);
    expect(well.some((e) => e.phase === "crush")).toBe(true);
    // during the hold (fully pulled in, the body round the ball's height) both victims sit in a clump by the hero
    const heldSnaps = r.snaps.filter((s) => s.enemies.find((e) => e.id === brute)!.pos[1] + 2.5 * 0.55 > 2.2);
    expect(heldSnaps.length).toBeGreaterThan(0);
    const held = heldSnaps.at(-1)!;
    const bruteHeld = held!.enemies.find((e) => e.id === brute)!;
    expect(Math.hypot(bruteHeld.pos[0] - held!.player.pos[0], bruteHeld.pos[2] - held!.player.pos[2])).toBeLessThan(2.6);
    const wispHeld = held!.enemies.find((e) => e.id === wisp)!;
    expect(wispHeld.pos[1] + 1 * 0.55).toBeGreaterThan(1.5); // its body up in the clump, off the floor
    // the crush lands through the brute's shield (gravity ignores guard) as a share of its current HP; every
    // victim was lifted off the ground during the pull, so the crush drops all of them (reaction "slam")
    expect(of(r, "guard")).toEqual([]);
    expect(r.byHero.find((e) => e.target === brute)).toMatchObject({ move: "magic.gravity", reaction: "slam" });
    expect(r.byHero.find((e) => e.target === brute)!.damage).toBeGreaterThan(0);
    // dragged into the clump, nowhere near its original spot, then slammed down and dropped
    const bruteEnd = h.world.enemyById(brute!)!.pos;
    expect(Math.hypot(bruteEnd.x - b0.x, bruteEnd.z - b0.z)).toBeGreaterThan(1);
    expect(r.byHero.find((e) => e.target === wisp)).toMatchObject({ reaction: "slam" });
    expect(Math.min(...r.snaps.map((s) => s.enemies.find((e) => e.id === wisp)!.pos[1]))).toBe(0);
    // spent 26 MP on the cast (no melee hits along the way to refill it faster than passive regen)
    expect(r.last.player.mp).toBeLessThan(100 - 26 + 10);
    // at least GRAVITY_HIT.damage on a weak target
    const m = await arena({ dummies: false });
    const [imp] = m.world.spawn("imp", 1, { x: 0, z: -4 });
    m.world.setAi(false);
    m.world.enemyById(imp!)!.hp = 10;
    m.world.setSpellLoadout(["gravity", "ice", "thunder", "heal"]);
    const rm = play(m, 110, [...taps("lock", 0), { at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot1"] }, { at: 6, release: ["magicDeck"] }]);
    expect(rm.byHero.find((e) => e.target === imp)).toMatchObject({ damage: 6 });
    h.dispose();
    m.dispose();
  });

  it("Explosion (equipped): the ground-string finisher of both weapons becomes the burst that hits everything around", async () => {
    const h = await arena({ dummies: false });
    h.world.spawn("imp", 6, { x: 0, z: -8 });
    h.world.setAi(false);
    expect(h.world.equipAbility("explosion")).toEqual({ ok: true });
    expect(h.world.snapshot().player.abilities).toEqual({ ap: 3, apMax: 10, equipped: ["explosion"] });
    const r = play(h, 90, taps("attack", 0, 8, 22, 36));
    expect(moves(r)).toEqual(["blade.s1", "blade.s2", "blade.s3", "ability.explosion"]);
    const burst = r.byHero.filter((e) => e.move === "ability.explosion");
    expect(burst.length).toBeGreaterThanOrEqual(5);
    expect(burst.every((e) => e.reaction === "knockback")).toBe(true);
    expect(h.world.snapshot().player.mp).toBe(100);
    h.world.unequipAbility("explosion");
    h.idle(90);
    const plain = play(h, 60, taps("attack", 0, 8, 22, 36));
    expect(moves(plain).at(-1)).toBe("blade.s4");
    // gauntlets j6 too
    const g = await arena({ dummies: false });
    g.world.equipAbility("explosion");
    const rg = play(g, 90, [...taps("swapNext", 0), ...taps("attack", 2, 8, 16, 25, 35, 46)]);
    expect(moves(rg).at(-1)).toBe("ability.explosion");
    h.dispose();
    g.dispose();
  });

  it("reaction.active keeps the command and target while the reaction move runs", async () => {
    const h = await arena({ dummies: false });
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    h.world.setAi(false);
    h.world.enemyById(imp!)!.hp = 5;
    h.idle(1);
    const seen: (typeof h.world.reaction)[] = [];
    play(h, 70, taps("reaction", 0), (_i, _inp, w) => seen.push(structuredClone(w.reaction)));
    const r = play(h, 1);
    expect(seen[5]).toMatchObject({ command: null, active: { command: "finisher", target: imp } });
    expect(r.last.reaction.active).toBe(null);
    h.dispose();
  });

  it("reflect: a perfect guard sends a bullet back homing into the gunner (double damage + stagger); it never hits the hero", async () => {
    const h = await arena({ dummies: false });
    const [gunner] = h.world.spawn("gunner", 1, { x: 0, z: 0 });
    let raised = -1;
    const r = play(h, 200, [], (i, inp, w) => {
      const p = w.player.pos;
      if (raised < 0 && w.projectiles.some((x) => x.kind === "bullet" && x.owner === gunner && Math.hypot(x.pos.x - p.x, x.pos.z - p.z) < 2.5)) raised = i;
      if (raised >= 0) inp.held.guard = true;
    });
    const guard = of(r, "guard")[0]!;
    expect(guard).toMatchObject({ defender: PLAYER_ID, attacker: gunner, perfect: true });
    const rf = of(r, "reflect");
    expect(rf).toMatchObject([{ by: "guard", kind: "bullet", target: gunner }]);
    expect(r.snaps[rf[0]!.at]!.projectiles.find((x) => x.id === rf[0]!.id)?.owner).toBe(PLAYER_ID);
    const back = r.byHero.find((e) => e.move === "reflect.guard");
    expect(back).toMatchObject({ target: gunner, damage: 14, reaction: "stagger" });
    expect(r.hits.filter((e) => e.target === PLAYER_ID && e.at >= rf[0]!.at && e.at <= back!.at)).toEqual([]);
    expect(r.snaps[rf[0]!.at]!.player.hp).toBe(100);
    h.dispose();
  });

  it("reflect: a slash overlapping a wisp's orb bats it back into the wisp; a plain guard only blocks", async () => {
    const h = await arena({ dummies: false });
    const [wisp] = h.world.spawn("wisp", 1, { x: 0, z: -2 });
    let swung = -1;
    const r = play(h, 200, [], (i, inp, w) => {
      const p = w.player.pos;
      if (swung < 0 && w.projectiles.some((x) => x.kind === "orb" && Math.hypot(x.pos.x - p.x, x.pos.z - p.z) < 3)) {
        swung = i;
        inp.pressed.attack = inp.held.attack = true;
      }
    });
    expect(swung).toBeGreaterThan(0);
    expect(of(r, "reflect")).toMatchObject([{ by: "attack", kind: "orb", target: wisp }]);
    expect(r.byHero.find((e) => e.move === "reflect.attack")).toMatchObject({ target: wisp, damage: 10 });
    expect(r.hits.filter((e) => e.target === PLAYER_ID && e.move === "wisp.cast" && e.at < swung + 40)).toEqual([]);
    const g = await arena({ dummies: false });
    const [gunner] = g.world.spawn("gunner", 1, { x: 0, z: 0 });
    const rg = play(g, 200, [{ at: 0, press: ["guard"] }]);
    expect(of(rg, "guard").find((e) => e.attacker === gunner)).toMatchObject({ perfect: false });
    expect(of(rg, "reflect")).toEqual([]);
    expect(of(rg, "projectileEnd").some((e) => e.kind === "bullet")).toBe(true);
    h.dispose();
    g.dispose();
  });

  it("is deterministic with the round-8 mobility", async () => {
    const script = [
      ...taps("lock", 0), ...taps("attack", 2, 10), ...taps("lockNext", 40), ...taps("attack", 42), ...taps("swapNext", 50), ...taps("attack", 56),
      ...taps("jump", 90, 110), { at: 111, press: ["jump"], move: [0.5, 1] }, { at: 150, release: ["jump"], move: [0, 0] },
      { at: 200, move: [1, 0] }, ...taps("rush", 205), { at: 230, press: ["rush"] }, { at: 270, release: ["rush"], move: [0, 0] },
      { at: 280, press: ["guard"] }, { at: 300, release: ["guard"] }, ...taps("attack", 320, 328, 342, 356),
    ];
    const once = async () => {
      const h = await headlessWorld(9);
      h.world.equipAbility("explosion");
      h.world.spawn("imp", 4, { x: 0, z: -2 });
      h.world.spawn("gunner", 1, { x: 6, z: 4 });
      h.world.setAi(false); // AI determinism is covered in enemies-world; here the scripted mobility must all happen
      const r = play(h, 420, script);
      h.dispose();
      return r;
    };
    const a = await once();
    const b = await once();
    expect(a.snaps).toEqual(b.snaps);
    expect(a.events).toEqual(b.events);
    for (const t of ["airJump", "lockSwitch", "dodge", "rush", "weaponSwap"]) expect(a.events.some((e) => e.type === t), t).toBe(true);
    expect(a.snaps.some((s) => s.player.motion === "glide")).toBe(true);
    expect(a.snaps.some((s) => s.player.magnet)).toBe(true);
  });
});

describe("crowd control (round 9): Aero, Magnet, an empty magic slot", () => {
  it("Aero: knocks back (or launches) an imp touching the barrier, repeatedly, but only for the barrier's duration", async () => {
    const h = await arena({ dummies: false });
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -8.6 }); // right up against the hero at (0,0,-8)
    h.world.setAi(false);
    h.world.setSpellLoadout(["aero", "ice", "thunder", "heal"]);
    const castAt = 6; // press/tap/release below
    const frames = castAt + 10 /* spawn frame */ + AERO.frames + 30; // full duration + margin
    const r = play(h, frames, [{ at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot1"] }, { at: castAt + 2, release: ["magicDeck"] }]);
    expect(of(r, "spell")).toMatchObject([{ spell: "aero" }]);
    expect(of(r, "aero")).toHaveLength(1);
    const impHits = r.byHero.filter((e) => e.target === imp);
    expect(impHits.length).toBeGreaterThan(0);
    expect(impHits.every((e) => e.move === "magic.aero" && (e.reaction === "knockback" || e.reaction === "launch"))).toBe(true);
    // well after the barrier's duration, nothing more lands on it (it never blocks the hero's own attacks either)
    const endsBy = castAt + 10 + AERO.frames;
    expect(impHits.every((e) => e.at < endsBy)).toBe(true);
    expect(r.byHero.filter((e) => e.at >= endsBy + 10)).toEqual([]);
    h.dispose();
  });

  it("Magnet: holds a spread-out group of imps in a clump for its duration, ticking small damage", async () => {
    const h = await arena({ dummies: false });
    // the orb forms MAGNET.ahead m ahead of the hero (yaw 0 = +z), i.e. near (0, -8 + 5): spawn the ring there
    const imps = h.world.spawn("imp", 3, { x: 0, z: -3 });
    h.world.setAi(false);
    h.world.setSpellLoadout(["magnet", "ice", "thunder", "heal"]);
    const castAt = 6;
    const spawnAt = castAt + 14;
    const frames = spawnAt + MAGNET.pullFrames + MAGNET.holdFrames + 40;
    const r = play(h, frames, [{ at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot1"] }, { at: castAt + 2, release: ["magicDeck"] }]);
    expect(of(r, "spell")).toMatchObject([{ spell: "magnet" }]);
    const well = of(r, "magnetWell");
    expect(well.some((e) => e.phase === "pull")).toBe(true);
    const ticks = well.filter((e) => e.phase === "tick");
    expect(ticks.length).toBeGreaterThan(0);
    // held: every imp sits close to every other imp (a clump), well off its own spot
    const heldFrame = spawnAt + MAGNET.pullFrames + Math.floor(MAGNET.holdFrames / 2);
    const held = r.snaps[heldFrame]!;
    const pos = imps.map((id) => held.enemies.find((e) => e.id === id)!.pos);
    for (let i = 1; i < pos.length; i++) expect(Math.hypot(pos[i]![0] - pos[0]![0], pos[i]![2] - pos[0]![2])).toBeLessThan(2);
    // small tick damage lands on the group (so a follow-up Thunder or sweep can hit them together)
    const crushAt = well.find((e) => e.phase === "crush")!.at;
    const tickHits = r.byHero.filter((e) => imps.includes(e.target) && e.move === "magic.magnet" && e.at < crushAt);
    expect(tickHits.length).toBeGreaterThan(0);
    expect(tickHits.every((e) => e.damage <= 6)).toBe(true);
    // round 11 (KH2): the hold ends in a small crush that knocks the whole clump down (no plain "release")
    expect(well.some((e) => e.phase === "release")).toBe(false);
    expect(crushAt).toBe(well.find((e) => e.phase === "pull")!.at + MAGNET.pullFrames + MAGNET.holdFrames - 1); // the well steps on its cast frame too
    const crush = r.byHero.filter((e) => e.at === crushAt && e.move === "magic.magnet");
    expect(new Set(crush.map((e) => e.target))).toEqual(new Set(imps));
    expect(crush.every((e) => e.reaction === "slam" && e.damage <= 10)).toBe(true);
    const after = r.snaps.slice(crushAt);
    for (const id of imps) expect(after.some((s) => s.enemies.find((e) => e.id === id)!.down), `imp ${id} knocked down`).toBe(true);
    // the slam's bounce is a short hop at full gravity (the hold ticks' air hang used to float it back up ~1 m)
    for (const id of imps) {
      const ys = after.map((s) => s.enemies.find((e) => e.id === id)!.pos[1]!);
      const touch = ys.findIndex((y) => y < 0.02);
      expect(touch, `imp ${id} lands`).toBeGreaterThanOrEqual(0);
      expect(Math.max(...ys.slice(touch)), `imp ${id} bounce`).toBeLessThan(0.6);
    }
    h.dispose();
  });

  it("round 11 Aero: the cast shoves every enemy within ~4.5 m away at once, then the barrier runs as before", async () => {
    const h = await arena({ dummies: false });
    const p = h.world.player.pos;
    const near = h.world.spawn("imp", 1, { x: p.x + 2.5, z: p.z + 2 })[0]!;
    const brute = h.world.spawn("imp", 1, { x: p.x - 3, z: p.z + 1.5 })[0]!;
    const far = h.world.spawn("imp", 1, { x: p.x, z: p.z + 7.5 })[0]!;
    h.world.setAi(false);
    h.world.setSpellLoadout(["aero", "ice", "thunder", "heal"]);
    const dist = (s: ReturnType<typeof h.world.snapshot>, id: number) => {
      const e = s.enemies.find((x) => x.id === id)!;
      return Math.hypot(e.pos[0] - s.player.pos[0], e.pos[2] - s.player.pos[2]);
    };
    const s0 = h.world.snapshot();
    const r = play(h, 60, [{ at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot1"] }, { at: 8, release: ["magicDeck"] }]);
    const cast = of(r, "aero")[0]!;
    expect(cast.radius).toBeGreaterThanOrEqual(4);
    const pulse = r.byHero.filter((e) => e.at === cast.at && e.move === "magic.aero");
    expect(new Set(pulse.map((e) => e.target))).toEqual(new Set([near, brute]));
    expect(pulse.every((e) => e.reaction === "knockback")).toBe(true);
    const s1 = r.snaps[cast.at + 20]!;
    expect(dist(s1, near)).toBeGreaterThan(dist(s0, near) + 1.5);
    expect(dist(s1, brute)).toBeGreaterThan(dist(s0, brute) + 1);
    expect(Math.abs(dist(s1, far) - dist(s0, far))).toBeLessThan(0.3); // out of the pulse
    expect(h.world.fields.aeroLeft).toBeGreaterThan(0); // the 6 s barrier is running
    h.dispose();
  });

  it("round 11: Gravity and Magnet pull the training dummies too; they come down knocked down and get up where they land", async () => {
    const h = await arena();
    h.world.player.place(new Vector3(0, 0, -1), 0); // the dummies stand at (0,2), (-4,5), (4,5)
    h.idle(2);
    h.world.setSpellLoadout(["gravity", "magnet", "thunder", "heal"]);
    const dummy = h.world.targets.find((t) => !t.enemy)!;
    const r = play(h, 16 + GRAVITY.pullFrames + GRAVITY.holdFrames + 140, [{ at: 0, press: ["magicDeck"] }, { at: 1, tap: ["slot1"] }, { at: 4, release: ["magicDeck"] }]);
    const pulled = r.snaps[16 + GRAVITY.pullFrames]!.targets.find((t) => t.id === dummy.id)!;
    expect(pulled.pos[1]).toBeGreaterThan(1); // up in the clump
    const crushAt = of(r, "gravityWell").find((e) => e.phase === "crush")!.at;
    expect(r.byHero.some((e) => e.at === crushAt && e.target === dummy.id)).toBe(true);
    expect(r.snaps.slice(crushAt).some((s) => s.targets.find((t) => t.id === dummy.id)!.down)).toBe(true);
    const end = r.last.targets.find((t) => t.id === dummy.id)!;
    expect(end.pos[1]).toBeCloseTo(0, 3); // back on the floor, standing
    expect(end.down).toBe(false);
    expect(end.reaction).toBe(null);
    h.dispose();
  });

  it("an empty magic slot: no MP spent, no move; round 11: a cast-fail refusal that names the slot (HUD flash + deny sound)", async () => {
    const h = await arena({ dummies: false });
    h.world.setSpellLoadout(["fire", null, "thunder", "heal"]);
    const mp0 = h.world.player.mp.value;
    const r = play(h, 20, [{ at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot2"] }, { at: 6, release: ["magicDeck"] }]);
    expect(of(r, "spell")).toEqual([]);
    expect(of(r, "castFail")).toMatchObject([{ reason: "empty", deck: "magic", index: 1, slot: "" }]);
    expect(moves(r)).toEqual([]);
    expect(h.world.player.mp.value).toBe(mp0);
    h.dispose();
  });
});

// keep emptyFrame imported for ad-hoc debugging of a single step
void emptyFrame;
