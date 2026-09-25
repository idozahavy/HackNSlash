import type { HitShape, Vec3 } from "./types";
import { localToWorld } from "./vec";

/** Vertical hurt capsule standing on `pos` (feet). */
export interface HurtCapsule {
  pos: Vec3;
  radius: number;
  height: number;
}

const DEG = 180 / Math.PI;

/** Does a hit shape (attacker-local, placed at `origin` facing `yaw`) touch the capsule? */
export function shapeHits(shape: HitShape, origin: Vec3, yaw: number, c: HurtCapsule): boolean {
  return shape.kind === "arc" ? arcHits(shape, origin, yaw, c) : sphereHits(localToWorld(origin, yaw, shape.at), shape.r, c);
}

/**
 * Ring sector vs capsule. The capsule is treated as a circle in the ground plane (its radius widens the
 * radius and angle bands) plus its full height for the vertical band: generous in the way players expect
 * from a sword swing.
 */
export function arcHits(shape: Extract<HitShape, { kind: "arc" }>, origin: Vec3, yaw: number, c: HurtCapsule): boolean {
  const dx = c.pos.x - origin.x;
  const dz = c.pos.z - origin.z;
  const d = Math.hypot(dx, dz);
  if (d - c.radius > shape.rMax || d + c.radius < shape.rMin) return false;
  if (c.pos.y > origin.y + shape.y1 || c.pos.y + c.height < origin.y + shape.y0) return false;
  if (shape.a1 - shape.a0 >= 360 || d <= c.radius) return true;
  const s = Math.sin(yaw);
  const co = Math.cos(yaw);
  const ang = Math.atan2(dx * co - dz * s, dx * s + dz * co) * DEG; // 0 = ahead, + = right
  const half = Math.asin(Math.min(1, c.radius / d)) * DEG;
  for (const wrap of [-360, 0, 360]) {
    if (ang + wrap + half >= shape.a0 && ang + wrap - half <= shape.a1) return true;
  }
  return false;
}

/** World-space ball vs capsule. */
export function sphereHits(center: Vec3, r: number, c: HurtCapsule): boolean {
  const cy = clamp(center.y, c.pos.y + c.radius, c.pos.y + c.height - c.radius);
  return Math.hypot(center.x - c.pos.x, center.y - cy, center.z - c.pos.z) <= r + c.radius;
}

/** Where a shape's hit comes from (for contact points / sparks). */
export function shapeSource(shape: HitShape, origin: Vec3, yaw: number): Vec3 {
  if (shape.kind === "sphere") return localToWorld(origin, yaw, shape.at);
  return { x: origin.x, y: origin.y + (shape.y0 + shape.y1) / 2, z: origin.z };
}

/** Point on the capsule surface facing `source`. */
export function contactPoint(source: Vec3, c: HurtCapsule): Vec3 {
  const y = clamp(source.y, c.pos.y + c.radius * 0.5, c.pos.y + c.height - c.radius * 0.5);
  const dx = source.x - c.pos.x;
  const dz = source.z - c.pos.z;
  const l = Math.hypot(dx, dz);
  const k = l > 1e-4 ? Math.min(c.radius, l) / l : 0;
  return { x: c.pos.x + dx * k, y, z: c.pos.z + dz * k };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
