import { describe, expect, it } from "vitest";
import { READOUT, Readout } from "../../src/combat/readout";
import { rankFor, STYLE, STYLE_RANKS, StyleMeter, type StyleRules } from "../../src/combat/style";
import { categoryOf, weaponOf } from "../../src/combat/styleKeys";
import { SURGE_DT_CLASSIC, SURGE_MAX, SURGE_RANK_MUL, surgeGain, SurgeMeter } from "../../src/combat/surge";

const DT = 1 / 60;

describe("style meter", () => {
  it("ranks are D Dusk .. SSS Sunset Sky Shatter", () => {
    expect(STYLE_RANKS.slice(1).map((r) => `${r.letter} ${r.word}`)).toEqual([
      "D Dusk", "C Crescent", "B Blazing", "A Aurora", "S Starfall", "SS Supernova", "SSS Sunset Sky Shatter",
    ]);
  });

  it("rank thresholds", () => {
    expect(rankFor(0)).toBe(0);
    for (let r = 1; r < STYLE.rankAt.length; r++) {
      expect(rankFor(STYLE.rankAt[r]!)).toBe(r);
      expect(rankFor(STYLE.rankAt[r]! - 0.01)).toBe(r - 1);
    }
  });

  /** The shipped rules without the variety gates (tests of the other rules at SS / SSS). */
  const FREE: StyleRules = { ...STYLE, gates: [] };
  /** A meter at `points` with the matching rank (no hysteresis pending), no variety gates. */
  const at = (points: number) => {
    const s = new StyleMeter(FREE);
    s.points = points;
    s.rank = rankFor(points);
    return s;
  };

  it("move categories: light strings, heavies / branches, launchers / air, command moves, guns, magic, reactions / grapple", () => {
    const c = (m: string) => categoryOf(m);
    expect(["blade.s2", "gauntlets.j5", "whip.l3", "scythe.s4", "blade.sweep"].map(c)).toEqual(["light", "light", "light", "light", "light"]);
    // the far gap-closer lunges need no lock: light, even where lock + toward reaches the same move
    expect(["blade.lunge", "whip.lunge", "scythe.lunge", "gauntlets.straight"].map(c)).toEqual(["light", "light", "light", "light"]);
    expect(["blade.h2", "whip.llh", "scythe.lh", "blade.hl", "gauntlets.haymaker"].map(c)).toEqual(["heavy", "heavy", "heavy", "heavy", "heavy"]);
    expect(["blade.launcher", "scythe.heavyLauncher", "blade.a2", "gauntlets.diveKick", "whip.airHeavy"].map(c)).toEqual(["air", "air", "air", "air", "air"]);
    expect(["blade.thrust", "blade.throw", "whip.sweep", "scythe.hook", "blade.heavyToward", "gauntlets.grab", "whip.zip"].map(c)).toEqual(["command", "command", "command", "command", "command", "command", "command"]);
    expect(["guns.shot", "guns.rocketCharged", "magic.fire", "magic.aero"].map(c)).toEqual(["gun", "gun", "magic", "magic"]);
    expect(["react.finisher", "react.counter", "gauntlets.throw", "gauntlets.suplex", "gauntlets.groundSlam", "gauntlets.piledriver"].map(c)).toEqual(["reaction", "reaction", "reaction", "reaction", "reaction", "reaction"]);
    expect(c("dodge.perfect")).toBeNull();
    expect(["blade.s1", "gauntlets.j1", "whip.l2", "scythe.h1", "guns.shot", "react.finisher"].map(weaponOf)).toEqual(["blade", "gauntlets", "whip", "scythe", null, null]);
  });

  /** A gated meter with no drain, so only the gates move the rank. */
  const still = () => new StyleMeter({ ...STYLE, drain: STYLE.drain.map(() => 0), idleDrain: STYLE.idleDrain.map(() => 0) });
  const LIGHTS = ["blade.s2", "blade.s3", "blade.s4", "gauntlets.j2", "gauntlets.j3", "gauntlets.j4", "gauntlets.j5", "gauntlets.j6", "whip.l2", "whip.l3", "whip.l4", "whip.l5"];

  it("variety gate: SS needs 3 move categories in the window; until then the points stop just short of SS", () => {
    expect(STYLE.gates).toEqual([{ rank: 6, categories: 3, weapons: 0 }, { rank: 7, categories: 4, weapons: 2 }]);
    expect(STYLE.gateWindow).toBe(720); // ~10 s asked; 12 s lets a two-weapon routine show its 4 categories
    expect(STYLE.gateKeep).toBe(180);
    const s = still();
    let use = 0;
    for (let i = 0; i < 4; i++) for (const m of LIGHTS) s.addHit(m, ++use, 40); // light strings of three weapons only
    expect(s.rank).toBe(5);
    expect(s.progress).toBeCloseTo(STYLE.gateCap, 6); // the gauge visibly stops short of SS
    s.addHit("blade.h2", ++use, 40); // 2 categories: still S
    expect(s.rank).toBe(5);
    s.addHit("blade.thrust", ++use, 40); // 3: the cap lifts, the next gains climb
    s.addHit("scythe.s2", ++use, 40);
    expect(s.rank).toBe(6);
  });

  it("variety gate: SSS needs 4 categories AND 2 melee weapons; one weapon tops out just short of SSS", () => {
    const s = still();
    let use = 0;
    const blade = ["blade.s2", "blade.s3", "blade.s4", "blade.h2", "blade.h3", "blade.thrust", "blade.launcher", "blade.a2", "blade.llh", "blade.lllh", "blade.sweep", "blade.flurry"];
    for (let i = 0; i < 6; i++) for (const m of blade) s.addHit(m, ++use, 40);
    expect(s.rank).toBe(6); // 4 categories, one weapon
    expect(s.progress).toBeCloseTo(STYLE.gateCap, 6);
    s.addHit("guns.shot", ++use, 40); // a 5th category is not a 2nd weapon
    expect(s.rank).toBe(6);
    s.addHit("gauntlets.j3", ++use, 40); // the 2nd melee weapon
    s.addHit("gauntlets.j4", ++use, 40);
    expect(s.rank).toBe(7);
  });

  it("points landing exactly on a rank's floor drop the rank (a shown rank never has an empty gauge)", () => {
    const B = STYLE.rankAt[3]!;
    const s = at(B);
    s.points = B - STYLE.drain[3]! * STYLE.bandSeconds + STYLE.drain[3]! / 60; // one step above the floor
    s.step(DT); // lands on the floor (within float error)
    expect(s.rank === 3 ? s.progress : 1, "rank 3 with an empty gauge").toBeGreaterThan(0);
    const t = at(B);
    t.points = B - STYLE.drain[3]! * STYLE.bandSeconds; // exactly the floor
    t.addHit("x", 1, 0); // base 0: no gain, no settle
    t.step(0); // no drain: settles at the floor itself
    expect(t.rank).toBe(2);
  });

  it("while a gate caps the points, addHit returns only what was added (the readout's style points)", () => {
    const s = still();
    let use = 0;
    for (let i = 0; i < 4; i++) for (const m of LIGHTS) s.addHit(m, ++use, 40);
    expect(s.rank).toBe(5); // capped below SS
    const before = s.points;
    expect(s.addHit("whip.l2", ++use, 40)).toBe(Math.round((s.points - before) * 10) / 10);
    expect(s.addHit("whip.l3", ++use, 40)).toBe(0); // at the cap: nothing added, nothing reported
  });

  it("variety gate window: a move older than the window stops counting; a held rank keeps it gateKeep frames more", () => {
    const s = still();
    let use = 0;
    for (const m of ["blade.h2", "blade.thrust", "blade.launcher", "gauntlets.h2"]) s.addHit(m, ++use, 40); // heavy, command, air, 2 weapons
    for (let i = 0; i < 300; i++) s.step(DT);
    for (let i = 0; i < 3; i++) for (const m of LIGHTS) s.addHit(m, ++use, 40); // 5 s later: light strings
    expect(s.rank).toBe(7);
    for (let i = 300; i < STYLE.gateWindow + STYLE.gateKeep - 2; i++) s.step(DT); // the first four are about to expire
    expect(s.rank).toBe(7); // past the window, inside the keep margin of a held rank
    for (let i = 0; i < 4; i++) s.step(DT);
    expect(s.rank).toBe(5); // only light strings left in the window: SS and SSS gates both fail
    expect(s.progress).toBeCloseTo(STYLE.gateCap, 6);
    for (const m of ["blade.h3", "blade.heavyToward", "scythe.launcher"]) s.addHit(m, ++use, 40); // variety again
    s.addHit("whip.l2", ++use, 40);
    expect(s.rank).toBe(7);
  });

  it("variety: 12 remembered uses pay x1 / .5 / .25 / .1 / 0; hits of one use on one target (multi-hit) are not penalised", () => {
    expect(STYLE.memory).toBe(12);
    expect(STYLE.repeatMul).toEqual([1, 0.5, 0.25, 0.1, 0]);
    const s = new StyleMeter();
    expect(s.addHit("a", 1, 10)).toBe(10);
    expect(s.addHit("a", 1, 10)).toBe(10); // same use, same target: flurry ticks
    expect(s.addHit("a", 2, 10)).toBe(5);
    expect(s.addHit("a", 3, 10)).toBe(2.5);
    expect(s.addHit("a", 4, 10)).toBe(1);
    expect(s.addHit("a", 5, 10)).toBe(0);
    expect(s.addHit("b", 6, 10)).toBe(10);
  });

  it("variety memory is bounded at 12 uses: a move comes back to full value after 12 other uses, not before", () => {
    const s = new StyleMeter();
    s.addHit("a", 1, 10);
    for (let i = 0; i < STYLE.memory - 1; i++) s.addHit(`m${i}`, 10 + i, 10);
    expect(s.addHit("a", 98, 10)).toBe(5); // 11 others: the first use is still remembered
    const t = new StyleMeter();
    t.addHit("a", 1, 10);
    for (let i = 0; i < STYLE.memory; i++) t.addHit(`m${i}`, 10 + i, 10);
    expect(t.addHit("a", 99, 10)).toBe(10);
  });

  it("a repeated 4-move string sinks to x0.1 by its fourth pass (the old 6-use memory paid x0.7 forever)", () => {
    const s = new StyleMeter();
    const pay: number[] = [];
    let use = 0;
    for (let pass = 0; pass < 6; pass++) {
      for (const m of ["s1", "s2", "s3", "s4"]) {
        const p = s.addHit(m, ++use, 10);
        if (m === "s1") pay.push(p);
      }
    }
    expect(pay).toEqual([10, 5, 2.5, 1, 1, 1]);
  });

  it("crowd: targets 2-4 of one use add 35 / 25 / 15 %, more add nothing; a target keeps its share on multi-hits", () => {
    expect(STYLE.crowd).toEqual([0.35, 0.25, 0.15]);
    const s = new StyleMeter();
    expect(s.addHit("a", 1, 10, 101)).toBe(10);
    expect(s.addHit("a", 1, 10, 102)).toBe(3.5);
    expect(s.addHit("a", 1, 10, 103)).toBe(2.5);
    expect(s.addHit("a", 1, 10, 104)).toBe(1.5);
    expect(s.addHit("a", 1, 10, 105)).toBe(0);
    expect(s.addHit("a", 1, 10, 102)).toBe(3.5); // the second target hit again by the same use
    expect(s.addHit("a", 1, 10, 101)).toBe(10);
    // the crowd share stacks with the repeat multiplier
    expect(s.addHit("a", 2, 10, 101)).toBe(5);
    expect(s.addHit("a", 2, 10, 102)).toBe(1.8); // 10 x .5 x .35 = 1.75
  });

  it("a kill adds the kill bonus times the move's freshness (not times the crowd share)", () => {
    const s = new StyleMeter();
    expect(s.addHit("a", 1, 10, 1, true)).toBe(10 + STYLE.killBonus);
    expect(s.addHit("a", 2, 10, 1, true)).toBe(5 + STYLE.killBonus * 0.5);
    expect(s.addHit("a", 2, 10, 2, true)).toBe(1.8 + STYLE.killBonus * 0.5);
    expect(STYLE.killBonus).toBe(3); // 5 before decision #13's faster run (src/combat/style.ts)
  });

  it("the drain runs even while hitting, faster at higher ranks", () => {
    for (let r = 1; r < STYLE.drain.length; r++) expect(STYLE.drain[r]!).toBeGreaterThan(STYLE.drain[r - 1]!);
    const start = 385; // SS, mid rank
    const s = at(start);
    let gained = 0;
    for (let f = 0; f < 60; f++) {
      if (f % 10 === 0) gained += s.addHit(`m${f}`, f + 1, 1); // a fresh 1-point hit every 10 frames
      s.step(DT);
    }
    expect(gained).toBe(6);
    expect(s.rank).toBe(6);
    expect(s.points).toBeCloseTo(start + gained - STYLE.drain[6]!, 1);
  });

  it("idle: the faster idle decay replaces the drain after 2 s without a gain; an idle SSS lasts 1-2.2 s", () => {
    expect(STYLE.idleAfter).toBe(120);
    const s = at(410); // SS
    s.addHit("a", 1, 0.1);
    const p0 = s.points;
    for (let i = 0; i < STYLE.idleAfter; i++) s.step(DT);
    expect(s.rank).toBe(6);
    expect(s.points).toBeCloseTo(p0 - (STYLE.drain[6]! * STYLE.idleAfter) / 60, 1);
    const p1 = s.points;
    s.step(DT);
    expect(p1 - s.points).toBeCloseTo(STYLE.idleDrain[s.rank]! * DT, 3);
    // from a full meter the SSS letter stays about a second, then the meter keeps falling to nothing
    const top = at(STYLE.max);
    let f = 0;
    while (top.rank === 7) {
      top.step(DT);
      f++;
    }
    expect(f / 60).toBeGreaterThan(1);
    expect(f / 60).toBeLessThan(2.2); // the cap is 40 points over SSS (1.4 s of drain) plus the 0.6 s band under it
    for (let i = 0; i < 60 * 60; i++) top.step(DT);
    expect(top.rank).toBe(0);
    expect(top.points).toBe(0);
  });

  it("openers and first branches of every weapon (s1 / j1 / l1 / h1 / lh / hl) share ONE memory entry (random mashing restarts strings)", () => {
    const s = new StyleMeter();
    expect(s.addHit("blade.s1", 1, 10)).toBe(10);
    expect(s.addHit("gauntlets.j1", 2, 10)).toBe(5); // another weapon's opener is still "an opener"
    expect(s.addHit("whip.lh", 3, 10)).toBe(2.5);
    expect(s.addHit("scythe.hl", 4, 10)).toBe(1);
    expect(s.addHit("blade.h1", 5, 10)).toBe(0);
    expect(s.addHit("whip.l1", 6, 10)).toBe(0);
    // the rest of a string and every special move keep their own entries
    for (const m of ["blade.s2", "gauntlets.j2", "whip.l2", "scythe.h2", "blade.llh", "blade.lunge", "magic.aero"]) expect(s.addHit(m, 10 + m.length, 10)).toBe(10);
  });

  it("every command gesture is ONE entry across weapons; string steps keep their own; reactions share one", () => {
    const pays = (moves: string[]) => {
      const s = new StyleMeter();
      return moves.map((m, i) => s.addHit(m, i + 1, 10));
    };
    expect(pays(["blade.thrust", "gauntlets.straight", "whip.lunge", "scythe.lunge"])).toEqual([10, 5, 2.5, 1]); // lock + toward
    expect(pays(["blade.launcher", "gauntlets.uppercut", "whip.launcher", "scythe.launcher", "gauntlets.suplex"])).toEqual([10, 5, 2.5, 1, 0]); // away
    expect(pays(["scythe.hook", "whip.snatch", "gauntlets.groundSlam"])).toEqual([10, 5, 2.5]); // heavy + side
    expect(pays(["blade.heavyLauncher", "gauntlets.skyToss", "whip.heavyLauncher"])).toEqual([10, 5, 2.5]); // heavy + away
    expect(pays(["blade.charge", "gauntlets.haymaker2", "whip.charge"])).toEqual([10, 5, 2.5]); // charge
    expect(pays(["blade.plunge", "gauntlets.groundPound", "blade.launcher"])).toEqual([10, 5, 10]); // air away is its own gesture
    expect(pays(["blade.s2", "gauntlets.j2", "whip.l2", "scythe.h2", "blade.llh", "gauntlets.throw"])).toEqual([10, 10, 10, 10, 10, 10]);
    expect(pays(["react.finisher", "react.counter", "react.shieldCrash", "react.finisher"])).toEqual([10, 5, 2.5, 1]); // E
  });

  it("points band: promotes above the threshold, drops below it; a lone rank-up outlives its 0.77 s slam at every rank", () => {
    expect(STYLE.rankAt).toEqual([0, 20, 60, 120, 200, 280, 350, 420]);
    expect(STYLE.max).toBe(460);
    const B = STYLE.rankAt[3]!;
    const m = STYLE.drain[3]! * STYLE.bandSeconds;
    const s = at(B - 1);
    expect(s.rank).toBe(2);
    s.addHit("a", 1, 1);
    expect(s.points).toBe(B);
    expect(s.rank).toBe(2); // at the threshold: not yet
    s.addHit("b", 2, Math.ceil(m * 10) / 10);
    expect(s.rank).toBe(3); // the threshold + the band
    let f = 0;
    while (s.rank === 3 && f < 600) {
      expect(s.progress, "a shown rank never has an empty gauge").toBeGreaterThan(0);
      s.step(DT);
      f++;
    }
    expect(s.points).toBeLessThan(B - m);
    expect(s.points).toBeGreaterThan(B - m - STYLE.drain[3]! * DT * 1.01); // dropped on the step it crossed the floor
    expect(s.progress).toBeGreaterThan(0.7); // the rank below starts well filled
    // a rank reached right at its promotion point with nothing after stays for its whole rank-up animation
    for (let r = 1; r < STYLE.rankAt.length; r++) {
      const t = at(STYLE.rankAt[r]! - 1);
      t.addHit("x", 1, Math.ceil((1 + STYLE.drain[r]! * STYLE.bandSeconds) * 10) / 10);
      expect(t.rank).toBe(r);
      let g = 0;
      while (t.rank === r && g < 600) {
        t.step(DT);
        g++;
      }
      expect(g / 60, `rank ${r} kept`).toBeGreaterThanOrEqual(0.77);
    }
    // a dip under the threshold that the next hit refills changes nothing
    const d = at(B + 0.5);
    for (let i = 0; i < 6; i++) d.step(DT);
    expect(d.points).toBeLessThan(B);
    expect(d.rank).toBe(3);
    expect(d.progress).toBeGreaterThan(0);
  });

  it("a rank re-entered less than 1 s after losing it is a quiet regain (no slam); later it is a full rank-up", () => {
    const B = STYLE.rankAt[3]!;
    const s = at(B + 1);
    while (s.rank === 3) s.step(DT);
    for (let i = 0; i < STYLE.regainFrames - 5; i++) s.step(DT);
    s.addHit("big", 1, 30);
    expect(s.rank).toBe(3);
    expect(s.regain).toBe(true);
    const t = at(B + 1);
    while (t.rank === 3) t.step(DT);
    for (let i = 0; i < STYLE.regainFrames + 5; i++) t.step(DT);
    t.addHit("big", 1, 40);
    expect(t.rank).toBe(3);
    expect(t.regain).toBe(false);
    // a first climb is never a regain
    const u = new StyleMeter();
    u.addHit("x", 1, 25);
    expect(u.rank).toBe(1);
    expect(u.regain).toBe(false);
  });

  it("a splash kill adds the kill bonus times the freshness of the swing that splashed", () => {
    const s = new StyleMeter();
    s.addHit("blade.s4", 1, 10, 101);
    expect(s.addKill("blade.s4", 1, 102)).toBe(STYLE.killBonus);
    s.addHit("blade.s4", 2, 10, 103); // the same move again: x0.5
    expect(s.addKill("blade.s4", 2, 104)).toBe(STYLE.killBonus * 0.5);
  });

  it("a hit on the hero drops two ranks, lands 30% into the new rank and keeps the variety memory", () => {
    expect(STYLE.hurtDrop).toBe(2);
    const s = at(STYLE.max - 15);
    s.addHit("a", 1, 10);
    expect(s.rank).toBe(7);
    s.hurt();
    expect(s.rank).toBe(5);
    expect(s.name).toBe("S Starfall");
    expect(s.points).toBeCloseTo(STYLE.rankAt[5]! + 0.3 * (STYLE.rankAt[6]! - STYLE.rankAt[5]!), 6);
    expect(s.addHit("a", 2, 10)).toBe(5); // memory kept: still a repeat
    const b = at(STYLE.rankAt[3]! + 5);
    b.hurt();
    expect(b.rank).toBe(1);
    expect(b.points).toBeCloseTo(STYLE.rankAt[1]! + 0.3 * (STYLE.rankAt[2]! - STYLE.rankAt[1]!), 6);
    const c = at(STYLE.rankAt[2]! + 5);
    c.hurt();
    expect(c.rank).toBe(0);
    expect(c.points).toBe(0);
  });

  it("points cap at 460; progress is 0..1 from the rank's band floor to the next rank's promotion point", () => {
    expect(STYLE.max).toBe(460);
    const s = new StyleMeter(FREE);
    for (let i = 0; i < 200; i++) s.addHit(`m${i}`, i, 30);
    expect(s.points).toBe(STYLE.max);
    expect(s.rank).toBe(7);
    expect(s.progress).toBe(1);
    const B = STYLE.rankAt[3]!;
    const floor = B - STYLE.drain[3]! * STYLE.bandSeconds;
    const up = STYLE.rankAt[4]! + STYLE.drain[4]! * STYLE.bandSeconds;
    const mid = at(floor + 0.25 * (up - floor));
    expect(mid.rank).toBe(3);
    expect(mid.progress).toBeCloseTo(0.25, 6);
    expect(at(B).progress).toBeGreaterThan(0); // right at the threshold the gauge already shows the band below it
  });
});

