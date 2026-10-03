import { describe, expect, it } from "vitest";
import { AI, bruteBrain, gunnerBrain, impBrain, wispBrain, type Intent, type Sense } from "../../src/combat/ai";
import type { AttackSlots } from "../../src/combat/director";
import { EnemyMind, MIND, type MindEvent, type MindInput } from "../../src/combat/enemy";
import { GUARD, isFrontal, resolveGuard } from "../../src/combat/guard";
import type { HitResult } from "../../src/combat/hits";
import { dangerFrame, ENEMIES, ENEMY_ATTACKS, ENEMY_MOVES } from "../../src/combat/moves/enemies";
import { BLADE_MOVES } from "../../src/combat/moves/blade";
import { VICTIM, VictimBody } from "../../src/combat/reaction";
import { StyleMeter, STYLE } from "../../src/combat/style";
import { freshHurtView, type HitDef, type HitReaction } from "../../src/combat/types";

const DT = 1 / 60;

/** Hero straight ahead (+z) at `dist`; the enemy stands at the origin. */
function sense(over: Partial<Sense> = {}): Sense {
  return {
    dist: 5, toPlayer: { x: 0, z: 1 }, facing: 0, playerDown: false, cooldown: 0, token: true, slot: { x: 0, z: -1 }, view: null, side: 1,
    pos: { x: 0, z: 0 }, arena: 15, roll: 0.99, ...over,
  };
}
const moveOf = (i: Intent) => (i.type === "move" ? i : null);
const dot = (i: Intent, x: number, z: number) => {
  const m = moveOf(i);
  return m ? m.x * x + m.z * z : NaN;
};
const rng = (v = 0.5) => ({ next: () => v });

