import { describe, expect, it } from "vitest";
import { continuation, type ComboContext } from "../../src/combat/combo";
import { Decks, freshDeckView, ItemBag, ITEMS, MP, MpMeter, SPELLS, writeDeckView } from "../../src/combat/decks";
import { Fighter, type FighterInput } from "../../src/combat/fighter";
import { GUN_DEFS, GUN_MOVES, GUN_ORDER, GUN_PROJECTILES, GUNS, Guns, pelletDamage, randomSpreadDirs, SHOTGUN, SPREAD, type GunDef } from "../../src/combat/guns";
import { Rng } from "../../src/core/rng";
import { GAUNTLET_MOVES } from "../../src/combat/moves/gauntlets";
import { BLADE, GAUNTLETS } from "../../src/combat/movesets";
import { pickReaction, REACTIONS, type ReactionCandidate } from "../../src/combat/reactions";
import { SURGE_DT_CLASSIC, SurgeMeter } from "../../src/combat/surge";
import { freshFighterView } from "../../src/combat/types";

const DT = 1 / 60;
const ctx = (over: Partial<ComboContext> = {}): ComboContext => ({ air: false, current: null, cancellable: true, last: null, dir: null, far: false, ...over });
const g = (id: string) => GAUNTLETS.move(id);
const pick = (c: Partial<ComboContext>) => GAUNTLETS.resolve(ctx(c))?.move.id ?? null;

describe("gauntlets moveset", () => {
  it("is a big set (14+ moves) of gauntlets moves, anim keys = ids unless shared", () => {
    expect(GAUNTLET_MOVES.length).toBeGreaterThanOrEqual(14);
    expect(GAUNTLET_MOVES.every((m) => m.weapon === "gauntlets")).toBe(true);
    for (const m of GAUNTLET_MOVES) for (const h of m.hits) expect(h.to - h.from).toBeGreaterThanOrEqual(2); // Surge speed skips at most 1 frame
  });

  it("6-hit jab string, two pause branches (hundred fists, backfist)", () => {
    const chain = ["gauntlets.j1", "gauntlets.j2", "gauntlets.j3", "gauntlets.j4", "gauntlets.j5", "gauntlets.j6"];
    expect(pick({})).toBe("gauntlets.j1");
    for (let i = 0; i < 5; i++) expect(pick({ current: g(chain[i]!) })).toBe(chain[i + 1]);
    expect(pick({ current: null, last: { id: "gauntlets.j1", since: 20 } })).toBe("gauntlets.hundred");
    expect(pick({ current: null, last: { id: "gauntlets.j2", since: 20 } })).toBe("gauntlets.backfist");
    expect(pick({ current: null, last: { id: "gauntlets.j1", since: 3 } })).toBe("gauntlets.j2"); // within chain grace
  });

  it("lock commands: toward = dashing straight (also the far gap-closer), away = uppercut launcher, side = grab", () => {
    expect(pick({ dir: "toward" })).toBe("gauntlets.straight");
    expect(pick({ far: true })).toBe("gauntlets.straight");
    expect(pick({ dir: "away" })).toBe("gauntlets.uppercut");
    expect(pick({ dir: "side" })).toBe("gauntlets.grab");
    expect(g("gauntlets.uppercut").follow?.up).toBeGreaterThan(10);
    expect(g("gauntlets.uppercut").hits[0]!.reaction).toBe("launch");
  });

  it("attack on a staggered target grabs (gauntlets only; the blade just attacks)", () => {
    expect(pick({ grab: true })).toBe("gauntlets.grab");
    expect(BLADE.resolve(ctx({ grab: true }))?.move.id).toBe("blade.s1");
    expect(pick({ grab: true, dir: "away" })).toBe("gauntlets.uppercut"); // a stick command wins
  });

  it("charge: haymaker (lvl 1) and max haymaker (lvl 2) both break guards", () => {
    expect(GAUNTLETS.charge(1, false)?.id).toBe("gauntlets.haymaker");
    expect(GAUNTLETS.charge(2, false)?.id).toBe("gauntlets.haymaker2");
    expect(g("gauntlets.haymaker").hits[0]!.breaksGuard).toBe(true);
    expect(g("gauntlets.haymaker2").hits[0]!.breaksGuard).toBe(true);
  });

  it("holding a grab: attack / toward / side = throw, away = suplex (beats the '*' launcher edge); no input = auto throw", () => {
    const hold = g("gauntlets.hold");
    expect(hold.holds).toBe(true);
    expect(hold.next).toBe("gauntlets.throw");
    expect(pick({ current: hold })).toBe("gauntlets.throw");
    expect(pick({ current: hold, dir: "toward" })).toBe("gauntlets.throw");
    expect(pick({ current: hold, dir: "side" })).toBe("gauntlets.throw");
    expect(pick({ current: hold, dir: "away" })).toBe("gauntlets.suplex");
    expect(g("gauntlets.throw").release).toMatchObject({ thrown: true });
    expect(g("gauntlets.suplex").release?.hit.reaction).toBe("slam");
  });

  it("air: 4 punches, dive kick (toward), ground pound with a landing shockwave (away), air grab (side)", () => {
    const air = ["gauntlets.a1", "gauntlets.a2", "gauntlets.a3", "gauntlets.a4"];
    expect(pick({ air: true })).toBe("gauntlets.a1");
    for (let i = 0; i < 3; i++) expect(pick({ air: true, current: g(air[i]!) })).toBe(air[i + 1]);
    expect(pick({ air: true, dir: "toward" })).toBe("gauntlets.diveKick");
    expect(pick({ air: true, dir: "away" })).toBe("gauntlets.groundPound");
    expect(g("gauntlets.groundPound").landHit?.shape).toMatchObject({ kind: "arc", a0: -180, a1: 180 });
    expect(pick({ air: true, dir: "side" })).toBe("gauntlets.airGrab");
    expect(g("gauntlets.airGrab")).toMatchObject({ holds: true, release: { hit: { reaction: "slam" } } });
  });
});