describe("surge meter (DT classic data)", () => {
  it("SurgeDef: x1.4 damage, x1.15 speed, regen, light hits do not interrupt", () => {
    expect(SURGE_DT_CLASSIC).toMatchObject({ damageMul: 1.4, attackSpeed: 1.15, superArmor: "light" });
    expect(SURGE_DT_CLASSIC.regenPerSec).toBeGreaterThan(0);
  });

  it("higher style rank fills it faster: D 1.0 .. SSS 2.5, never slower with rank", () => {
    expect(SURGE_RANK_MUL[1]).toBe(1);
    expect(SURGE_RANK_MUL[7]).toBe(2.5);
    for (let r = 1; r < SURGE_RANK_MUL.length; r++) expect(surgeGain(10, r)).toBeGreaterThanOrEqual(surgeGain(10, r - 1));
    expect(surgeGain(10, 7) / surgeGain(10, 1)).toBeCloseTo(2.5);
    expect(surgeGain(10, 99)).toBe(surgeGain(10, 7));
  });

  it("caps at max and gains nothing while active", () => {
    const m = new SurgeMeter();
    for (let i = 0; i < 1000; i++) m.onHit(20, 7);
    expect(m.value).toBe(SURGE_MAX);
    m.value = 10;
    m.active = true;
    expect(m.onHit(20, 7)).toBe(0);
    expect(m.value).toBe(10);
  });
});