describe("enemy brains", () => {
  it("imp: runs at the hero, claws in range with a token, pounces from a few metres (on the roll)", () => {
    expect(dot(impBrain(sense({ dist: 8 })), 0, 1)).toBeCloseTo(1);
    expect(impBrain(sense({ dist: AI.imp.claw - 0.1 }))).toEqual({ type: "attack", attack: "imp.claw" });
    expect(impBrain(sense({ dist: 3.5, roll: 0.01 }))).toEqual({ type: "attack", attack: "imp.lunge" });
    expect(impBrain(sense({ dist: 3.5, roll: 0.9 })).type).toBe("move");
  });

  it("imp: without a token (or on cooldown, or the hero down) it waits on the surround ring at its slot", () => {
    for (const s of [sense({ dist: 1, token: false }), sense({ dist: 1, cooldown: 5 }), sense({ dist: 1, playerDown: true })]) {
      const i = impBrain(s);
      expect(i.type).toBe("move");
      expect(dot(i, 0, -1)).toBeGreaterThan(0.5); // too close: backs out to the ring (hero is at +z)
    }
    // on the ring but on the wrong side: slides round it (sideways), never straight through the hero
    const round = impBrain(sense({ dist: AI.imp.ring, token: false, toPlayer: { x: 0, z: 1 }, slot: { x: 1, z: 0 } }));
    expect(Math.abs(dot(round, 0, 1))).toBeLessThan(0.2);
    // at its slot: stands still
    expect(impBrain(sense({ dist: AI.imp.ring, token: false, toPlayer: { x: 0, z: 1 }, slot: { x: 0, z: -1 } }))).toEqual({ type: "idle" });
  });

  it("wisp: hovers at a middle distance, backs off, closes in, strafes, casts when ready", () => {
    expect(wispBrain(sense({ dist: 6 }))).toEqual({ type: "attack", attack: "wisp.cast" });
    expect(dot(wispBrain(sense({ dist: 3, cooldown: 9 })), 0, 1)).toBeCloseTo(-1);
    expect(dot(wispBrain(sense({ dist: 12, cooldown: 9 })), 0, 1)).toBeCloseTo(1);
    const mid = wispBrain(sense({ dist: 7, cooldown: 9 }));
    expect(mid.type).toBe("move");
    expect(Math.abs(dot(mid, 0, 1))).toBeLessThan(1e-9);
    expect(wispBrain(sense({ dist: 6, playerDown: true })).type).not.toBe("attack");
  });

  it("brute: walks in behind its shield, attacks in reach with a token, holds off without one", () => {
    expect(dot(bruteBrain(sense({ dist: 6 })), 0, 1)).toBeCloseTo(1);
    expect(bruteBrain(sense({ dist: 2, roll: 0.1 }))).toEqual({ type: "attack", attack: "brute.slam" });
    expect(bruteBrain(sense({ dist: 2, roll: 0.9 }))).toEqual({ type: "attack", attack: "brute.bash" });
    expect(bruteBrain(sense({ dist: 2, token: false }))).toEqual({ type: "idle" });
    expect(dot(bruteBrain(sense({ dist: 5, token: false })), 0, 1)).toBeCloseTo(1); // closes to its hold distance
    expect(bruteBrain(sense({ dist: AI.brute.hold - 0.1, token: false }))).toEqual({ type: "idle" });
  });

  it("brute: attacks only facing the hero within 30 deg; flanked it turns on the spot instead of backing into him", () => {
    const deg = (d: number) => (d * Math.PI) / 180;
    expect(AI.brute.attackCone).toBeCloseTo(deg(30), 9);
    expect(bruteBrain(sense({ dist: 2, roll: 0.9, facing: deg(29) }))).toEqual({ type: "attack", attack: "brute.bash" });
    // in reach with a token, but he is round its side or behind it: no attack, it turns (idle faces the hero)
    for (const f of [31, 90, 180]) expect(bruteBrain(sense({ dist: 2, roll: 0.9, facing: deg(f) }))).toEqual({ type: "idle" });
    // too far and behind it: still turns first; half round: walks in at reduced speed; facing him: full speed
    expect(bruteBrain(sense({ dist: 6, facing: deg(120) }))).toEqual({ type: "idle" });
    const half = moveOf(bruteBrain(sense({ dist: 6, facing: deg(60) })))!;
    expect(half).toMatchObject({ face: "move" });
    expect(half.speed).toBeCloseTo(ENEMIES.brute.speed * 0.5, 9);
    expect(moveOf(bruteBrain(sense({ dist: 6, facing: 0 })))!.speed).toBeCloseTo(ENEMIES.brute.speed, 9);
  });

  it("gunner: shoots in its band, retreats when crowded (strafes at the wall), approaches from afar", () => {
    expect(gunnerBrain(sense({ dist: 8 }))).toEqual({ type: "attack", attack: "gunner.shot" });
    expect(dot(gunnerBrain(sense({ dist: 3 })), 0, 1)).toBeCloseTo(-1); // too close to shoot: backs off
    expect(dot(gunnerBrain(sense({ dist: 5, cooldown: 20 })), 0, 1)).toBeCloseTo(-1);
    const wall = gunnerBrain(sense({ dist: 3, pos: { x: 0, z: -14 } })); // backing off would hit the wall
    expect(Math.abs(dot(wall, 0, 1))).toBeLessThan(1e-9);
    expect(dot(gunnerBrain(sense({ dist: 18 })), 0, 1)).toBeCloseTo(1);
    const band = gunnerBrain(sense({ dist: 9, cooldown: 20 }));
    expect(moveOf(band)?.face).toBe("player");
    expect(Math.abs(dot(band, 0, 1))).toBeLessThan(1e-9);
  });
});

/**
 * The mind's side of the attack director with up to `max` slots, each free for the taking at once (no breather,
 * no camera, authored windups): keeps these tests on the mind itself. The director's own rules are tested in
 * tests/combat/director.test.ts (round 12; this replaced the round 7 AttackTokens: max 2 melee, ranged free).
 */
class Slots implements AttackSlots {
  private readonly held = new Set<number>();
  readonly cooldownMul = 1;
  constructor(readonly max = 2) {}
  holds(id: number): boolean {
    return this.held.has(id);
  }
  start(id: number): boolean {
    if (!this.held.has(id) && this.held.size >= this.max) return false;
    this.held.add(id);
    return true;
  }
  release(id: number): void {
    this.held.delete(id);
  }
  variant<T>(a: T): T {
    return a;
  }
  get count(): number {
    return this.held.size;
  }
}

