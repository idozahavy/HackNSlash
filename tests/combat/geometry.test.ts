import { describe, expect, it } from "vitest";
import { arcHits, contactPoint, shapeHits, sphereHits, type HurtCapsule } from "../../src/combat/geometry";
import type { HitShape } from "../../src/combat/types";
import { localToWorld } from "../../src/combat/vec";

const cap = (x: number, z: number, y = 0): HurtCapsule => ({ pos: { x, y, z }, radius: 0.5, height: 1.8 });
const O = { x: 0, y: 0, z: 0 };
const arc = (rMax: number, a0: number, a1: number, y0 = 0.1, y1 = 2.1, rMin = 0): Extract<HitShape, { kind: "arc" }> => ({ kind: "arc", rMin, rMax, a0, a1, y0, y1 });

describe("localToWorld", () => {
  it("maps local forward / right through the yaw (0 = +z, +90 deg = facing +x)", () => {
    const f = localToWorld(O, Math.PI / 2, { x: 0, y: 1, z: 2 });
    expect(f.x).toBeCloseTo(2);
    expect(f.y).toBe(1);
    expect(f.z).toBeCloseTo(0);
    const r = localToWorld({ x: 1, y: 0, z: 1 }, 0, { x: 1, y: 0, z: 0 });
    expect(r).toEqual({ x: 2, y: 0, z: 1 });
    const rTurned = localToWorld(O, Math.PI / 2, { x: 1, y: 0, z: 0 });
    expect(rTurned.z).toBeCloseTo(-1); // facing +x, the right hand points to -z
  });
});

describe("arc vs capsule", () => {
  it("hits in front within reach, counting the capsule radius", () => {
    expect(arcHits(arc(2.3, -80, 70), O, 0, cap(0, 2.7))).toBe(true);
    expect(arcHits(arc(2.3, -80, 70), O, 0, cap(0, 2.9))).toBe(false);
  });

  it("respects the angle band (plus the capsule's angular half-width) and the facing", () => {
    const a = arc(3, -45, 45);
    expect(arcHits(a, O, 0, cap(-2, 0))).toBe(false); // hard left
    expect(arcHits(a, O, 0, cap(0, -2))).toBe(false); // behind
    expect(arcHits(a, O, -Math.PI / 2, cap(-2, 0))).toBe(true); // turned to face it
    // 58 deg to the right at 2 m: outside 45 deg, but the 0.5 m capsule spans +-14.5 deg
    const at = (deg: number) => cap(Math.sin((deg * Math.PI) / 180) * 2, Math.cos((deg * Math.PI) / 180) * 2);
    expect(arcHits(a, O, 0, at(58))).toBe(true);
    expect(arcHits(a, O, 0, at(61))).toBe(false);
    expect(arcHits(a, O, 0, at(-58))).toBe(true);
  });

  it("a full circle hits behind; a victim overlapping the attacker is always inside", () => {
    expect(arcHits(arc(2.7, -180, 180), O, 0, cap(0, -2))).toBe(true);
    expect(arcHits(arc(2, 10, 20), O, 0, cap(0.1, 0.1))).toBe(true);
  });

  it("angle bands that cross the back wrap around", () => {
    expect(arcHits(arc(3, 150, 210), O, 0, cap(-0.3, -2))).toBe(true); // -171 deg == 189 deg
  });

  it("radius band inner edge", () => {
    expect(arcHits(arc(3, -180, 180, 0.1, 2.1, 2), O, 0, cap(0, 1))).toBe(false);
    expect(arcHits(arc(3, -180, 180, 0.1, 2.1, 2), O, 0, cap(0, 1.6))).toBe(true);
  });

  it("height band: air slashes reach below the feet, ground slashes miss a high victim", () => {
    expect(arcHits(arc(2.3, -80, 70), O, 0, cap(0, 1.5, 2.5))).toBe(false);
    expect(arcHits(arc(2.3, -80, 70, -0.8, 2.2), { x: 0, y: 3, z: 0 }, 0, cap(0, 1.5, 1.5))).toBe(true);
    expect(arcHits(arc(2.3, -80, 70, -0.8, 2.2), { x: 0, y: 3, z: 0 }, 0, cap(0, 1.5, 0))).toBe(false);
  });
});

describe("sphere vs capsule", () => {
  it("measures to the capsule segment, including the caps", () => {
    expect(sphereHits({ x: 0, y: 1, z: 1.4 }, 1, cap(0, 0))).toBe(true);
    expect(sphereHits({ x: 0, y: 1, z: 1.6 }, 1, cap(0, 0))).toBe(false);
    expect(sphereHits({ x: 0, y: 2.1, z: 0 }, 0.4, cap(0, 0))).toBe(true); // just over the 1.8 m head
    expect(sphereHits({ x: 0, y: 2.3, z: 0 }, 0.4, cap(0, 0))).toBe(false);
  });

  it("shapeHits places the sphere in the attacker's frame", () => {
    const s: HitShape = { kind: "sphere", at: { x: 0, y: 1, z: 1.3 }, r: 0.95 };
    expect(shapeHits(s, O, 0, cap(0, 2.7))).toBe(true);
    expect(shapeHits(s, O, Math.PI, cap(0, 2.7))).toBe(false);
  });
});

it("contact point sits on the capsule surface facing the source", () => {
  const p = contactPoint({ x: 0, y: 1, z: 0 }, cap(0, 2));
  expect(p).toEqual({ x: 0, y: 1, z: 1.5 });
  const low = contactPoint({ x: 0, y: -5, z: 0 }, cap(0, 2));
  expect(low.y).toBeCloseTo(0.25);
});
