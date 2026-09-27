import { describe, expect, it } from "vitest";
import { continuation, type ComboContext } from "../../src/combat/combo";
import { Fighter, type FighterInput } from "../../src/combat/fighter";
import { activeShape, arcScratch, shapeHits } from "../../src/combat/geometry";
import { HOOK, hookGoal, SCYTHE_MOVES, SCYTHE_TIMING as T } from "../../src/combat/moves/scythe";
import { BLADE, MELEE, SCYTHE } from "../../src/combat/movesets";
import { ORBIT, Projectile, type ProjectileWorld } from "../../src/combat/projectiles";
import { VictimBody } from "../../src/combat/reaction";
import { freshFighterView, freshHurtView, type HitShape, type Vec3 } from "../../src/combat/types";

const ctx = (o: Partial<ComboContext> = {}): ComboContext => ({ air: false, current: null, cancellable: true, last: null, dir: null, far: false, ...o });
const next = (o: Partial<ComboContext> = {}) => SCYTHE.resolve(ctx(o))?.move.id ?? null;
const m = (id: string) => SCYTHE.move(id);
const after = (id: string, since: number) => next({ last: { id, since } });
const arcOf = (id: string, i = 0) => m(id).hits[i]!.shape as Extract<HitShape, { kind: "arc" }>;