describe("EnemyMind (attack state machine)", () => {
  const input = (m: Partial<MindInput> & { slots: AttackSlots }): MindInput => ({
    sense: sense({ dist: 1 }), stunned: false, down: false, dead: false, ai: true, rng: rng(), ...m,
  });

  it("imp claw: telegraph starts `tell` frames before the first active frame, then attack, recover, slot back, cooldown", () => {
    const tokens = new Slots();
    const mind = new EnemyMind(4, ENEMIES.imp, 0);
    const claw = ENEMY_ATTACKS.get("imp.claw")!;
    const danger = dangerFrame(claw.move);
    const log: { f: number; e: MindEvent["type"][]; state: string; tell: number; token: boolean }[] = [];
    for (let i = 0; i < claw.move.frames + 1; i++) {
      mind.step(input({ slots: tokens }));
      log.push({ f: mind.frame, e: mind.events.map((e) => e.type), state: mind.view.state, tell: mind.view.tell, token: tokens.holds(4) });
    }
    expect(log[0]).toMatchObject({ f: 0, state: "windup", e: ["moveStart"], token: true });
    expect(log.slice(0, claw.move.frames).every((l) => l.token)).toBe(true);
    expect(log.at(-1)!.token).toBe(false);
    const tellAt = log.findIndex((l) => l.e.includes("tell"));
    expect(tellAt).toBe(danger - claw.tell);
    expect(log.slice(0, tellAt).every((l) => l.tell === 0)).toBe(true);
    expect(log.slice(tellAt, danger).map((l) => l.tell)).toEqual(Array.from({ length: claw.tell }, (_, k) => claw.tell - k));
    expect(log[danger]).toMatchObject({ state: "attack", tell: 0, e: ["swing"] });
    expect(log[claw.move.hits[0]!.to]!.state).toBe("recover");
    // the step after the last frame: attack over, cooldown rolled in [40, 70]
    expect(mind.attack).toBe(null);
    expect(mind.cooldown).toBeGreaterThanOrEqual(claw.cooldown[0] - 1);
    expect(mind.cooldown).toBeLessThanOrEqual(claw.cooldown[1]);
  });

  it("holds its slot while attacking; a third attacker must wait", () => {
    const tokens = new Slots();
    const minds = [5, 6, 7].map((id) => new EnemyMind(id, ENEMIES.imp, 0));
    for (const m of minds) m.step(input({ slots: tokens }));
    expect(minds.map((m) => m.attack?.id ?? null)).toEqual(["imp.claw", "imp.claw", null]);
    expect(tokens.count).toBe(2);
    expect(minds[2]!.view.state).toBe("idle");
  });

  it("a hit (stun) cancels the attack and returns the slot; AI off stands idle; death is 'dead'", () => {
    const tokens = new Slots();
    const m = new EnemyMind(8, ENEMIES.imp, 0);
    m.step(input({ slots: tokens }));
    expect(tokens.holds(8)).toBe(true);
    m.step(input({ slots: tokens, stunned: true }));
    expect(m.attack).toBe(null);
    expect(tokens.holds(8)).toBe(false);
    expect(m.view.state).toBe("hurt");
    expect(m.cooldown).toBe(MIND.interruptCooldown);
    m.step(input({ slots: tokens, stunned: true, down: true }));
    expect(m.view.state).toBe("down");
    const off = new EnemyMind(9, ENEMIES.imp, 0);
    off.step(input({ slots: tokens, ai: false }));
    expect(off.attack).toBe(null);
    expect(off.view.state).toBe("idle");
    off.step(input({ slots: tokens, dead: true }));
    expect(off.view.state).toBe("dead");
  });

  it("gunner: aims (tracking) through the windup, locks aimLock frames before the shot, fires on the spawn frame", () => {
    const tokens = new Slots();
    const m = new EnemyMind(10, ENEMIES.gunner, 0);
    const shot = ENEMY_MOVES.gunnerShot;
    const fired: number[] = [];
    const locked: boolean[] = [];
    for (let i = 0; i <= shot.spawn!.at; i++) {
      m.step(input({ slots: tokens, sense: sense({ dist: 8 }) }));
      locked.push(m.aimLocked);
      if (m.events.some((e) => e.type === "fire")) fired.push(m.frame);
    }
    expect(fired).toEqual([shot.spawn!.at]);
    const aimLock = ENEMY_ATTACKS.get("gunner.shot")!.aimLock!;
    expect(locked.indexOf(true)).toBe(shot.spawn!.at - aimLock);
    expect(tokens.holds(10)).toBe(true); // round 12: ranged attacks need an attack slot too (the director)
  });

  it("brute: shield up while free, down while attacking or broken; light hits bounce off its attacks (armor)", () => {
    const tokens = new Slots();
    const m = new EnemyMind(11, ENEMIES.brute, 99);
    m.step(input({ slots: tokens, sense: sense({ dist: 3, cooldown: 99 }) }));
    expect(m.view).toMatchObject({ guarding: true, state: "guard" });
    m.cooldown = 0;
    m.step(input({ slots: tokens, sense: sense({ dist: 2 }) }));
    expect(m.attack).not.toBe(null);
    expect(m.view.guarding).toBe(false);
    const slash = BLADE_MOVES.find((x) => x.id === "blade.s1")!.hits[0]!;
    const breaker = BLADE_MOVES.find((x) => x.id === "blade.charge")!.hits[0]!;
    expect(m.armored(slash)).toBe(true);
    expect(m.armored(breaker)).toBe(false);
    const free = new EnemyMind(12, ENEMIES.brute, 99);
    free.shieldDown = GUARD.shieldDown;
    free.step(input({ slots: tokens, sense: sense({ dist: 3, cooldown: 99 }) }));
    expect(free.view.guarding).toBe(false);
  });
});