describe("Fighter: weapon swap, Surge speed, chained moves", () => {
  const step = (f: Fighter, over: Partial<FighterInput> = {}) =>
    f.step({ attackPressed: false, attackHeld: false, grounded: true, landed: false, dir: null, far: false, ...over });

  it("swaps at any moment (round 8): the running move plays on, the next attack continues the string with the new weapon", () => {
    const f = new Fighter(BLADE, freshFighterView());
    expect(f.view.weapon).toBe("blade");
    step(f, { attackPressed: true, attackHeld: true });
    expect(f.move?.id).toBe("blade.s1");
    for (let i = 0; i < 5; i++) step(f);
    expect(f.swap(GAUNTLETS)).toBe(true); // mid-swing, before the cancel frame
    expect(f.move?.id).toBe("blade.s1"); // plays on
    expect(f.view.weapon).toBe("gauntlets");
    step(f, { attackPressed: true });
    for (let i = 0; i < 10 && f.move?.id === "blade.s1"; i++) step(f);
    expect(f.move?.id).toBe("gauntlets.j2"); // s1 is step 1 of 4 -> step 2 of the jab string
    expect(f.swap(GAUNTLETS)).toBe(false); // same weapon
  });

  it("swap continuation maps string steps both ways and for air strings; finishers end the combo", () => {
    const next = (from: string, prev: typeof BLADE, to: typeof BLADE, air = false) => continuation(from, prev, to, air)?.id ?? null;
    expect(next("blade.s2", BLADE, GAUNTLETS)).toBe("gauntlets.j3");
    expect(next("blade.s3", BLADE, GAUNTLETS)).toBe("gauntlets.j4");
    expect(next("gauntlets.j2", GAUNTLETS, BLADE)).toBe("blade.s3");
    expect(next("gauntlets.j5", GAUNTLETS, BLADE)).toBe("blade.s4"); // clamped to the blade's finisher
    expect(next("blade.s4", BLADE, GAUNTLETS)).toBe(null); // a finisher ends the string
    expect(next("blade.a2", BLADE, GAUNTLETS, true)).toBe("gauntlets.a3");
    expect(next("gauntlets.a3", GAUNTLETS, BLADE, true)).toBe("blade.a3");
    expect(next("blade.a1", BLADE, GAUNTLETS, false)).toBe(null); // air step on the ground: no carry
    expect(next("blade.launcher", BLADE, GAUNTLETS)).toBe(null); // not a string move
  });

  it("KH magnetism covers the attack / pause moves of both weapons (not the lock commands or grab holds)", () => {
    for (const id of ["blade.s1", "blade.s4", "blade.sweep", "blade.a1", "gauntlets.j1", "gauntlets.hundred", "gauntlets.a4"]) expect(BLADE.magnet.has(id) || GAUNTLETS.magnet.has(id)).toBe(true);
    for (const id of ["blade.thrust", "blade.launcher", "blade.lunge", "gauntlets.straight", "gauntlets.throw", "gauntlets.grab"]) expect(BLADE.magnet.has(id) || GAUNTLETS.magnet.has(id)).toBe(false);
  });

  it("Surge speed plays moves faster, still firing every frame event", () => {
    const run = (speed: number) => {
      const f = new Fighter(BLADE, freshFighterView());
      f.speed = speed;
      step(f, { attackPressed: true });
      let steps = 1;
      let swings = 0;
      while (f.move && steps < 200) {
        step(f);
        steps++;
        swings += f.events.filter((e) => e.type === "swing").length;
      }
      return { steps, swings };
    };
    const normal = run(1);
    const fast = run(SURGE_DT_CLASSIC.attackSpeed);
    const frames = BLADE.move("blade.s1").frames;
    expect(normal.steps).toBe(frames + 1); // the pressing step starts frame 0
    expect(fast.steps - 1).toBe(Math.ceil(frames / SURGE_DT_CLASSIC.attackSpeed));
    expect(fast.swings).toBe(1);
    expect(normal.swings).toBe(1);
  });

  it("forced moves run outside the graph; a move with `next` chains into it (hold -> auto throw)", () => {
    const f = new Fighter(GAUNTLETS, freshFighterView());
    f.forceMove(g("gauntlets.hold"));
    expect(f.move?.id).toBe("gauntlets.hold");
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      step(f);
      for (const e of f.events) if (e.type === "moveStart" || e.type === "release") seen.push(`${e.type}:${e.move.id}`);
    }
    expect(seen).toEqual(["moveStart:gauntlets.throw", "release:gauntlets.throw"]);
  });

  it("the thrown blade does not lock the gauntlets", () => {
    const f = new Fighter(GAUNTLETS, freshFighterView());
    f.bladeOut = false;
    step(f, { attackPressed: true });
    expect(f.move?.id).toBe("gauntlets.j1");
  });
});

