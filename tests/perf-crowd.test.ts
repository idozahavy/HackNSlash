import { PhysicsMotionType, Vector3, type PhysicsEngineV2 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { Rng } from "../src/core/rng";
import type { Target } from "../src/sim/actors";
import { BODY_LAYER } from "../src/sim/wallSense";
import { MAX_ENEMIES, MAX_SPAWN, type World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Guards for the 100+ enemy performance work (perf/state.md PERF-011..014): the fast paths must keep the
 * simulation bit-identical, and the Havok filters that keep crowds cheap must stay in place.
 */

type Internals = { separate(): void; inWell(id: number): boolean; held: { id: number } | null };

/** World.separate() as it was before PERF-011 (closures, Vector3 in place, every pair through Math.hypot). */
function referenceSeparate(w: World): void {
  const wi = w as unknown as Internals;
  const ts = w.targets;
  const heldId = wi.held?.id;
  const skip = (id: number) => id === heldId || wi.inWell(id);
  const weight = (t: Target) => (t.kind === "dummy" || t.kind === "brute" ? 3 : 1);
  const push = (a: Vector3, ah: number, b: Vector3, bh: number, minDist: number, bShare: number) => {
    if (a.y > b.y + bh || b.y > a.y + ah) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    if (d >= minDist) return;
    const nx = d > 1e-4 ? dx / d : 1;
    const nz = d > 1e-4 ? dz / d : 0;
    const over = minDist - d;
    b.x += nx * over * bShare;
    b.z += nz * over * bShare;
    if (bShare < 1) {
      a.x -= nx * over * (1 - bShare);
      a.z -= nz * over * (1 - bShare);
    }
  };
  for (let i = 0; i < ts.length; i++) {
    const a = ts[i]!;
    if (!a.alive || skip(a.id)) continue;
    for (let j = i + 1; j < ts.length; j++) {
      const b = ts[j]!;
      if (b.alive && !skip(b.id)) push(a.pos, a.height, b.pos, b.height, a.radius + b.radius, weight(a) / (weight(a) + weight(b)));
    }
    const p = w.player;
    if (!a.hurt.down) push(p.pos, p.height, a.pos, a.height, a.radius + p.radius, 1);
  }
  const g = w.ground;
  for (const t of ts) {
    if (!t.alive || skip(t.id)) continue;
    t.body.keepInside(w.bounds);
    g.pushOut(t.pos, t.radius, t.height, t.body.vel, t.prevPos);
  }
}

/** A packed crowd at the cap round (cx, cz): random spots, some bodies airborne, some knocked down, a few dead. */
function packedCrowd(w: World, cx: number, cz: number, seed: number): void {
  const kinds = ["imp", "imp", "imp", "wisp", "brute", "gunner"] as const;
  for (let k = 0; w.enemies.length < MAX_ENEMIES; k++) w.spawn(kinds[k % kinds.length]!, MAX_SPAWN, { x: cx, z: cz });
  const rng = new Rng(seed);
  for (const t of w.targets) {
    t.pos.x = cx + (rng.next() - 0.5) * 9;
    t.pos.z = cz + (rng.next() - 0.5) * 9;
    t.pos.y = w.floorAt(t.pos.x, t.pos.z) + (rng.next() < 0.15 ? rng.next() * 2 : 0);
    t.prevPos.copyFrom(t.pos);
    t.hurt.down = rng.next() < 0.1;
    if (rng.next() < 0.03) t.alive = false;
  }
}

function state(w: World): number[] {
  return w.targets.flatMap((t) => [t.pos.x, t.pos.y, t.pos.z, t.body.vel.x, t.body.vel.y, t.body.vel.z]);
}

function restore(w: World, s: readonly number[]): void {
  w.targets.forEach((t, i) => {
    t.pos.set(s[i * 6]!, s[i * 6 + 1]!, s[i * 6 + 2]!);
    const v = t.body.vel;
    v.x = s[i * 6 + 3]!;
    v.y = s[i * 6 + 4]!;
    v.z = s[i * 6 + 5]!;
  });
}

describe("100+ enemies: the fast separate() is the old one bit for bit (PERF-011)", () => {
  for (const [scene, cx, cz] of [["arena", 0, -4], ["arena", 9, 7], ["field", 62, -22]] as const) {
    it(`${scene}: a packed crowd of ${MAX_ENEMIES} round (${cx}, ${cz}), three passes`, async () => {
      const h = await headlessWorld(3, scene);
      const w = h.world;
      w.player.place(new Vector3(cx, w.floorAt(cx, cz), cz), 0);
      packedCrowd(w, cx, cz, 7);
      for (let pass = 0; pass < 3; pass++) {
        const before = state(w);
        referenceSeparate(w);
        const want = state(w);
        expect(want.filter((v, i) => !Object.is(v, before[i])).length).toBeGreaterThan(50); // the crowd really is pushed apart
        restore(w, before);
        (w as unknown as Internals).separate();
        const got = state(w);
        // Object.is: the same doubles, signed zeros included
        const diff = got.findIndex((v, i) => !Object.is(v, want[i]));
        expect(diff).toBe(-1);
        expect(got.length).toBe(want.length);
      }
      h.dispose();
    });
  }
});

describe("100+ enemies: Havok filters for crowds (PERF-012, PERF-014)", () => {
  for (const scene of ["arena", "field"] as const) {
    it(`${scene}: capsules skip read-back, the static world ignores them, they still meet each other and the hero`, async () => {
      const h = await headlessWorld(1, scene);
      const w = h.world;
      w.spawn("imp", 3, { x: scene === "field" ? 20 : 0, z: scene === "field" ? 15 : 3 });
      const bodies = (w.scene.getPhysicsEngine() as PhysicsEngineV2).getBodies();
      const capsules = bodies.filter((b) => b.shape?.filterMembershipMask === BODY_LAYER);
      const statics = bodies.filter((b) => b.getMotionType() === PhysicsMotionType.STATIC);
      expect(capsules.length).toBeGreaterThanOrEqual(3);
      expect(statics.length).toBeGreaterThan(0);
      for (const b of capsules) {
        expect(b.disableSync).toBe(true);
        // capsule-capsule pairs stay: filtering them (PERF-013) changed the hero's contacts in a packed crowd
        expect(b.shape!.filterCollideMask & BODY_LAYER).not.toBe(0);
      }
      for (const b of statics) expect(b.shape!.filterCollideMask & BODY_LAYER).toBe(0);
      // the hero must still meet both: his capsule is on its own layer, which the static filter keeps
      const hero = (w.player as unknown as { cc: { shape: { filterMembershipMask: number } } }).cc.shape.filterMembershipMask;
      expect(hero & BODY_LAYER).toBe(0);
      for (const b of [...capsules, ...statics]) expect(b.shape!.filterCollideMask & hero).not.toBe(0);
      h.dispose();
    });
  }
});