describe("guard rule", () => {
  const hitDef = (extra: Partial<HitDef> = {}): HitDef => ({
    from: 0, to: 1, shape: { kind: "sphere", at: { x: 0, y: 1, z: 1 }, r: 1 }, damage: 10, reaction: "flinch", push: { back: 2, up: 0 }, stun: 20, style: 0, ...extra,
  });
  const at = { x: 0, y: 0, z: 0 };
  const front = { x: 0, y: 0, z: 3 };
  const side = { x: 3, y: 0, z: 0 };
  const back = { x: 0, y: 0, z: -3 };

  it("front is +-75 degrees around the facing", () => {
    expect(isFrontal(at, 0, front)).toBe(true);
    expect(isFrontal(at, 0, { x: Math.sin(1.2), y: 0, z: Math.cos(1.2) })).toBe(true); // ~69 deg
    expect(isFrontal(at, 0, { x: Math.sin(1.4), y: 0, z: Math.cos(1.4) })).toBe(false); // ~80 deg
    expect(isFrontal(at, 0, side)).toBe(false);
    expect(isFrontal(at, Math.PI / 2, side)).toBe(true);
    expect(isFrontal(at, 0, at)).toBe(true);
  });

  it("frontal hits are blocked, flank hits land, no guard = no block", () => {
    const g = { up: true, held: 30, canPerfect: true };
    expect(resolveGuard(g, hitDef(), at, 0, front)).toBe("block");
    expect(resolveGuard(g, hitDef(), at, 0, side)).toBe("none");
    expect(resolveGuard(g, hitDef(), at, 0, back)).toBe("none");
    expect(resolveGuard({ ...g, up: false }, hitDef(), at, 0, front)).toBe("none");
  });

  it(`perfect guard: raised within the last ${GUARD.perfectWindow} frames (and properly re-armed)`, () => {
    for (let held = 0; held < GUARD.perfectWindow; held++) expect(resolveGuard({ up: true, held, canPerfect: true }, hitDef(), at, 0, front)).toBe("perfect");
    expect(resolveGuard({ up: true, held: GUARD.perfectWindow, canPerfect: true }, hitDef(), at, 0, front)).toBe("block");
    expect(resolveGuard({ up: true, held: 0, canPerfect: false }, hitDef(), at, 0, front)).toBe("block");
    expect(GUARD.perfectWindow).toBe(9);
  });

  it("guard breakers and launchers break a plain guard; a perfect guard still stops them", () => {
    const g = { up: true, held: 30, canPerfect: true };
    expect(resolveGuard(g, hitDef({ breaksGuard: true }), at, 0, front)).toBe("break");
    expect(resolveGuard(g, hitDef({ reaction: "launch" }), at, 0, front)).toBe("break");
    expect(resolveGuard({ ...g, held: 2 }, hitDef({ breaksGuard: true }), at, 0, front)).toBe("perfect");
    expect(resolveGuard(g, hitDef({ breaksGuard: true }), at, 0, back)).toBe("none");
  });
});

