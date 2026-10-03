import { Vector3 } from "@babylonjs/core";
import { GUN_DEFS, GUN_ORDER, GUNS } from "../src/combat/guns";
import { describe, expect, it } from "vitest";
import { SPELLS } from "../src/combat/decks";
import type { GameEvent } from "../src/combat/events";
import { GUARD } from "../src/combat/guard";
import { COMBO_TIMING as T } from "../src/combat/moves/blade";
import { SHIELD_CRASH_FRAMES } from "../src/combat/reactions";
import { SURGE_DT_CLASSIC } from "../src/combat/surge";
import { PLAYER_ID } from "../src/combat/types";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Ev = GameEvent & { at: number };
type HitEv = Extract<GameEvent, { type: "hit" }> & { at: number };

/** Hero placed; `dummies: false` breaks the training dummies for good (out of the way). */
async function arena(opts: { seed?: number; at?: [number, number]; yaw?: number; dummies?: boolean } = {}) {
  const h = await headlessWorld(opts.seed ?? 1);
  if (opts.dummies === false) for (const t of h.world.targets) t.kill(1e9);
  const [x, z] = opts.at ?? [0, 0.3];
  h.world.player.place(new Vector3(x, 0, z), opts.yaw ?? 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/** Frame-by-frame run of a hero script (+ optional per-frame guard hold). */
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
  return { snaps, events, last: snaps.at(-1)!, hits, byHero: hits.filter((e) => e.attacker === PLAYER_ID) };
}

const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);
const moves = (r: { events: Ev[] }) => of(r, "moveStart").filter((e) => e.actor === PLAYER_ID).map((e) => e.move);
const enemy = (s: Snap, id: number) => s.enemies.find((e) => e.id === id)!;
const target = (s: Snap, id: number) => s.targets.find((t) => t.id === id)!;
const taps = (action: string, ...frames: number[]) => frames.map((at) => ({ at, tap: [action] }));
/** Hold a deck modifier and tap a slot. */
/** A slot press at `at + 2`: magic = the number alone (decision 2a), items = with the items deck held round it. */
const deck = (at: number, which: "magic" | "itemDeck", slot: 1 | 2 | 3 | 4) =>
  which === "magic" ? [{ at: at + 2, tap: [`slot${slot}`] }] : [{ at, press: [which] }, { at: at + 2, tap: [`slot${slot}`] }, { at: at + 4, release: [which] }];