describe("guns (round 9: pistols, shotgun, rocket launcher, spread burst)", () => {
  const run = (g: Guns, frames: number, input: (i: number) => { pressed?: boolean; down?: boolean; canFire?: boolean }, def: Pick<GunDef, "trigger" | "interval"> = GUN_DEFS.rocket) => {
    const out: { at: number; charged: boolean }[] = [];
    const charges: number[] = [];
    for (let i = 0; i < frames; i++) {
      const x = input(i);
      g.step(x.pressed ?? false, x.down ?? false, x.canFire ?? true, i, def);
      for (const e of g.events) if (e.type === "fire") out.push({ at: i, charged: e.charged });
      else charges.push(i);
    }
    return { shots: out, charges };
  };

  it("GUN_ORDER lists all four, each with its own trigger and fire-rate interval", () => {
    expect(GUN_ORDER).toEqual(["pistols", "shotgun", "rocket", "spread"]);
    expect(GUN_DEFS.pistols).toMatchObject({ trigger: "auto", interval: 5 });
    expect(GUN_DEFS.shotgun).toMatchObject({ trigger: "auto" });
    expect(GUN_DEFS.rocket).toMatchObject({ trigger: "charge" });
    expect(GUN_DEFS.spread).toMatchObject({ trigger: "auto" });
    // shotgun (crowd control) fires slower than the pistols; spread burst faster than the shotgun
    expect(GUN_DEFS.shotgun.interval).toBeGreaterThan(GUN_DEFS.pistols.interval);
    expect(GUN_DEFS.spread.interval).toBeLessThan(GUN_DEFS.shotgun.interval);
  });

  it("round 11: every gun fires about 25% faster than round 9 (7 / 26 / 40 / 14 frames)", () => {
    const before = { pistols: 7, shotgun: 26, rocket: 40, spread: 14 } as const;
    for (const id of GUN_ORDER) {
      const k = GUN_DEFS[id].interval / before[id];
      expect(k, id).toBeGreaterThanOrEqual(0.7);
      expect(k, id).toBeLessThanOrEqual(0.8);
    }
  });

  it("round 11 shotgun: pellets hit harder up close (7 x 5 = 35 point blank, about the old pellets + blast) and fall off to the range", () => {
    expect(pelletDamage(0)).toBe(SHOTGUN.nearDamage);
    expect(pelletDamage(SHOTGUN.near)).toBe(SHOTGUN.nearDamage);
    expect(pelletDamage(SHOTGUN.range)).toBe(SHOTGUN.farDamage);
    expect(pelletDamage(99)).toBe(SHOTGUN.farDamage);
    expect(pelletDamage(4.5)).toBeLessThan(pelletDamage(3));
    expect(SHOTGUN.pellets * pelletDamage(1)).toBeGreaterThanOrEqual(7 * 3 + 12 - 2); // round 9: 7 pellets x 3 + the 12 blast
    expect(SHOTGUN.pellets * pelletDamage(1)).toBeLessThanOrEqual(7 * 3 + 12 + 4);
    expect(pelletDamage(Number.NaN)).toBe(SHOTGUN.farDamage);
    expect("blastHit" in SHOTGUN).toBe(false); // the point-blank blast is gone
  });

  it("round 11 spread burst: seeded random angles inside the fan (one per slice), the same seed gives the same spray", () => {
    const dir = { x: 0, y: 0, z: 1 };
    const a = randomSpreadDirs(dir, SPREAD.spreadDeg, SPREAD.shots, new Rng(7));
    const b = randomSpreadDirs(dir, SPREAD.spreadDeg, SPREAD.shots, new Rng(7));
    const c = randomSpreadDirs(dir, SPREAD.spreadDeg, SPREAD.shots, new Rng(8));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    const half = SPREAD.spreadDeg / 2;
    const slice = SPREAD.spreadDeg / SPREAD.shots;
    a.forEach((d, i) => {
      expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 9);
      const ang = (Math.atan2(d.x, d.z) * 180) / Math.PI;
      expect(Math.abs(ang)).toBeLessThanOrEqual(half + 1e-9);
      // stratified: shot i stays in slice i
      const lo = -half + slice * i;
      expect(ang).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(ang).toBeLessThanOrEqual(lo + slice + 1e-9);
    });
    // not the old even fan
    const even = Array.from({ length: SPREAD.shots }, (_, i) => -half + (SPREAD.spreadDeg * i) / (SPREAD.shots - 1));
    expect(a.map((d) => (Math.atan2(d.x, d.z) * 180) / Math.PI)).not.toEqual(even);
  });

  it("a tap fires one shot; mashing fires at most every `interval` frames; a press during the interval is buffered", () => {
    for (const def of [GUN_DEFS.pistols, GUN_DEFS.shotgun, GUN_DEFS.spread]) {
      expect(run(new Guns(), 20, (i) => ({ pressed: i === 0, down: i === 0 }), def).shots).toEqual([{ at: 0, charged: false }]);
      const mash = run(new Guns(), 90, (i) => ({ pressed: i % 3 === 0, down: i % 3 === 0 }), def).shots;
      expect(mash.length).toBe(Math.ceil(90 / def.interval));
      for (let k = 1; k < mash.length; k++) expect(mash[k]!.at - mash[k - 1]!.at).toBe(def.interval);
    }
  });

  it("auto trigger (pistols, shotgun, spread): holding fires every `interval` frames, a tap fires once, nothing while busy", () => {
    const def = GUN_DEFS.shotgun;
    const hold = run(new Guns(), 90, (i) => ({ pressed: i === 0, down: i < 80 }), def);
    expect(hold.charges).toEqual([]);
    expect(hold.shots.map((s) => s.at)).toEqual(Array.from({ length: Math.ceil(80 / def.interval) }, (_, k) => k * def.interval));
    expect(run(new Guns(), 20, (i) => ({ pressed: i === 0, down: i === 0 }), def).shots).toEqual([{ at: 0, charged: false }]);
    expect(run(new Guns(), 40, (i) => ({ pressed: i === 0, down: true, canFire: i >= 10 }), def).shots[0]).toEqual({ at: 10, charged: false });
  });

  it("charge trigger (rocket launcher): hold to charge: charge event at chargeFull, release fires one big rocket", () => {
    const hold = GUNS.chargeFull + 10;
    const r = run(new Guns(), hold + 5, (i) => ({ pressed: i === 0, down: i < hold }));
    expect(r.charges).toEqual([GUNS.chargeFull]);
    expect(r.shots).toEqual([{ at: 0, charged: false }, { at: hold, charged: true }]);
    const early = run(new Guns(), 40, (i) => ({ pressed: i === 0, down: i < 30 }));
    expect(early.shots).toEqual([{ at: 0, charged: false }]); // released before full: nothing more
  });

  it("no firing while busy; a charged release waits a few frames for the hero to free up", () => {
    const hold = GUNS.chargeFull + 2;
    const r = run(new Guns(), hold + 20, (i) => ({ pressed: i === 0, down: i < hold, canFire: i === 0 || i >= hold + 5 }));
    expect(r.shots).toEqual([{ at: 0, charged: false }, { at: hold + 5, charged: true }]);
    const busy = run(new Guns(), 30, (i) => ({ pressed: i === 0, down: i === 0, canFire: false }));
    expect(busy.shots).toEqual([]);
  });

  it("the charged rocket is bigger, slower and launches; the plain one knocks back (round 9)", () => {
    const rocket = GUN_PROJECTILES.find((d) => d.kind === "rocket")!;
    const big = GUN_PROJECTILES.find((d) => d.kind === "rocketCharged")!;
    expect(big.speed).toBeLessThan(rocket.speed);
    expect(big.radius).toBeGreaterThan(rocket.radius);
    expect(big.burst!.radius).toBeGreaterThan(rocket.burst!.radius);
    expect(big.burst!.hit.damage).toBeGreaterThan(rocket.burst!.hit.damage);
    expect(big.hit.reaction).toBe("launch");
    expect(rocket.hit.reaction).toBe("knockback");
  });

  it("the pistols' round-8 charged pierce shot is gone: no bulletCharged kind or guns.charged move", () => {
    expect(GUN_PROJECTILES.some((d) => d.kind === ("bulletCharged" as never))).toBe(false);
    expect((GUN_MOVES as Record<string, unknown>).charged).toBeUndefined();
  });

  it("switching guns resets the trigger state (R cycle, round 9: Guns.reset)", () => {
    const g = new Guns();
    g.step(true, true, true, 0, GUN_DEFS.rocket);
    for (let i = 1; i < 20; i++) g.step(false, true, true, i, GUN_DEFS.rocket);
    expect(g.view.charge).toBeGreaterThan(0);
    g.reset();
    expect(g.view.charge).toBe(0);
    expect(g.view.level).toBe(0);
  });
});

