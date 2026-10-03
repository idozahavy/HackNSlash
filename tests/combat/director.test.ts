import { describe, expect, it } from "vitest";
import { AI } from "../../src/combat/ai";
import { AI_RULES, DAMAGE_TAKEN, DIFFICULTIES, isDifficulty, type Difficulty } from "../../src/combat/difficulty";
import { AttackDirector, DIRECTOR, stretchWindup, SurroundRing, type Contender } from "../../src/combat/director";
import { activeEnd, dangerFrame, ENEMIES, ENEMY_ATTACKS, isRangedKind } from "../../src/combat/moves/enemies";
import { StaggerDecay } from "../../src/combat/stagger";

/**
 * The attack director (playtest 2 #11, round 12) as pure logic: slots, breather, camera cone, ranged share,
 * turn order, plug-in cost / priority, windup stretch; the waiting ring; the low-HP stagger decay.
 */

const DEG = Math.PI / 180;
const CLAW = ENEMY_ATTACKS.get("imp.claw")!;
const SHOT = ENEMY_ATTACKS.get("gunner.shot")!;

type C = Partial<Contender> & { id: number };
/** One director step: offers the contenders (ready, in front, 3 m off by default) and decides. */
function step(d: AttackDirector, frame: number, cs: readonly C[]): void {
  d.begin(frame);
  for (const c of cs) Object.assign(d.offer(), { cost: 1, priority: 0, ranged: false, ready: true, offCamera: 0, dist: 3, ...c });
  d.decide();
}
/** Runs frames from..to-1 with the same contenders; returns the frame each id first held a slot. */
function run(d: AttackDirector, from: number, to: number, cs: readonly C[]): Map<number, number> {
  const got = new Map<number, number>();
  for (let f = from; f < to; f++) {
    step(d, f, cs);
    for (const c of cs) if (d.holds(c.id) && !got.has(c.id)) got.set(c.id, f);
  }
  return got;
}

describe("difficulty presets", () => {
  it("two settings, easy / normal / hard, validated", () => {
    expect(DIFFICULTIES).toEqual(["easy", "normal", "hard"]);
    for (const v of DIFFICULTIES) expect(isDifficulty(v)).toBe(true);
    for (const v of ["Normal", "", null, 1, undefined, "insane"]) expect(isDifficulty(v)).toBe(false);
  });

  it("Damage: the hero takes 60% / 80% / 100%", () => {
    expect(DAMAGE_TAKEN).toEqual({ easy: 0.6, normal: 0.8, hard: 1 });
  });

  it("Enemy AI: Easy 1 shared slot, Normal 2 shared (1 ranged), Hard 2 melee with ranged beside; breathers 40 / 25 / 10; camera cone 90 / 100 / none", () => {
    expect(AI_RULES.easy).toMatchObject({ slots: 1, rangedShared: true, rangedMax: 1, gap: 40, cooldownMul: 1.3, windupMul: 1.25 });
    expect(AI_RULES.normal).toMatchObject({ slots: 2, rangedShared: true, rangedMax: 1, gap: 25, cooldownMul: 1, windupMul: 1, minTell: 18 });
    expect(AI_RULES.hard).toMatchObject({ slots: 2, rangedShared: false, gap: 10, cone: null, cooldownMul: 1, windupMul: 1, minTell: 0 });
    expect(AI_RULES.easy.cone! / DEG).toBeCloseTo(90, 6);
    expect(AI_RULES.normal.cone! / DEG).toBeCloseTo(100, 6);
  });

  it("every kind asks for slots with a profile; wisps and gunners count as ranged", () => {
    for (const k of ["imp", "wisp", "brute", "gunner"] as const) expect(ENEMIES[k].slot).toEqual({ cost: 1, priority: 0 });
    expect(["imp", "wisp", "brute", "gunner"].filter((k) => isRangedKind(ENEMIES[k as "imp"]))).toEqual(["wisp", "gunner"]);
  });
});

