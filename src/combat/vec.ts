import type { Vec3 } from "./types";

/**
 * Small vector helpers on plain {x, y, z} objects (Babylon's Vector3 satisfies Vec3 structurally,
 * so sim vectors can be passed straight in). Yaw 0 = +z, positive yaw turns toward +x.
 */

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

/** Horizontal unit direction for a yaw. */
export function forwardOf(yaw: number): { x: number; z: number } {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

/** Attacker-local point (x right, y up, z forward) to world space. */
export function localToWorld(origin: Vec3, yaw: number, l: Vec3): Vec3 {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return { x: origin.x + l.x * c + l.z * s, y: origin.y + l.y, z: origin.z - l.x * s + l.z * c };
}

export function yawTo(from: Vec3, to: Vec3): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

export function flatDist(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** Signed shortest turn from angle a to angle b (radians, -PI..PI). */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Horizontal unit direction a -> b; `fallback` yaw when they coincide. */
export function flatDir(a: Vec3, b: Vec3, fallbackYaw: number): Vec3 {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz);
  if (l < 1e-4) {
    const f = forwardOf(fallbackYaw);
    return { x: f.x, y: 0, z: f.z };
  }
  return { x: dx / l, y: 0, z: dz / l };
}