describe("MP, items, decks", () => {
  it("spell costs and MP: spend, refuse when short, slow refill, faster on melee hits, capped", () => {
    expect([SPELLS.fire.cost, SPELLS.ice.cost, SPELLS.thunder.cost, SPELLS.heal.cost]).toEqual([12, 14, 18, 40]);
    const mp = new MpMeter();
    expect(mp.value).toBe(MP.max);
    expect(mp.spend(SPELLS.heal.cost)).toBe(true);
    expect(mp.spend(SPELLS.heal.cost)).toBe(true);
    expect(mp.spend(SPELLS.heal.cost)).toBe(false);
    expect(mp.value).toBe(20);
    for (let i = 0; i < 60; i++) mp.step(DT);
    expect(mp.value).toBeCloseTo(20 + MP.regenPerSec, 6);
    mp.onMeleeHit();
    expect(mp.value).toBeCloseTo(20 + MP.regenPerSec + MP.perMeleeHit, 6);
    mp.add(1000);
    expect(mp.value).toBe(MP.max);
  });

  it("items: start counts 5 / 3 / 1 / 2, use until empty, refill", () => {
    const bag = new ItemBag();
    expect(bag.counts).toEqual({ potion: 5, ether: 3, elixir: 1, megaPotion: 2 });
    expect(bag.use("elixir")).toBe(true);
    expect(bag.use("elixir")).toBe(false);
    expect(bag.counts.elixir).toBe(0);
    bag.refill();
    expect(bag.counts.elixir).toBe(ITEMS.elixir.start);
    expect([ITEMS.potion.hp, ITEMS.ether.mp, ITEMS.elixir.hp, ITEMS.elixir.mp]).toEqual([0.3, 0.5, 1, 1]);
  });

  it("decks: open while the modifier is held (first one wins); a slot with none open casts magic (decision 2a)", () => {
    const d = new Decks();
    const none = [false, false, false, false];
    expect(d.step(false, false, [true, false, false, false])).toEqual({ deck: "magic", slot: 0 });
    expect(d.events).toEqual([]);
    expect(d.step(true, false, none)).toBe(null);
    expect(d.events).toEqual([{ deck: "magic", open: true }]);
    expect(d.step(true, true, [false, false, true, false])).toEqual({ deck: "magic", slot: 2 });
    expect(d.step(false, true, none)).toBe(null);
    expect(d.events).toEqual([{ deck: "magic", open: false }, { deck: "items", open: true }]);
    expect(d.step(false, true, [true, false, false, false])).toEqual({ deck: "items", slot: 0 });
    d.step(false, false, none);
    expect(d.open).toBe(null);
  });

  it("deck view: usable follows MP and counts", () => {
    const v = freshDeckView();
    const mp = new MpMeter();
    const bag = new ItemBag();
    mp.value = 15;
    bag.counts.elixir = 0;
    writeDeckView(v, "magic", mp, bag);
    expect(v.open).toBe("magic");
    expect(v.magic.map((s) => s.usable)).toEqual([true, true, false, false]);
    expect(v.items.map((s) => [s.id, s.count, s.usable])).toEqual([["potion", 5, true], ["ether", 3, true], ["elixir", 0, false], ["megaPotion", 2, true]]);
  });
});