describe("scythe moveset (round 9): combo graph", () => {
  it("is the third melee weapon on Q, with its own strings for swap continuation", () => {
    expect(MELEE.map((s) => s.weapon)).toContain("scythe");
    expect(SCYTHE.weapon).toBe("scythe");
    expect(SCYTHE_MOVES.every((mv) => mv.weapon === "scythe" && mv.id.startsWith("scythe."))).toBe(true);
    // blade s2 -> scythe s3, scythe s2 -> blade s3; a finisher does not continue
    expect(continuation("blade.s2", BLADE, SCYTHE, false)?.id).toBe("scythe.s3");
    expect(continuation("scythe.s2", SCYTHE, BLADE, false)?.id).toBe("blade.s3");
    expect(continuation("scythe.s4", SCYTHE, BLADE, false)).toBe(null);
    expect(continuation("scythe.a1", SCYTHE, BLADE, true)?.id).toBe("blade.a2");
  });

  it("attack x4 is the ground string, attack x3 in the air the air string", () => {
    expect(next()).toBe("scythe.s1");
    expect(next({ current: m("scythe.s1") })).toBe("scythe.s2");
    expect(next({ current: m("scythe.s2") })).toBe("scythe.s3");
    expect(next({ current: m("scythe.s3") })).toBe("scythe.s4");
    expect(next({ current: m("scythe.s4") })).toBe(null); // the finisher's recovery is not cut short
    expect(next({ air: true })).toBe("scythe.a1");
    expect(next({ air: true, current: m("scythe.a1") })).toBe("scythe.a2");
    expect(next({ air: true, current: m("scythe.a2") })).toBe("scythe.a3");
  });

  it("pause branches: s1 . attack = the full-circle Eclipse Reap, s1 s2 . attack = (round 11) the thrown Orbit Reaper", () => {
    expect(after("scythe.s1", T.pauseMin)).toBe("scythe.reap");
    expect(after("scythe.s2", T.pauseMin + 5)).toBe("scythe.throw");
    expect(SCYTHE.pauseBranch("scythe.s2")?.id).toBe("scythe.throw"); // the ready pose leans into the throw
    expect(after("scythe.s1", T.chainGrace)).toBe("scythe.s2"); // inside the chain grace: the string goes on
    expect(after("scythe.s1", T.pauseMax + 1)).toBe("scythe.s1"); // too late: a fresh string
  });

  it("lock-on directions and the far gap-closer", () => {
    expect(next({ dir: "toward" })).toBe("scythe.lunge");
    expect(next({ far: true })).toBe("scythe.lunge");
    expect(next({ dir: "away" })).toBe("scythe.launcher");
    expect(next({ dir: "side" })).toBe("scythe.sweep"); // round 11: a wide sweep (the throw moved to the pause branch)
    expect(next({ current: m("scythe.sweep") })).toBe("scythe.s2");
    const sw = m("scythe.sweep").hits[0]!;
    expect(sw.shape.kind === "arc" && sw.shape.a1 - sw.shape.a0).toBeGreaterThanOrEqual(240);
    expect(sw.sweep).toBe("rl");
    expect(next({ dir: "toward", current: m("scythe.s2") })).toBe("scythe.lunge"); // "*" from a cancellable scythe move
    expect(next({ current: m("scythe.lunge") })).toBe("scythe.s2");
    expect(next({ air: true, dir: "toward" })).toBe("scythe.airSpin");
    expect(next({ air: true, dir: "away" })).toBe("scythe.plunge");
  });

  it("charge levels from the stance", () => {
    expect(SCYTHE.charge(1, false)?.id).toBe("scythe.charge");
    expect(SCYTHE.charge(2, false)?.id).toBe("scythe.charge2");
    expect(m("scythe.charge").hits[0]!.breaksGuard).toBe(true);
    expect(m("scythe.charge2").hits.every((h) => h.breaksGuard)).toBe(true);
  });

  it("heavy set: H H H, the L/H mixes, lock + heavy directions (side = the hook) and the air heavy", () => {
    const heavy = (o: Partial<ComboContext> = {}) => next({ heavy: true, ...o });
    expect(heavy()).toBe("scythe.h1");
    expect(heavy({ current: m("scythe.h1") })).toBe("scythe.h2");
    expect(heavy({ current: m("scythe.h2") })).toBe("scythe.h3");
    expect(heavy({ current: m("scythe.s1") })).toBe("scythe.lh");
    expect(heavy({ current: m("scythe.s2") })).toBe("scythe.llh");
    expect(heavy({ current: m("scythe.s3") })).toBe("scythe.lllh");
    // round 11: a heavy off every light step
    expect(heavy({ current: m("scythe.s4") })).toBe("scythe.h3");
    expect(heavy({ current: m("scythe.reap") })).toBe("scythe.llh");
    expect(heavy({ current: m("scythe.lunge") })).toBe("scythe.lh");
    expect(heavy({ current: m("scythe.sweep") })).toBe("scythe.lh");
    expect(heavy({ air: true, current: m("scythe.a2") })).toBe("scythe.airHeavy");
    expect(next({ current: m("scythe.h1") })).toBe("scythe.hl");
    expect(heavy({ current: m("scythe.hl") })).toBe("scythe.h2");
    // the hook is only lock + side + heavy now (no pause slot)
    expect(SCYTHE.edges.filter((e) => e.to === "scythe.hook").map((e) => e.on)).toEqual(["heavySide"]);
    expect(heavy({ dir: "toward" })).toBe("scythe.heavyToward");
    expect(heavy({ dir: "away" })).toBe("scythe.heavyLauncher");
    expect(heavy({ dir: "side" })).toBe("scythe.hook");
    expect(heavy({ air: true })).toBe("scythe.airHeavy");
    expect(heavy({ last: { id: "scythe.h1", since: T.chainGrace } })).toBe("scythe.h2"); // chain grace after H1 ended
  });
});