describe("hovering victim (wisp body)", () => {
  const res = (reaction: HitReaction, back: number, up: number, stun = 20): HitResult => ({
    damage: 10, reaction, push: { x: 0, y: up, z: back }, dir: { x: 0, y: 0, z: 1 }, stun, style: 10, heavy: false, blocked: false,
  });
  const wisp = () => {
    const b = new VictimBody({ x: 0, y: 3.4, z: 0 }, freshHurtView(), 0.45);
    b.hover = 3.4;
    b.downFrames = ENEMIES.wisp.downFrames;
    return b;
  };

  it("stays at its hover height when idle", () => {
    const b = wisp();
    for (let i = 0; i < 60; i++) b.step(DT, 15);
    expect(b.pos.y).toBe(3.4);
    expect(b.hurt.airborne).toBe(false);
  });

  it("a light hit bobs it and it catches itself at its hover height (no fall)", () => {
    const b = wisp();
    b.applyHit(res("flinch", 1, 0), 0);
    expect(b.hurt.airborne).toBe(true);
    let low = Infinity;
    for (let i = 0; i < 90; i++) {
      b.step(DT, 15);
      low = Math.min(low, b.pos.y);
    }
    expect(low).toBeGreaterThanOrEqual(3.4 - 1e-9);
    expect(b.pos.y).toBeCloseTo(3.4, 6);
    expect(b.hurt).toMatchObject({ airborne: false, down: false, reaction: null });
  });

  it("an air combo juggles it (hang), a launcher pops it; it falls to the floor, lies down, then floats back up", () => {
    const b = wisp();
    b.applyHit(res("juggle", 0.6, 2.5), 0);
    expect(b.hurt).toMatchObject({ reaction: "juggle", airborne: true });
    let landed = -1;
    for (let i = 0; i < 400 && landed < 0; i++) if (b.step(DT, 15)) landed = i;
    expect(landed).toBeGreaterThan(20);
    expect(b.pos.y).toBe(0);
    expect(b.hurt.down).toBe(true);
    for (let i = 0; i < ENEMIES.wisp.downFrames + VICTIM.getUpFrames + 90; i++) b.step(DT, 15);
    expect(b.pos.y).toBeCloseTo(3.4, 6);
    expect(b.hurt).toMatchObject({ down: false, airborne: false, reaction: null });
    const l = wisp();
    l.applyHit(res("launch", 0.4, 13.5), 0);
    let apex = 0;
    for (let i = 0; i < 120; i++) {
      l.step(DT, 15);
      apex = Math.max(apex, l.pos.y);
    }
    expect(apex).toBeGreaterThan(3.4 + 2.5);
    expect(l.hurt.down || l.pos.y < 3.4).toBe(true);
  });

  it("drop(): a dead flier falls to the floor on its feet", () => {
    const b = wisp();
    b.drop();
    for (let i = 0; i < 90; i++) b.step(DT, 15);
    expect(b.pos.y).toBe(0);
    expect(b.hurt.down).toBe(false);
  });
});

describe("style meter vs damage", () => {
  it("taking damage drops two ranks, landing 30% into the new rank (playtest 2 #2)", () => {
    const s = new StyleMeter();
    s.points = STYLE.rankAt[4]! + 5;
    s.rank = 4;
    s.hurt();
    expect(s.rank).toBe(2);
    expect(s.points).toBeCloseTo(STYLE.rankAt[2]! + 0.3 * (STYLE.rankAt[3]! - STYLE.rankAt[2]!), 6);
  });
});