describe("Trigger Surge meter", () => {
  it("needs 3 of 10 bars, drains while active, ends when dry or on demand; light hits are armored", () => {
    const s = new SurgeMeter();
    s.value = 29;
    expect(s.canActivate).toBe(false);
    expect(s.activate()).toBe(false);
    s.value = 30;
    expect(s.bars).toBe(3);
    expect(s.activate()).toBe(true);
    expect(s.armors("flinch")).toBe(true);
    expect(s.armors("stagger")).toBe(true);
    expect(s.armors("knockback")).toBe(false);
    expect(s.armors("launch")).toBe(false);
    let frames = 0;
    while (!s.drain(DT) && frames < 10000) frames++;
    expect(frames + 1).toBeCloseTo((30 / SURGE_DT_CLASSIC.drainPerSec) * 60, -1);
    expect(s.active).toBe(false);
    expect(s.armors("flinch")).toBe(false);
    s.value = 80;
    s.activate();
    s.deactivate();
    expect(s.active).toBe(false);
    expect(s.value).toBe(80);
  });
});

describe("reaction command priority", () => {
  const c = (over: Partial<ReactionCandidate>): ReactionCandidate => ({
    id: 1, kind: "imp", enemy: true, dist: 2, hp: 40, hpMax: 40, staggered: false, airborne: false, down: false, shieldDown: 0, hasShield: false, hovering: false, ...over,
  });

  it("counter > finisher > shield crash > snare; nearest target within a command; ranges apply", () => {
    const counterImp = c({ id: 1, staggered: true });
    const weakImp = c({ id: 2, hp: 5 });
    const brute = c({ id: 3, kind: "brute", hp: 240, hpMax: 240, staggered: true, hasShield: true, shieldDown: 100 });
    const wisp = c({ id: 4, kind: "wisp", hovering: true, dist: 6 });
    const all = [wisp, brute, weakImp, counterImp];
    expect(pickReaction(all, 1)).toEqual({ command: "counter", target: 1 });
    expect(pickReaction(all, null)).toEqual({ command: "finisher", target: 2 });
    expect(pickReaction([wisp, brute], null)).toEqual({ command: "shieldCrash", target: 3 });
    expect(pickReaction([wisp], null)).toEqual({ command: "snare", target: 4 });
    expect(pickReaction([c({ id: 5, hp: 5, dist: 3 }), c({ id: 6, hp: 5, dist: 1 })], null)?.target).toBe(6);
    expect(pickReaction([c({ ...wisp, dist: REACTIONS.snare.range + 0.1 })], null)).toBe(null);
    expect(pickReaction([c({ id: 7, hp: 7 })], null)).toBe(null); // 7 / 40 = 17.5% > 15%
    expect(pickReaction([c({ ...brute, hasShield: false })], null)).toBe(null); // already crashed
    expect(pickReaction([c({ ...brute, airborne: true })], null)).toBe(null);
    expect(pickReaction([c({ id: 8, kind: "dummy", enemy: false, hp: 1, hpMax: 300 })], null)).toBe(null);
    expect(Object.values(REACTIONS).every((r) => r.move.invuln && r.move.effect && r.move.id === `react.${r.command}`)).toBe(true);
  });
});
