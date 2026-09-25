import { Vector3 } from "@babylonjs/core";
import type { InputFrame } from "../input/actions";
import type { Target } from "./actors";

const LOCK_RANGE = 20;
const LOCK_BREAK_RANGE = 26;
const SOFT_RANGE = 6.5;
const SOFT_CONE = Math.cos((75 * Math.PI) / 180);

/**
 * Decision: toggle lock (RMB) + soft target.
 * - Pressing lock with no target locks the best enemy in front of the camera; pressing again releases.
 * - While unlocked, `soft` is the enemy attacks should auto-aim at (in front, close).
 * - `auto` is what an attack aims at: the lock target, else the soft target, else the nearest enemy in
 *   front within `autoRange` (the KH gap-closer reaches that far).
 */
export class LockOn {
  target: Target | null = null;
  soft: Target | null = null;
  auto: Target | null = null;

  constructor(readonly autoRange = 9) {}

  step(input: InputFrame, from: Vector3, facingYaw: number, targets: readonly Target[]): void {
    const alive = targets.filter((t) => t.alive);
    if (this.target && (!this.target.alive || Vector3.Distance(this.target.pos, from) > LOCK_BREAK_RANGE)) this.target = null;
    if (input.pressed.lock) {
      this.target = this.target ? null : best(alive, from, input.cameraYaw, LOCK_RANGE, -0.2);
    }
    if (this.target) {
      this.soft = null;
      this.auto = this.target;
      return;
    }
    const moving = Math.hypot(input.moveX, input.moveY) > 0.2;
    const aimYaw = moving ? input.cameraYaw + Math.atan2(input.moveX, input.moveY) : facingYaw;
    this.soft = best(alive, from, aimYaw, SOFT_RANGE, SOFT_CONE);
    this.auto = this.soft ?? nearest(alive, from, aimYaw, this.autoRange, SOFT_CONE);
  }

  clear(): void {
    this.target = this.soft = this.auto = null;
  }
}

/** Highest score = close and near the aim direction. `minDot` rejects targets outside the cone. */
function best(targets: readonly Target[], from: Vector3, yaw: number, range: number, minDot: number): Target | null {
  let pick: Target | null = null;
  let score = -Infinity;
  for (const t of targets) {
    const c = cone(t, from, yaw, range, minDot);
    if (!c) continue;
    const s = c.dot * 2 - c.dist / range;
    if (s > score) { score = s; pick = t; }
  }
  return pick;
}

/** Closest target inside the cone. */
function nearest(targets: readonly Target[], from: Vector3, yaw: number, range: number, minDot: number): Target | null {
  let pick: Target | null = null;
  let bestDist = Infinity;
  for (const t of targets) {
    const c = cone(t, from, yaw, range, minDot);
    if (c && c.dist < bestDist) { bestDist = c.dist; pick = t; }
  }
  return pick;
}

function cone(t: Target, from: Vector3, yaw: number, range: number, minDot: number): { dist: number; dot: number } | null {
  const dx = t.pos.x - from.x;
  const dz = t.pos.z - from.z;
  const dist = Math.hypot(dx, dz);
  if (dist > range) return null;
  const dot = dist < 0.01 ? 1 : (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / dist;
  return dot < minDot ? null : { dist, dot };
}