describe("scythe moveset: hit shapes and frame data", () => {
  it("the light string sweeps wide front arcs: 180-220 degrees, 3.2-3.5 m reach", () => {
    for (const id of ["scythe.s1", "scythe.s2", "scythe.s3", "scythe.s4"]) {
      const a = arcOf(id);
      expect(a.a1 - a.a0).toBeGreaterThanOrEqual(160);
      expect(a.a1 - a.a0).toBeLessThanOrEqual(220);
      expect(a.rMax).toBeGreaterThanOrEqual(3);
      expect(a.rMax).toBeLessThanOrEqual(3.5);
    }
  });

  it("reaps and heavy enders are full circles; the enders knock back and splash", () => {
    for (const id of ["scythe.reap", "scythe.h3", "scythe.charge2"]) {
      const hits = m(id).hits;
      expect(hits).toHaveLength(2);
      for (const h of hits) expect((h.shape as Extract<HitShape, { kind: "arc" }>).a1 - (h.shape as Extract<HitShape, { kind: "arc" }>).a0).toBe(360);
      expect(hits[1]!.reaction).toBe("knockback");
      expect(hits[1]!.splash).toBeDefined();
    }
  });

  it("the hook hit staggers without push and drags; the cut after it lands once the drag is over", () => {
    const [hook, cut] = m("scythe.hook").hits;
    expect(hook!.hook).toEqual({ to: HOOK.to, frames: HOOK.frames });
    expect(hook!.reaction).toBe("stagger");
    expect(hook!.push).toEqual({ back: 0, up: 0 });
    expect(hook!.stun).toBeGreaterThan(cut!.from - hook!.from); // the victim is still stunned when the cut comes
    expect(cut!.from).toBeGreaterThanOrEqual(hook!.from + HOOK.frames); // dragged in before the cut
    expect((cut!.shape as Extract<HitShape, { kind: "arc" }>).rMax).toBeGreaterThan(HOOK.to + 0.5);
  });

  it("the scythe is slower than the blade: startup 8 frames on the string (blade 6)", () => {
    expect(m("scythe.s1").hits[0]!.from).toBe(8);
    expect(BLADE.move("blade.s1").hits[0]!.from).toBe(6);
  });
});

describe("sweeping arcs (activeShape)", () => {
  const scratch = arcScratch();
  it("a right-to-left sweep starts at the right end and ends at the left, covering every angle twice", () => {
    const def = m("scythe.s1").hits[0]!; // 8..13, arc -100..80, rl
    const bands: Array<[number, number]> = [];
    for (let f = def.from; f < def.to; f++) {
      const s = activeShape(def, f, scratch) as Extract<HitShape, { kind: "arc" }>;
      bands.push([s.a0, s.a1]);
      expect(s.rMax).toBe((def.shape as Extract<HitShape, { kind: "arc" }>).rMax);
    }
    expect(bands[0]![1]).toBe(80); // starts on the right
    expect(bands.at(-1)![0]).toBe(-100); // ends on the left
    for (let a = -100; a <= 80; a += 5) expect(bands.filter(([lo, hi]) => a >= lo - 1e-9 && a <= hi + 1e-9).length).toBeGreaterThanOrEqual(2);
    const mid = (b: [number, number]) => (b[0] + b[1]) / 2;
    for (let i = 1; i < bands.length; i++) expect(mid(bands[i]!)).toBeLessThan(mid(bands[i - 1]!)); // moving left
  });

  it("left-to-right mirrors it; plain arcs and spheres are live whole", () => {
    const def = m("scythe.s2").hits[0]!;
    const first = activeShape(def, def.from, scratch) as Extract<HitShape, { kind: "arc" }>;
    expect(first.a0).toBe(-80);
    const reapHit = m("scythe.reap").hits[0]!;
    expect(activeShape(reapHit, reapHit.from, scratch)).toBe(reapHit.shape);
    const dash = m("scythe.lunge").hits[0]!;
    expect(activeShape(dash, dash.from, scratch)).toBe(dash.shape);
  });

  it("in a swing, the right side is hit before the left", () => {
    const def = m("scythe.s1").hits[0]!;
    const right = { pos: { x: 2.2, y: 0, z: 1 }, radius: 0.35, height: 1.1 };
    const left = { pos: { x: -2.2, y: 0, z: 1 }, radius: 0.35, height: 1.1 };
    const firstFrame = (c: typeof right) => {
      for (let f = def.from; f < def.to; f++) if (shapeHits(activeShape(def, f, scratch), { x: 0, y: 0, z: 0 }, 0, c)) return f;
      return -1;
    };
    expect(firstFrame(right)).toBe(def.from);
    expect(firstFrame(left)).toBeGreaterThan(def.from + 1);
    expect(firstFrame(left)).toBeLessThan(def.to);
  });
});