describe("attack director", () => {
  it("Normal: hands out one slot at a time, the second a breather (25 frames) later; a third waits", () => {
    const d = new AttackDirector("normal");
    const got = run(d, 0, 60, [{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(got.get(1)).toBe(0);
    expect(got.get(2)).toBe(25);
    expect(got.has(3)).toBe(false);
    expect(d.count).toBe(2);
  });

  it("an attack starts only inside a slot and outside the breather; when it ends the next waits a breather again", () => {
    const d = new AttackDirector("normal");
    step(d, 0, [{ id: 1 }, { id: 2 }]);
    expect(d.start(2, CLAW)).toBe(false); // no slot
    expect(d.start(1, CLAW)).toBe(true);
    expect(d.attacking).toBe(1);
    run(d, 1, 26, [{ id: 1, ready: false }, { id: 2 }]);
    expect(d.holds(2)).toBe(true); // handed out at 25, 25 frames after the first start
    d.release(1); // the first attack ends at frame 25
    step(d, 30, [{ id: 1, ready: false }, { id: 2 }]);
    expect(d.start(2, CLAW)).toBe(false); // 5 frames after an attack ended
    step(d, 50, [{ id: 1, ready: false }, { id: 2 }]);
    expect(d.start(2, CLAW)).toBe(true);
  });

  it("Easy: one slot for everyone, ranged included; Normal: two, at most one ranged; Hard: two melee and the ranged beside them", () => {
    const melee = [{ id: 1 }, { id: 2 }];
    const ranged = [{ id: 3, ranged: true }, { id: 4, ranged: true }];
    const easy = new AttackDirector("easy");
    run(easy, 0, 200, [...ranged, ...melee]);
    expect(easy.count).toBe(1);
    const normal = new AttackDirector("normal");
    run(normal, 0, 200, [...ranged, ...melee]);
    expect(normal.count).toBe(2);
    expect([3, 4].filter((id) => normal.holds(id))).toHaveLength(1);
    const hard = new AttackDirector("hard");
    run(hard, 0, 30, [...ranged, ...melee]);
    expect([1, 2, 3, 4].every((id) => hard.holds(id))).toBe(true);
  });

  it("no slot behind the camera on Easy (90) and Normal (100); Hard does not care; a waiting holder that drifts behind loses it", () => {
    const at = (deg: number) => [{ id: 1, offCamera: deg * DEG }];
    for (const [lvl, ok, no] of [["easy", 85, 95], ["normal", 95, 105], ["hard", 180, null]] as const) {
      const d = new AttackDirector(lvl);
      step(d, 0, at(ok));
      expect(d.holds(1), `${lvl} at ${ok}`).toBe(true);
      if (no === null) continue;
      const e = new AttackDirector(lvl);
      step(e, 0, at(no));
      expect(e.holds(1), `${lvl} at ${no}`).toBe(false);
    }
    const d = new AttackDirector("normal");
    step(d, 0, at(95));
    step(d, 1, at(110)); // inside the 15 degree slack: kept
    expect(d.holds(1)).toBe(true);
    step(d, 2, at(100 + DIRECTOR.coneSlack / DEG + 1));
    expect(d.holds(1)).toBe(false);
    // a running attack is never taken back
    step(d, 100, at(95));
    expect(d.start(1, CLAW)).toBe(true);
    step(d, 101, at(170));
    expect(d.holds(1)).toBe(true);
  });

  it("turns go to whoever waited longest; the one that just attacked goes to the back", () => {
    const d = new AttackDirector("easy");
    const cs = [{ id: 1 }, { id: 2 }, { id: 3 }];
    step(d, 0, cs);
    expect(d.holds(1)).toBe(true); // all new: nearest, then lowest id
    d.start(1, CLAW);
    d.release(1); // frame 0
    expect(run(d, 1, 41, cs).get(2)).toBe(40); // a breather after it, then the next in line (not 1 again)
    d.start(2, CLAW);
    d.release(2); // frame 40
    expect(run(d, 41, 100, cs).get(3)).toBe(80);
  });

  it("plug-in kinds: a higher priority goes first and is never overtaken; slot cost is capped at the preset's slots", () => {
    const d = new AttackDirector("normal");
    // a cost-2 knight with priority 1 next to two imps: it takes both slots and attacks alone
    step(d, 0, [{ id: 1 }, { id: 2 }, { id: 9, cost: 2, priority: 1 }]);
    expect(d.holds(9)).toBe(true);
    expect(d.start(9, CLAW)).toBe(true);
    expect([...run(d, 1, 100, [{ id: 1 }, { id: 2 }, { id: 9, ready: false }]).keys()]).toEqual([9]); // the imps wait
    // an imp attacks in one slot: the knight waits for room and no imp jumps the queue
    const e = new AttackDirector("normal");
    step(e, 0, [{ id: 1 }]);
    e.start(1, CLAW);
    expect([...run(e, 1, 100, [{ id: 1, ready: false }, { id: 2 }, { id: 9, cost: 2, priority: 1 }]).keys()]).toEqual([1]);
    e.release(1);
    expect(run(e, 100, 200, [{ id: 1, ready: false }, { id: 2 }, { id: 9, cost: 2, priority: 1 }]).get(9)).toBe(99 + AI_RULES.normal.gap);
    // on Easy (one slot) the knight's cost is capped: it still gets its turn
    const f = new AttackDirector("easy");
    step(f, 0, [{ id: 9, cost: 2, priority: 1 }]);
    expect(f.holds(9)).toBe(true);
  });

  it("a cost-2 kind first in line keeps the room that frees up: cost-1 kinds of the same priority do not starve it", () => {
    const d = new AttackDirector("normal");
    step(d, 0, [{ id: 1 }]);
    d.start(1, CLAW); // one imp attacks: one slot left
    const knight = { id: 9, cost: 2, dist: 2 };
    const got = run(d, 1, 100, [{ id: 1, ready: false }, knight, { id: 2, dist: 3 }, { id: 3, dist: 3 }]);
    expect([...got.keys()]).toEqual([1]); // nobody overtakes the knight waiting for two slots
    d.release(1);
    expect(run(d, 100, 200, [{ id: 1, ready: false }, knight, { id: 2, dist: 3 }, { id: 3, dist: 3 }]).get(9)).toBe(99 + AI_RULES.normal.gap);
  });

  it("a slot not used within the claim timeout goes back (and its holder to the back of the queue); not ready = no slot", () => {
    const d = new AttackDirector("easy");
    const got = run(d, 0, DIRECTOR.claimTimeout + 50, [{ id: 1 }, { id: 2 }]);
    expect(got.get(1)).toBe(0);
    expect(got.get(2)).toBe(DIRECTOR.claimTimeout + 1);
    const e = new AttackDirector("normal");
    step(e, 0, [{ id: 1 }]);
    step(e, 1, [{ id: 1, ready: false }]); // stunned / AI off / hero down
    expect(e.holds(1)).toBe(false);
    step(e, 2, []); // gone
    expect(e.count).toBe(0);
  });

  it("windups: Normal gives every attack at least 18 frames of telegraph (imp claw 12 -> 18), keeps the active part and the reach", () => {
    const d = new AttackDirector("normal");
    const v = d.variant(CLAW);
    expect(v).toBe(d.variant(CLAW)); // cached
    expect(v.id).toBe(CLAW.id);
    expect(v.tell).toBe(18);
    expect(dangerFrame(v.move)).toBe(24);
    expect(activeEnd(v.move) - dangerFrame(v.move)).toBe(activeEnd(CLAW.move) - dangerFrame(CLAW.move));
    expect(v.move.frames - activeEnd(v.move)).toBe(CLAW.move.frames - activeEnd(CLAW.move));
    const dist = (m: typeof CLAW.move) => (m.motion ?? []).reduce((s, x) => s + (x.forward ?? 0) * (x.to - x.from), 0);
    expect(dist(v.move)).toBeCloseTo(dist(CLAW.move), 9);
    expect(d.variant(SHOT)).toBe(SHOT); // 32 frames of telegraph already
    expect(new AttackDirector("hard").variant(CLAW)).toBe(CLAW);
    for (const a of ENEMY_ATTACKS.values()) {
      const e = new AttackDirector("easy").variant(a);
      expect(dangerFrame(e.move)).toBeGreaterThanOrEqual(Math.round(dangerFrame(a.move) * 1.25));
      expect(e.tell).toBeGreaterThanOrEqual(22);
      expect(e.move.spawn?.at ?? 0).toBe(e.move.spawn ? dangerFrame(e.move) : 0);
    }
  });

  it("stretchWindup scales frames before the danger frame, shifts the rest", () => {
    const s = stretchWindup(CLAW, 2);
    expect(dangerFrame(s.move)).toBe(32);
    expect(s.move.trackUntil).toBe(CLAW.move.trackUntil! * 2);
    expect(s.move.hits[0]!.to - s.move.hits[0]!.from).toBe(CLAW.move.hits[0]!.to - CLAW.move.hits[0]!.from);
    expect(s.tell).toBe(CLAW.tell * 2);
  });

  it("setLevel switches the preset (and its windups)", () => {
    const d = new AttackDirector();
    expect(d.level).toBe("normal");
    for (const l of ["easy", "hard", "normal"] as Difficulty[]) {
      d.setLevel(l);
      expect(d.rules).toBe(AI_RULES[l]);
      expect(d.cooldownMul).toBe(AI_RULES[l].cooldownMul);
    }
    d.setLevel("hard");
    expect(d.variant(CLAW)).toBe(CLAW);
  });
});

describe("waiting ring", () => {
  it("spots evenly round the hero in the order the members stand, turning at the circle rate", () => {
    const ring = new SurroundRing(AI.imp.circle);
    const out = new Map<number, { x: number; z: number }>();
    // three imps bunched on one side
    const m = [10, 20, 30].map((deg, i) => ({ id: i + 1, pos: { x: Math.sin(deg * DEG) * 4, z: Math.cos(deg * DEG) * 4 } }));
    ring.step(1 / 60, 0, 0, m, [], out);
    const ang = (id: number) => Math.atan2(out.get(id)!.x, out.get(id)!.z) / DEG;
    const a = [1, 2, 3].map(ang);
    const gaps = [a[1]! - a[0]!, a[2]! - a[1]!].map((g) => ((g % 360) + 360) % 360);
    expect(gaps[0]).toBeCloseTo(120, 6);
    expect(gaps[1]).toBeCloseTo(120, 6);
    // three imps already evenly round him get the spots they stand on; the ring then turns at the circle rate,
    // but never runs more than its lead ahead of members that stay put (one back from an attack is not chased)
    const even = new SurroundRing(AI.imp.circle);
    const e3 = [10, 130, 250].map((deg, i) => ({ id: i + 1, pos: { x: Math.sin(deg * DEG) * 4.5, z: Math.cos(deg * DEG) * 4.5 } }));
    even.step(1 / 60, 0, 0, e3, [], out);
    expect(ang(1)).toBeCloseTo(10, 6);
    even.step(1 / 6, 0, 0, e3, [], out);
    expect(ang(1)).toBeCloseTo(10 + AI.imp.circle / 6 / DEG, 6);
    even.step(1, 0, 0, e3, [], out);
    expect(ang(1)).toBeCloseTo(10 + even.lead / DEG, 6);
    ring.step(1 / 60, 0, 0, [], [], out);
    expect(out.size).toBe(0);
  });

  it("one member that is reeling or attacking does not stop the ring turning (only free members hold it back)", () => {
    const out = new Map<number, { x: number; z: number }>();
    const ang = (id: number) => Math.atan2(out.get(id)!.x, out.get(id)!.z) / DEG;
    const ring = new SurroundRing(AI.imp.circle);
    const at = (degs: number[]) => degs.map((deg, i) => ({ id: i + 1, pos: { x: Math.sin(deg * DEG) * 4.5, z: Math.cos(deg * DEG) * 4.5 } }));
    ring.step(1 / 60, 0, 0, at([0, 120, 240]), [], out);
    // the free two keep up with their spots, the third is stuck far behind its own (stunned): the ring turns on
    let deg = 0;
    for (let k = 0; k < 60; k++) {
      deg += (AI.imp.circle / 60) / DEG;
      ring.step(1 / 60, 0, 0, at([deg, 120 + deg, 200]), [true, true, false], out);
    }
    expect(ang(1)).toBeGreaterThan(deg - 1);
  });

  it("Easy / Normal: the spots spread across the camera's front arc, in the order they stand, swaying slowly", () => {
    const out = new Map<number, { x: number; z: number }>();
    const ang = (id: number) => Math.atan2(out.get(id)!.x, out.get(id)!.z) / DEG;
    const ring = new SurroundRing(AI.imp.circle);
    // four imps all round the hero; the camera looks along +z (yaw 0), the arc is +-80 degrees
    const m = [-150, -40, 60, 170].map((deg, i) => ({ id: i + 1, pos: { x: Math.sin(deg * DEG) * 4.5, z: Math.cos(deg * DEG) * 4.5 } }));
    const arc = { center: 0, half: 80 * DEG, focus: -1 };
    ring.step(1 / 60, 0, 0, m, [], out, arc);
    expect([1, 2, 3, 4].map(ang).map((a) => Math.round(a))).toEqual([-60, -20, 20, 60]);
    for (let k = 0; k < 600; k++) {
      ring.step(1 / 60, 0, 0, m, [], out, arc);
      for (const id of [1, 2, 3, 4]) expect(Math.abs(ang(id))).toBeLessThanOrEqual(80 + 1e-6);
    }
  });

  it("the ring sits outside the imps' pounce band; a waiting brute holds as far out", () => {
    expect(AI.imp.ring).toBeGreaterThan(AI.imp.lungeMax);
    expect(AI.imp.ring).toBeCloseTo(4.5, 9);
    expect(AI.brute.hold).toBeCloseTo(4.5, 9);
  });
});

describe("low-HP stagger decay (brute)", () => {
  const def = ENEMIES.brute.lowHpStagger!;

  it("brute: below 40% every hit stuns 0.7x the last, never under 25%", () => {
    expect(def).toEqual({ below: 0.4, mul: 0.7, floor: 0.25, resetFrames: 180, turnRate: 3.3 });
    const s = new StaggerDecay(def);
    expect(s.onHit(0, 0.5)).toBe(1); // above 40%: full stun, no chain
    expect(s.onHit(10, 0.5)).toBe(1);
    const k = [20, 30, 40, 50, 60, 70].map((f) => s.onHit(f, 0.3));
    expect(k[0]).toBe(1);
    expect(k[1]).toBeCloseTo(0.7, 9);
    expect(k[2]).toBeCloseTo(0.49, 9);
    expect(k[3]).toBeCloseTo(0.343, 9);
    expect(k[4]).toBeCloseTo(0.25, 9);
    expect(k[5]).toBeCloseTo(0.25, 9);
  });

  it("starts over after 3 s without a hit, or when it gets its turn back (reset)", () => {
    const s = new StaggerDecay(def);
    s.onHit(0, 0.3);
    s.onHit(10, 0.3);
    expect(s.next).toBeCloseTo(0.49, 9);
    expect(s.onHit(10 + def.resetFrames + 1, 0.3)).toBe(1);
    s.onHit(200, 0.3);
    s.reset();
    expect(s.onHit(201, 0.3)).toBe(1);
  });

  it("only the brute has it", () => {
    expect(["imp", "wisp", "gunner"].map((k) => ENEMIES[k as "imp"].lowHpStagger)).toEqual([undefined, undefined, undefined]);
  });
});