describe("combo readout", () => {
  it("counts hits and damage per combo, last hit, last move, style per move", () => {
    const r = new Readout();
    r.onHit(0, 10, "Dusk Cut", 10);
    r.onHit(10, 12, "Return Cut", 10);
    r.onHit(20, 12, "Return Cut", 7);
    const s = r.snapshot();
    expect(s).toMatchObject({ active: true, hits: 3, comboDamage: 34, lastHitDamage: 12, lastMove: "Return Cut" });
    expect(s.styleByMove).toEqual([{ move: "Dusk Cut", points: 10, hits: 1 }, { move: "Return Cut", points: 17, hits: 2 }]);
  });

  it("the combo ends comboGap frames after the last hit; the next hit starts a new one; best is kept", () => {
    const r = new Readout();
    r.onHit(0, 10, "a", 1);
    r.onHit(5, 10, "a", 1);
    r.step(5 + READOUT.comboGap - 1);
    expect(r.snapshot().active).toBe(true);
    r.step(5 + READOUT.comboGap);
    expect(r.snapshot()).toMatchObject({ active: false, hits: 2 }); // still readable after it ended
    r.onHit(500, 4, "b", 1);
    expect(r.snapshot()).toMatchObject({ hits: 1, comboDamage: 4, best: { hits: 2, damage: 20 } });
  });

  it("DPS is damage over the last 3 s", () => {
    const r = new Readout();
    r.onHit(0, 30, "a", 1);
    r.onHit(100, 30, "a", 1);
    r.step(100);
    expect(r.snapshot().dps).toBe(20);
    r.step(READOUT.dpsWindow);
    expect(r.snapshot().dps).toBe(10);
    r.step(100 + READOUT.dpsWindow);
    expect(r.snapshot().dps).toBe(0);
  });
});
