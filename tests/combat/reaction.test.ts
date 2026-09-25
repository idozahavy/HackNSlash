import { describe, expect, it } from "vitest";
import type { HitResult } from "../../src/combat/hits";
import { VICTIM, VictimBody } from "../../src/combat/reaction";
import { freshHurtView, type HitReaction } from "../../src/combat/types";

const DT = 1 / 60;
const ARENA = 15;
const body = (x = 0, z = 0) => new VictimBody({ x, y: 0, z }, freshHurtView(), 0.5);
const hit = (reaction: HitReaction, back: number, up: number, stun = 20): HitResult => ({
  damage: 10, reaction, push: { x: 0, y: up, z: back }, dir: { x: 0, y: 0, z: 1 }, stun, style: 10, heavy: false, blocked: false,
});
/** Steps until it lands (or the limit); returns frames taken and the highest point. */
function fly(b: VictimBody, limit = 600) {
  let apex = b.pos.y;
  for (let i = 1; i <= limit; i++) {
    const land = b.step(DT, ARENA);
    apex = Math.max(apex, b.pos.y);
    if (land && !land.bounce) return { frames: i, apex, land };
  }
  return { frames: Infinity, apex, land: null };
}

describe("VictimBody reactions", () => {
  it("flinch: short slide, stays on its feet, recovers when the stun ends", () => {
    const b = body();
    b.applyHit(hit("flinch", 1.5, 0, 20), 5);
    expect(b.hurt).toMatchObject({ reaction: "flinch", stun: 20, airborne: false, lastHitFrame: 5 });
    for (let i = 0; i < 20; i++) b.step(DT, ARENA);
    expect(b.pos.z).toBeGreaterThan(0.02);
    expect(b.pos.z).toBeLessThan(0.1);
    expect(b.hurt.reaction).toBe(null);
  });

  it("launch: pops to ~v^2/2g, lands knocked down, gets up, recovers", () => {
    const b = body();
    b.applyHit(hit("launch", 0.4, 13.5, 45), 0);
    expect(b.hurt.airborne).toBe(true);
    const r = fly(b);
    expect(r.apex).toBeGreaterThan(2.8);
    expect(r.apex).toBeLessThan((13.5 * 13.5) / (2 * VICTIM.gravity) + 0.01);
    expect(r.land?.hard).toBe(true);
    expect(b.hurt).toMatchObject({ airborne: false, down: true });
    for (let i = 0; i < VICTIM.downFrames; i++) b.step(DT, ARENA);
    expect(b.hurt.down).toBe(false);
    expect(b.hurt.getUp).toBe(VICTIM.getUpFrames);
    expect(b.hurt.reaction).not.toBe(null);
    for (let i = 0; i < VICTIM.getUpFrames; i++) b.step(DT, ARENA);
    expect(b.hurt.reaction).toBe(null);
  });

  it("juggle hits keep an airborne victim hanging longer than a plain fall", () => {
    const plain = body();
    plain.applyHit(hit("launch", 0, 10), 0);
    for (let i = 0; i < 25; i++) plain.step(DT, ARENA);
    const juggled = body();
    juggled.applyHit(hit("launch", 0, 10), 0);
    for (let i = 0; i < 25; i++) juggled.step(DT, ARENA);
    juggled.applyHit(hit("juggle", 0.6, 2.5), 25);
    expect(juggled.hurt.reaction).toBe("juggle");
    expect(fly(juggled).frames).toBeGreaterThan(fly(plain).frames + 15);
  });

  it("an air hit on a standing victim only flinches it", () => {
    const b = body();
    b.applyHit(hit("juggle", 0.6, 2.5), 0);
    expect(b.hurt).toMatchObject({ reaction: "flinch", airborne: false });
  });

  it("a flinch hop (rising cut) lands on its feet", () => {
    const b = body();
    b.applyHit(hit("flinch", 2, 2.5), 0);
    expect(b.hurt.airborne).toBe(true);
    const r = fly(b);
    expect(r.land?.hard).toBe(false);
    expect(b.hurt.down).toBe(false);
  });

  it("slam: an airborne victim is driven down, bounces once, then lands down", () => {
    const b = body();
    b.applyHit(hit("launch", 0, 12), 0);
    for (let i = 0; i < 20; i++) b.step(DT, ARENA);
    b.applyHit(hit("slam", 1, -18), 20);
    expect(b.vel.y).toBeLessThanOrEqual(-VICTIM.slamDown);
    let bounces = 0;
    for (let i = 0; i < 200 && (b.hurt.airborne || bounces === 0); i++) {
      const land = b.step(DT, ARENA);
      if (land?.bounce) {
        bounces++;
        expect(b.vel.y).toBe(VICTIM.slamBounce);
      }
    }
    expect(bounces).toBe(1);
    expect(b.hurt).toMatchObject({ airborne: false, down: true, reaction: "slam" });
  });

  it("slam on a standing victim crushes it into a knockdown", () => {
    const b = body();
    b.applyHit(hit("slam", 1, -18), 0);
    fly(b);
    expect(b.hurt.down).toBe(true);
  });

  it("knockback: airborne arc then a slide that friction stops", () => {
    const b = body();
    b.applyHit(hit("knockback", 10, 4), 0);
    fly(b);
    expect(b.hurt.down).toBe(true);
    const zLanded = b.pos.z;
    for (let i = 0; i < 60; i++) b.step(DT, ARENA);
    expect(b.pos.z).toBeGreaterThan(zLanded + 0.5);
    expect(b.vel.z).toBe(0);
  });

  it("a downed victim stays down under light hits but a launcher picks it up", () => {
    const b = body();
    b.applyHit(hit("knockback", 0, 3), 0);
    fly(b);
    expect(b.hurt.down).toBe(true);
    b.applyHit(hit("flinch", 1, 0), 1);
    expect(b.hurt.down).toBe(true);
    b.applyHit(hit("launch", 0, 12), 2);
    expect(b.hurt).toMatchObject({ down: false, airborne: true, reaction: "launch" });
  });

  it("stays inside the arena; the wall kills outward velocity", () => {
    const b = body(0, 14);
    b.applyHit(hit("knockback", 20, 0), 0);
    for (let i = 0; i < 30; i++) b.step(DT, ARENA);
    expect(Math.hypot(b.pos.x, b.pos.z)).toBeCloseTo(ARENA - 0.5, 5);
    expect(b.vel.z).toBeLessThanOrEqual(0);
  });

  it("hitstop freeze holds it in place", () => {
    const b = body();
    b.applyHit(hit("knockback", 5, 5), 0);
    b.freeze = 3;
    for (let i = 0; i < 3; i++) b.step(DT, ARENA);
    expect(b.pos).toEqual({ x: 0, y: 0, z: 0 });
    b.step(DT, ARENA);
    expect(b.pos.y).toBeGreaterThan(0);
  });

  it("reset returns to standing still", () => {
    const b = body();
    b.applyHit(hit("launch", 0, 12), 0);
    b.step(DT, ARENA);
    b.reset();
    expect(b.hurt).toMatchObject({ reaction: null, stun: 0, airborne: false, down: false, getUp: 0 });
    expect(b.vel).toEqual({ x: 0, y: 0, z: 0 });
  });
});
