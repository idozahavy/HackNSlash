import { describe, expect, it } from "vitest";
import { HitTracker, resolveHit } from "../../src/combat/hits";
import type { HitDef } from "../../src/combat/types";

const def = (o: Partial<HitDef> = {}): HitDef => ({
  from: 0, to: 4, shape: { kind: "sphere", at: { x: 0, y: 1, z: 1 }, r: 1 }, damage: 10, reaction: "knockback",
  push: { back: 4, up: 2 }, stun: 20, style: 10, ...o,
});

describe("resolveHit", () => {
  it("pushes away from the attacker (back) and up, with the attacker -> victim direction", () => {
    const r = resolveHit(def(), { x: 0, y: 0, z: 0 }, 0, { x: 3, y: 0, z: 0 });
    expect(r.dir).toEqual({ x: 1, y: 0, z: 0 });
    expect(r.push).toEqual({ x: 4, y: 2, z: 0 });
    expect(r).toMatchObject({ damage: 10, reaction: "knockback", stun: 20, style: 10, heavy: false, blocked: false });
  });

  it("uses the attacker's facing when the victim is right on top of it", () => {
    const r = resolveHit(def(), { x: 1, y: 0, z: 1 }, Math.PI / 2, { x: 1, y: 3, z: 1 });
    expect(r.dir.x).toBeCloseTo(1);
    expect(r.dir.z).toBeCloseTo(0);
  });

  it("applies the Surge damage multiplier (rounded)", () => {
    expect(resolveHit(def(), { x: 0, y: 0, z: 0 }, 0, { x: 0, y: 0, z: 1 }, { damageMul: 1.4 }).damage).toBe(14);
  });

  it("guard hook: a guarding victim blocks unless the hit breaks guard", () => {
    const blocked = resolveHit(def(), { x: 0, y: 0, z: 0 }, 0, { x: 0, y: 0, z: 1 }, { guarding: true });
    expect(blocked).toMatchObject({ blocked: true, damage: 0, reaction: "flinch", stun: 0, style: 0 });
    const broken = resolveHit(def({ breaksGuard: true, reaction: "stagger" }), { x: 0, y: 0, z: 0 }, 0, { x: 0, y: 0, z: 1 }, { guarding: true });
    expect(broken).toMatchObject({ blocked: false, damage: 10, reaction: "stagger" });
  });
});

describe("HitTracker", () => {
  it("each HitDef hits a target once per move by default", () => {
    const t = new HitTracker();
    const d = def();
    expect(t.canHit(d, 0, 1, 10)).toBe(true);
    t.record(0, 1, 10);
    expect(t.canHit(d, 0, 1, 50)).toBe(false);
    expect(t.canHit(d, 0, 2, 50)).toBe(true); // another target
    expect(t.canHit(d, 1, 1, 50)).toBe(true); // the move's next HitDef
    t.reset();
    expect(t.canHit(d, 0, 1, 50)).toBe(true);
  });

  it("multi-hit: again every `every` frames", () => {
    const t = new HitTracker();
    const d = def({ every: 4 });
    t.record(0, 1, 10);
    expect(t.canHit(d, 0, 1, 13)).toBe(false);
    expect(t.canHit(d, 0, 1, 14)).toBe(true);
  });
});