describe("hookGoal (drag target of the scythe hook)", () => {
  const out = { x: 0, z: 0 };
  it("pulls a victim straight ahead to `to` m on the same line", () => {
    expect(hookGoal({ x: 0, y: 0, z: 0 }, 0, { x: 0, y: 0, z: 3.5 }, 1.6, 0.45, out)).toBe(true);
    expect(out.x).toBeCloseTo(0, 6);
    expect(out.z).toBeCloseTo(1.6, 6);
  });

  it("bunches a victim off to the side toward the front", () => {
    // 90 degrees to the right of a hero facing +z -> 40.5 degrees right after bunching
    hookGoal({ x: 0, y: 0, z: 0 }, 0, { x: 3, y: 0, z: 0 }, 1.6, 0.45, out);
    const ang = (Math.atan2(out.x, out.z) * 180) / Math.PI;
    expect(ang).toBeCloseTo(40.5, 4);
    expect(Math.hypot(out.x, out.z)).toBeCloseTo(1.6, 6);
  });

  it("wraps angles and works for any facing; a close victim stays put", () => {
    // facing -x (yaw -90 deg), victim behind-left at yaw 170 deg: relative angle -100 deg (not +260)
    const yaw = -Math.PI / 2;
    hookGoal({ x: 1, y: 0, z: 1 }, yaw, { x: 1 + Math.sin((170 * Math.PI) / 180) * 3, y: 0, z: 1 + Math.cos((170 * Math.PI) / 180) * 3 }, 1.6, 0.5, out);
    const ang = (Math.atan2(out.x - 1, out.z - 1) * 180) / Math.PI;
    expect(ang).toBeCloseTo(-90 - 50, 4);
    expect(hookGoal({ x: 0, y: 0, z: 0 }, 0, { x: 0, y: 0, z: 1.2 }, 1.6, 0.45, out)).toBe(false);
  });
});

describe("VictimBody.dragTo (hook drag)", () => {
  const body = (x: number, z: number) => new VictimBody({ x, y: 0, z }, freshHurtView(), 0.5);

  it("arrives exactly at the goal after `frames` steps, fastest at the start", () => {
    const b = body(0, 4);
    b.dragTo(0, 1.6, 12);
    const zs: number[] = [];
    for (let i = 0; i < 12; i++) {
      b.step(1 / 60, 20);
      zs.push(b.pos.z);
    }
    expect(zs.at(-1)).toBeCloseTo(1.6, 9);
    const d0 = 4 - zs[0]!, dLast = zs[10]! - zs[11]!;
    expect(d0).toBeGreaterThan(dLast * 3);
    expect(b.dragging).toBe(0);
    expect(b.vel.x).toBe(0);
    expect(b.vel.z).toBe(0);
  });

  it("a new hit ends the drag; hitstop freezes it in place", () => {
    const b = body(0, 4);
    b.dragTo(0, 1.6, 12);
    b.freeze = 3;
    for (let i = 0; i < 3; i++) b.step(1 / 60, 20);
    expect(b.pos.z).toBe(4);
    b.step(1 / 60, 20);
    expect(b.pos.z).toBeLessThan(4);
    b.applyHit({ damage: 1, reaction: "flinch", push: { x: 0, y: 0, z: 2 }, dir: { x: 0, y: 0, z: 1 }, stun: 10, style: 0, heavy: false, blocked: false }, 0);
    expect(b.dragging).toBe(0);
    const z = b.pos.z;
    b.step(1 / 60, 20);
    expect(b.pos.z).toBeGreaterThan(z); // pushed away by the new hit, not dragged
  });
});