describe("arsenal in the headless World", () => {
  it("swap mid-combo: blade s1 -> swap -> the next attack continues with gauntlets j2; the 6-jab string lands 6 hits", async () => {
    const h = await arena();
    const r = play(h, 40, { script: [...taps("attack", 0), { at: 14, tap: ["swapNext", "attack"] }] });
    expect(moves(r)).toEqual(["blade.s1", "gauntlets.j2"]);
    expect(of(r, "weaponSwap")).toMatchObject([{ weapon: "gauntlets", at: 14 }]);
    expect(r.last.player.weapon).toBe("gauntlets");
    expect(r.byHero.map((e) => [e.move, e.weapon])).toEqual([["blade.s1", "blade"], ["gauntlets.j2", "gauntlets"]]);
    h.idle(60); // past the pause window, so the next tap is a fresh j1
    const s = play(h, 90, { script: taps("attack", 30, 36, 44, 52, 62, 72) });
    expect(moves(s)).toEqual(["gauntlets.j1", "gauntlets.j2", "gauntlets.j3", "gauntlets.j4", "gauntlets.j5", "gauntlets.j6"]);
    expect(s.byHero.map((e) => e.move)).toEqual(["gauntlets.j1", "gauntlets.j2", "gauntlets.j3", "gauntlets.j4", "gauntlets.j5", "gauntlets.j6"]);
    expect(s.byHero.at(-1)).toMatchObject({ reaction: "knockback", heavy: true });
    // swap back: Q goes the other way, even mid-swing (the swing plays on)
    h.idle(60);
    const early = play(h, 5, { script: [...taps("attack", 0), ...taps("swapPrev", 2)] });
    expect(early.last.player.weapon).toBe("blade");
    expect(early.last.player.move?.startsWith("gauntlets.")).toBe(true); // the gauntlet move started before the swap plays on
    h.dispose();
  });

  it("grab (lock + side) then throw: the thrown enemy flies into a second one and damages it", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    const [a, b] = [...h.world.spawn("imp", 1, { x: 0, z: -6.7 }), ...h.world.spawn("imp", 1, { x: 0, z: -3.6 })];
    h.world.setAi(false);
    const r = play(h, 80, { script: [{ at: 0, tap: ["swapNext", "lock"] }, { at: 3, move: [1, 0], tap: ["attack"] }, { at: 5, move: [0, 0] }, ...taps("attack", 14)] });
    expect(moves(r).slice(0, 3)).toEqual(["gauntlets.grab", "gauntlets.hold", "gauntlets.throw"]);
    const grabHit = r.byHero.find((e) => e.move === "gauntlets.grab")!;
    expect(grabHit).toMatchObject({ target: a, reaction: "grab" });
    expect(r.snaps[grabHit.at]!.held).toBe(a);
    expect(r.snaps[grabHit.at + 3]!.targets.find((t) => t.id === a)!.reaction).toBe("grab");
    expect(of(r, "throw")).toMatchObject([{ target: a, thrown: true }]);
    const crash = r.byHero.find((e) => e.target === b);
    expect(crash).toMatchObject({ move: "gauntlets.throw", damage: 15 });
    expect(crash!.dir.z).toBeGreaterThan(0.5); // pushed along the flight
    expect(enemy(r.last, b!).hp).toBe(40 - 15);
    expect(r.last.held).toBe(null);
    h.dispose();
  });

  it("holding a grab: pull the stick back + attack = suplex (slam behind, lands down); no input = auto throw", async () => {
    const setup = async () => {
      const h = await arena({ at: [0, -8], dummies: false });
      const [a] = h.world.spawn("imp", 1, { x: 0, z: -6.7 });
      h.world.enemyById(a!)!.hp = 200; // survive the slam
      h.world.setAi(false);
      return { h, a: a! };
    };
    const s = await setup();
    const r = play(s.h, 120, { script: [{ at: 0, tap: ["swapNext", "lock"] }, { at: 3, move: [1, 0], tap: ["attack"] }, { at: 5, move: [0, 0] }, { at: 12, tap: ["lock"] }, { at: 14, move: [0, -1], tap: ["attack"] }, { at: 16, move: [0, 0] }] });
    expect(moves(r).slice(0, 3)).toEqual(["gauntlets.grab", "gauntlets.hold", "gauntlets.suplex"]);
    expect(r.byHero.find((e) => e.move === "gauntlets.suplex" && e.target === s.a)).toMatchObject({ reaction: "slam", damage: 30 });
    expect(r.snaps.some((x) => enemy(x, s.a).down)).toBe(true);
    const auto = await setup();
    const ra = play(auto.h, 110, { script: [{ at: 0, tap: ["swapNext", "lock"] }, { at: 3, move: [1, 0], tap: ["attack"] }, { at: 5, move: [0, 0] }] });
    expect(moves(ra).slice(0, 3)).toEqual(["gauntlets.grab", "gauntlets.hold", "gauntlets.throw"]);
    expect(of(ra, "throw")).toHaveLength(1);
    s.h.dispose();
    auto.h.dispose();
  });

  it("an attack on a staggered enemy grabs it (gauntlets)", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.8 });
    h.world.setAi(false);
    const e = h.world.enemyById(imp!)!;
    e.body.applyHit({ damage: 0, reaction: "stagger", push: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 }, stun: 60, style: 0, heavy: false, blocked: false }, 0);
    const r = play(h, 20, { script: [{ at: 0, tap: ["swapNext"] }, ...taps("attack", 2)] });
    expect(moves(r)[0]).toBe("gauntlets.grab");
    expect(r.snaps.some((s) => s.held === imp)).toBe(true);
    h.dispose();
  });

  it("pistols keep a launched enemy airborne longer (juggle), aim at the lock target, and emit shots", async () => {
    const launchScript = [{ at: 0, tap: ["lock"] }, { at: 2, move: [0, -1], tap: ["attack"] }, { at: 4, move: [0, 0] }];
    const airborne = (r: ReturnType<typeof play>) => r.snaps.filter((s) => target(s, 1).airborne).length;
    const bare = await arena();
    const rb = play(bare, 200, { script: launchScript });
    const gun = await arena();
    const rg = play(gun, 200, { script: [...launchScript, ...taps("shoot", ...Array.from({ length: 16 }, (_, k) => 30 + k * 7))] });
    const shots = of(rg, "shot").filter((e) => e.actor === PLAYER_ID);
    expect(shots.length).toBeGreaterThanOrEqual(10);
    expect(shots.every((e) => !e.charged)).toBe(true);
    const bulletHits = rg.byHero.filter((e) => e.move === "guns.shot" && e.target === 1);
    expect(bulletHits.length).toBeGreaterThanOrEqual(6);
    expect(bulletHits.some((e) => e.reaction === "juggle")).toBe(true);
    expect(airborne(rg)).toBeGreaterThan(airborne(rb) + 20);
    bare.dispose();
    gun.dispose();
  });

  it("hold Shoot: the pistols auto-fire a steady stream (round 9), no charge", async () => {
    const h = await arena();
    const r = play(h, 90, { script: [{ at: 0, press: ["shoot"] }, { at: 60, release: ["shoot"] }] });
    expect(of(r, "charge")).toEqual([]);
    const shots = of(r, "shot").filter((e) => e.actor === PLAYER_ID);
    expect(shots.length).toBe(Math.ceil(60 / GUN_DEFS.pistols.interval));
    expect(shots.every((e) => !e.charged)).toBe(true);
    h.dispose();
  });

  it("R (gunNext) cycles pistols -> shotgun -> rocket -> spread -> pistols", async () => {
    const h = await arena();
    const r = play(h, 20, { script: taps("gunNext", 0, 4, 8, 12) });
    expect(of(r, "gunSwap").map((e) => e.gun)).toEqual(["shotgun", "rocket", "spread", "pistols"]);
    expect(r.last.player.guns.gun).toBe("pistols");
    expect(GUN_ORDER).toEqual(["pistols", "shotgun", "rocket", "spread"]);
    h.dispose();
  });

  it("shotgun: a close pellet cone knocks a group of imps back (round 11: no point-blank stagger blast)", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    h.world.setAi(false);
    h.world.player.guns.view.gun = "shotgun";
    const imps = h.world.spawn("imp", 3, { x: 0, z: -6.7 });
    const heroX = h.world.player.pos.x, heroZ = h.world.player.pos.z;
    const distBefore = new Map(imps.map((id) => { const p = h.world.enemyById(id)!.pos; return [id, Math.hypot(p.x - heroX, p.z - heroZ)]; }));
    const r = play(h, 40, { script: taps("shoot", 0) });
    expect(r.last.player.guns.gun).toBe("shotgun");
    const hits = r.byHero.filter((e) => e.move === "guns.shotgun");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => e.reaction === "knockback")).toBe(true); // pellets push the crowd back; no blast
    // every enemy a pellet knocked back ends up farther from the hero than before
    const pushedIds = new Set(hits.filter((e) => e.reaction === "knockback").map((e) => e.target));
    expect(pushedIds.size).toBeGreaterThan(0);
    for (const id of pushedIds) {
      const p = enemy(r.last, id).pos;
      const distAfter = Math.hypot(p[0] - heroX, p[2] - heroZ);
      expect(distAfter).toBeGreaterThan(distBefore.get(id)! + 0.15);
    }
    h.dispose();
  });

  it("rocket: splashes on contact, hitting every nearby enemy once; round 11: the one it touched takes the direct hit plus the splash", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    h.world.setAi(false);
    h.world.player.guns.view.gun = "rocket";
    const imps = h.world.spawn("imp", 3, { x: 0, z: -3 });
    for (const id of imps) h.world.enemyById(id)!.hp = h.world.enemyById(id)!.hpMax = 999;
    const r = play(h, 60, { script: taps("shoot", 0) });
    const hits = r.byHero.filter((e) => e.move === "guns.rocket");
    expect(new Set(hits.map((e) => e.target))).toEqual(new Set(imps));
    expect(hits.every((e) => e.reaction === "knockback")).toBe(true);
    const per = imps.map((id) => hits.filter((e) => e.target === id));
    const touched = per.filter((x) => x.length === 2);
    expect(touched).toHaveLength(1); // the direct victim: contact hit, then the splash (same step)
    expect(touched[0]!.map((e) => e.damage)).toEqual([8, 22]);
    expect(touched[0]![0]!.at).toBe(touched[0]![1]!.at);
    expect(per.filter((x) => x.length === 1)).toHaveLength(2); // the others: the splash once
    h.dispose();
  });

  it("rocket, charged: a full hold fires a bigger rocket that launches instead of knocking back", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    h.world.setAi(false);
    h.world.player.guns.view.gun = "rocket";
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -3 });
    const hold = GUNS.chargeFull + 10;
    const r = play(h, hold + 200, { script: [{ at: 0, press: ["shoot"] }, { at: hold, release: ["shoot"] }] });
    expect(of(r, "charge")).toMatchObject([{ level: 1, gun: true }]);
    const hit = r.byHero.find((e) => e.move === "guns.rocketCharged" && e.target === imp);
    expect(hit).toBeDefined();
    expect(hit!.reaction).toBe("launch");
    h.dispose();
  });

  it("spread burst: a wide spray (round 11: seeded random angles) hits several enemies spread across the angle at once", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    h.world.setAi(false);
    h.world.player.guns.view.gun = "spread";
    // roughly along the fan's center and +-17.5 degree rays (5 shots across 70 degrees), so 3 of the
    // 5 pellets each land on a different imp
    const [left] = h.world.spawn("imp", 1, { x: -1, z: -5 });
    const [mid] = h.world.spawn("imp", 1, { x: 0, z: -5 });
    const [right] = h.world.spawn("imp", 1, { x: 1, z: -5 });
    const r = play(h, 30, { script: taps("shoot", 0) });
    const targets = new Set(r.byHero.filter((e) => e.move === "guns.spread").map((e) => e.target));
    expect(targets.size).toBeGreaterThanOrEqual(2); // several enemies across the fan, not just the one dead ahead
    expect([left, mid, right].some((id) => targets.has(id!))).toBe(true);
    h.dispose();
  });

  it("Thunder strikes a hovering wisp from above (MP spent; 3 alone casts, no deck opens)", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    const [wisp] = h.world.spawn("wisp", 1, { x: 0, z: -4 });
    h.world.setAi(false);
    const r = play(h, 60, { script: deck(0, "magic", 3) });
    expect(of(r, "deck")).toEqual([]); // decision 2a: the number alone casts, no deck modifier
    expect(of(r, "spell")).toMatchObject([{ spell: "thunder", actor: PLAYER_ID }]);
    expect(moves(r)).toEqual(["magic.thunder"]);
    expect(r.byHero.find((e) => e.target === wisp)).toMatchObject({ move: "magic.thunder" });
    expect(r.last.player.mp).toBeLessThan(100 - SPELLS.thunder.cost + 2);
    h.dispose();
  });

  it("Fire homes in and bursts; Blizzard (Ice) slows an imp's AI to half speed", async () => {
    const f = await arena();
    const rf = play(f, 70, { script: [{ at: 0, tap: ["lock"] }, ...deck(1, "magic", 1)] });
    expect(rf.byHero.find((e) => e.move === "magic.fire")).toMatchObject({ target: 1, reaction: "knockback" });
    f.dispose();
    const h = await arena({ at: [0, -8], dummies: false });
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.3 });
    const r = play(h, 40, { script: deck(0, "magic", 2) });
    const hit = r.byHero.find((e) => e.target === imp && e.move === "magic.ice")!;
    expect(hit).toBeDefined();
    expect(enemy(r.snaps[hit.at]!, imp!).slow).toBeGreaterThan(100);
    // after the flinch: the AI clock (cooldown) runs at half speed
    const w = play(h, 60);
    const clock = w.snaps.map((s) => enemy(s, imp!)).filter((e) => e.reaction === null && e.cooldown > 0 && e.slow > 0);
    expect(clock.length).toBeGreaterThanOrEqual(10);
    const ticked = clock[0]!.cooldown - clock[9]!.cooldown;
    expect(ticked).toBeGreaterThanOrEqual(4);
    expect(ticked).toBeLessThanOrEqual(5);
    h.dispose();
  });

  it("Cure and items heal; not enough MP / no items left = castFail", async () => {
    const h = await arena();
    const p = h.world.player;
    p.hp = 40;
    const cure = play(h, 50, { script: deck(0, "magic", 4) });
    expect(of(cure, "spell")).toMatchObject([{ spell: "heal" }]);
    expect(cure.last.player.hp).toBe(40 + 35);
    expect(cure.last.player.mp).toBeLessThan(100 - SPELLS.heal.cost + 2);
    p.hp = 40;
    const potion = play(h, 50, { script: deck(0, "itemDeck", 1) });
    expect(of(potion, "item")).toMatchObject([{ item: "potion" }]);
    expect(potion.last.player).toMatchObject({ hp: 70, items: { potion: 4 } });
    p.hp = 10;
    p.mp.value = 5;
    const elixir = play(h, 50, { script: deck(0, "itemDeck", 3) });
    expect(elixir.last.player).toMatchObject({ hp: 100, items: { elixir: 0 } });
    expect(elixir.last.player.mp).toBeGreaterThan(99);
    const empty = play(h, 20, { script: deck(0, "itemDeck", 3) });
    expect(of(empty, "castFail")).toMatchObject([{ reason: "empty", slot: "elixir" }]);
    expect(moves(empty)).toEqual([]);
    p.mp.value = 5;
    const broke = play(h, 20, { script: deck(0, "magic", 1) });
    expect(of(broke, "castFail")).toMatchObject([{ reason: "mp", slot: "fire" }]);
    h.world.resetSandbox();
    expect(h.world.snapshot().player).toMatchObject({ hp: 100, mp: 100, items: { potion: 5, ether: 3, elixir: 1, megaPotion: 2 } });
    h.dispose();
  });

  it("Trigger Surge: needs 3 bars, x1.4 damage, faster moves, light hits do not interrupt, drains, F ends it", async () => {
    const h = await arena();
    const none = play(h, 5, { script: taps("surge", 0) });
    expect(of(none, "surge")).toEqual([]);
    h.world.giveMeter(10);
    const r = play(h, 40, { script: [...taps("surge", 0), ...taps("attack", 2)] });
    expect(of(r, "surge")).toMatchObject([{ on: true, at: 0 }]);
    expect(r.last.surgeActive).toBe(true);
    expect(r.last.player.surge).toBe(true);
    expect(r.byHero[0]).toMatchObject({ move: "blade.s1", damage: Math.round(10 * SURGE_DT_CLASSIC.damageMul) });
    const s1End = r.snaps.findIndex((s, i) => i > 2 && s.player.move === null);
    expect(s1End - 2).toBeLessThan(26); // s1 is 26 frames long at normal speed
    // a light hit (imp claw) lands but does not interrupt
    h.world.player.place(new Vector3(0, 0, -8), 0);
    h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    const hit = play(h, 150);
    const claw = hit.hits.find((e) => e.target === PLAYER_ID)!;
    expect(claw).toBeDefined();
    expect(hit.snaps[claw.at]!.player.hurt.reaction).toBe(null);
    expect(hit.snaps[claw.at]!.player.state).not.toBe("hurt");
    // F again ends it early
    const off = play(h, 3, { script: taps("surge", 0) });
    expect(of(off, "surge")).toMatchObject([{ on: false }]);
    expect(off.last.surgeActive).toBe(false);
    h.dispose();
  });

  it("the surge drains and ends by itself", async () => {
    const h = await arena();
    h.world.giveMeter(3);
    const r = play(h, 260, { script: taps("surge", 0) });
    const ends = of(r, "surge").map((e) => [e.on, e.at]);
    expect(ends[0]).toEqual([true, 0]);
    expect(ends[1]![0]).toBe(false);
    expect(ends[1]![1]).toBeCloseTo((30 / SURGE_DT_CLASSIC.drainPerSec) * 60, -1);
    h.dispose();
  });

  it("Counter: after a perfect guard, E strikes the staggered attacker (hero invulnerable meanwhile)", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    h.world.enemyById(imp!)!.hp = 400;
    let raise = -1;
    let used = -1;
    const hub = new InputHub([]);
    hub.setScript(new ScriptInput([]));
    const events: Ev[] = [];
    const snaps: Snap[] = [];
    for (let i = 0; i < 160; i++) {
      const inp = hub.sample(0);
      const e = h.world.enemyById(imp!)!;
      if (raise < 0 && e.enemy.state === "windup" && e.enemy.tell > 0 && e.enemy.tell <= 4) raise = i;
      if (raise >= 0 && used < 0) inp.held.guard = true;
      if (used < 0 && h.world.reaction.command === "counter") {
        inp.pressed.reaction = true;
        used = i;
      }
      h.world.step(inp, 1 / 60);
      snaps.push(h.world.snapshot());
      for (const ev of h.world.drainEvents()) events.push({ ...ev, at: i });
    }
    const r = { events };
    expect(of(r, "guard")[0]).toMatchObject({ perfect: true });
    expect(of(r, "reactionAvailable")[0]).toMatchObject({ command: "counter" });
    expect(of(r, "reactionUsed")).toMatchObject([{ command: "counter", at: used }]);
    const strike = events.find((e): e is HitEv => e.type === "hit" && e.move === "react.counter");
    expect(strike).toMatchObject({ target: imp, damage: 40, heavy: true });
    expect(snaps[used + 2]!.player.move).toBe("react.counter");
    expect(h.world.counter).toBe(null);
    h.dispose();
  });

  it("Shield Crash: a staggered brute loses its shield for a long time", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    const [brute] = h.world.spawn("brute", 1, { x: 0, z: -5.8 });
    h.world.setAi(false);
    const hold = 26 + T.charge1 + 5;
    const r = play(h, hold + 20, { script: [{ at: 0, press: ["attack"] }, { at: hold, release: ["attack"] }] });
    expect(r.byHero.at(-1)).toMatchObject({ move: "blade.charge", reaction: "stagger" });
    expect(h.world.reaction).toMatchObject({ command: "shieldCrash", target: brute });
    const c = play(h, 60, { script: taps("reaction", 0) });
    expect(of(c, "reactionUsed")).toMatchObject([{ command: "shieldCrash" }]);
    expect(c.byHero.find((e) => e.move === "react.shieldCrash")).toMatchObject({ target: brute });
    expect(enemy(c.last, brute!)).toMatchObject({ shield: false, guarding: false });
    expect(h.world.enemyById(brute!)!.mind.shieldDown).toBeGreaterThan(SHIELD_CRASH_FRAMES - 70);
    expect(h.world.enemyById(brute!)!.mind.shieldDown).toBeGreaterThan(GUARD.shieldDown);
    h.dispose();
  });

  it("Wisp Snare: yanks a hovering wisp down to the ground", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    const [wisp] = h.world.spawn("wisp", 1, { x: 0, z: -2 });
    h.world.setAi(false);
    h.idle(1);
    expect(h.world.reaction).toMatchObject({ command: "snare", target: wisp });
    const r = play(h, 90, { script: taps("reaction", 0) });
    expect(r.byHero.find((e) => e.move === "react.snare")).toMatchObject({ target: wisp, reaction: "slam" });
    expect(Math.min(...r.snaps.map((s) => enemy(s, wisp!).pos[1]))).toBe(0);
    expect(r.snaps.some((s) => enemy(s, wisp!).down)).toBe(true);
    h.dispose();
  });

  it("Finisher: an enemy under 15% HP is finished off; it beats the snare in priority", async () => {
    const h = await arena({ at: [0, -8], dummies: false });
    const [wisp] = h.world.spawn("wisp", 1, { x: 0, z: -2 });
    const [imp] = h.world.spawn("imp", 1, { x: 1.5, z: -6.5 });
    h.world.setAi(false);
    h.world.enemyById(imp!)!.hp = 5;
    h.idle(1);
    expect(h.world.reaction).toMatchObject({ command: "finisher", target: imp });
    const r = play(h, 60, { script: taps("reaction", 0) });
    expect(r.byHero.find((e) => e.move === "react.finisher")).toMatchObject({ target: imp, killed: true, damage: 5 });
    expect(of(r, "death")).toMatchObject([{ actor: imp }]);
    expect(h.world.reaction.command).toBe("snare"); // the next prompt
    expect(h.world.reaction.target).toBe(wisp);
    h.dispose();
  });

  it("projectile hits push the victim away from the shooter (along the flight), even when the shot overlaps past its centre", async () => {
    const w = await arena(); // hero at z 0.3, dummy at z 2
    const hold = 26 + T.charge2 + 5;
    const rw = play(w, hold + 40, { script: [{ at: 0, press: ["attack"] }, { at: hold, release: ["attack"] }] });
    const wave = rw.byHero.find((e) => e.move === "blade.wave" && e.target === 1)!;
    expect(wave).toBeDefined();
    expect(wave.dir.z).toBeGreaterThan(0.9);
    expect(target(rw.last, 1).pos[2]).toBeGreaterThan(2);
    w.dispose();
    const b = await arena({ at: [0, 1.1] }); // bullet spawns 0.5 m out: first overlap is past the dummy's centre
    const rb = play(b, 20, { script: taps("shoot", 0) });
    const bullet = rb.byHero.find((e) => e.move === "guns.shot")!;
    expect(bullet).toBeDefined();
    expect(bullet.dir.z).toBeGreaterThan(0.5); // flies from the right-hand muzzle, slightly diagonal; never back at the hero
    b.dispose();
  });

  it("is deterministic with the arsenal: same seed + script = identical snapshots and events", async () => {
    const script = [
      ...taps("attack", 0, 8), { at: 14, tap: ["swapNext", "attack"] }, ...taps("attack", 22, 30), { at: 40, tap: ["lock"] },
      ...taps("shoot", 50, 57, 64), ...deck(80, "magic", 1), ...deck(120, "magic", 2), ...deck(170, "magic", 3),
      ...taps("surge", 220), ...taps("attack", 225, 233, 241), { at: 260, move: [1, 0], tap: ["attack"] }, { at: 262, move: [0, 0] },
      ...taps("attack", 280), ...taps("reaction", 300, 340), ...deck(360, "itemDeck", 1),
    ];
    const once = async () => {
      const h = await headlessWorld(5);
      h.world.giveMeter(6);
      h.world.spawn("imp", 4, { x: 0, z: -2 });
      h.world.spawn("wisp", 1, { x: 3, z: -1 });
      h.world.spawn("brute", 1, { x: -3, z: -2 });
      const r = play(h, 420, { script });
      h.dispose();
      return r;
    };
    const a = await once();
    const b = await once();
    expect(a.snaps).toEqual(b.snaps);
    expect(a.events).toEqual(b.events);
    expect(a.byHero.length).toBeGreaterThan(8);
    expect(new Set(a.byHero.map((e) => e.move.split(".")[0])).size).toBeGreaterThanOrEqual(3);
  });
});