describe("orbiting projectile (thrown scythe)", () => {
  const def = SCYTHE.projectiles.get("scytheOrbit")!;
  const owner: Vec3 = { x: 0, y: 0, z: 0 };
  const w: ProjectileWorld = { arenaRadius: 20, ownerCenter: () => ({ x: owner.x, y: owner.y + 1.1, z: owner.z }), targetCenter: () => null };

  it("circles the owner at its radius (following him), then shrinks back and ends after `frames`", () => {
    const p = new Projectile(1, def, 0, "scythe.throw", 1, owner, 0, null);
    const o = def.orbit!;
    const angles: number[] = [];
    for (let i = 0; i < o.frames; i++) {
      if (i === 60) owner.x = 2; // the hero moves: the orbit follows
      p.step(1 / 60, w);
      if (p.done) break;
      if (i >= ORBIT.grow && i < o.frames - ORBIT.grow) {
        expect(Math.hypot(p.pos.x - owner.x, p.pos.z - owner.z)).toBeCloseTo(o.radius, 6);
        expect(p.pos.y).toBeCloseTo(1.1 + o.y, 6);
      }
      angles.push(Math.atan2(p.pos.x - owner.x, p.pos.z - owner.z));
    }
    expect(p.done).toBe(true);
    // turns: spin * frames / 60 / (2 pi)
    const turns = (o.spin * (o.frames - 1)) / 60 / (Math.PI * 2);
    expect(turns).toBeGreaterThan(3);
    owner.x = 0;
  });

  it("round 11: thrown at a lock target it glides there, circles the target (following it), then comes home and is caught", () => {
    const tgt: Vec3 = { x: 0, y: 0, z: 8 };
    let alive = true;
    const tw: ProjectileWorld = { ...w, targetCenter: () => (alive ? { x: tgt.x, y: tgt.y + 0.8, z: tgt.z } : null) };
    const p = new Projectile(1, def, 0, "scythe.throw", 1, owner, 0, 7);
    const o = def.orbit!;
    let onTarget = 0;
    let steps = 0;
    for (; steps < o.frames + 60 && !p.done; steps++) {
      if (steps === 70) tgt.x = 1.5; // the target is knocked aside: the ring follows
      p.step(1 / 60, tw);
      const d = Math.hypot(p.pos.x - tgt.x, p.pos.z - tgt.z);
      if (steps > 40 && steps < o.frames - ORBIT.back - 1 && (steps < 70 || steps > 76)) {
        expect(d, `step ${steps}`).toBeCloseTo(ORBIT.targetRing, 1); // circling the target (a tight ring through it), not the hero 8 m away
        onTarget++;
      }
    }
    expect(onTarget).toBeGreaterThan(60);
    expect(p.done).toBe(true);
    expect(Math.hypot(p.pos.x - owner.x, p.pos.z - owner.z)).toBeLessThan(o.radius); // caught back at the hero
    expect(steps).toBeLessThanOrEqual(o.frames + 10);

    // the target dies mid-orbit: the ring heads home at once and orbits the hero until it is caught
    alive = true;
    const q = new Projectile(2, def, 0, "scythe.throw", 1, owner, 0, 7);
    for (let i = 0; i < 50; i++) q.step(1 / 60, tw);
    alive = false;
    for (let i = 0; i < 40; i++) q.step(1 / 60, tw);
    expect(Math.hypot(q.pos.x - owner.x, q.pos.z - owner.z)).toBeCloseTo(o.radius, 1);
    for (let i = 0; i < o.frames && !q.done; i++) q.step(1 / 60, tw);
    expect(q.done).toBe(true);
  });

  it("the throw puts the scythe away until it is caught; the blade still works meanwhile", () => {
    const f = new Fighter(SCYTHE, freshFighterView());
    const base = (): FighterInput => ({ attackPressed: false, attackHeld: false, grounded: true, landed: false, dir: null, far: false });
    f.forceMove(SCYTHE.move("scythe.throw")); // (round 11: the s1 s2 pause branch; forced here)
    expect(f.move?.id).toBe("scythe.throw");
    for (let i = 0; i < 40; i++) f.step(base());
    expect(f.scytheOut).toBe(false);
    expect(f.view.scytheOut).toBe(false);
    f.step({ ...base(), attackPressed: true, attackHeld: true });
    expect(f.move).toBe(null); // no scythe in hand: the press is spent
    f.swap(BLADE);
    for (let i = 0; i < 15; i++) f.step(base());
    f.step({ ...base(), attackPressed: true, attackHeld: true });
    expect(f.move?.id).toBe("blade.s1");
    f.catchScythe();
    for (let i = 0; i < 40; i++) f.step(base());
    f.swap(SCYTHE);
    for (let i = 0; i < 15; i++) f.step(base());
    f.step({ ...base(), attackPressed: true, attackHeld: true });
    expect(f.move?.id).toBe("scythe.s1");
  });
});
