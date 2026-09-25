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
 */
export class LockOn {
  target: Target | null = null;
  soft: Target | null = null;

  step(input: InputFrame, from: Vector3, facingYaw: number, targets: readonly Target[]): void {
    const alive = targets.filter((t) => t.alive);
    if (this.target && (!this.target.alive || Vector3.Distance(this.target.pos, from) > LOCK_BREAK_RANGE)) this.target = null;
    if (input.pressed.lock) {
      this.target = this.target ? null : best(alive, from, input.cameraYaw, LOCK_RANGE, -0.2);
    }
    if (this.target) {
      this.soft = null;
      return;
    }
    const moving = Math.hypot(input.moveX, input.moveY) > 0.2;
    const aimYaw = moving ? input.cameraYaw + Math.atan2(input.moveX, input.moveY) : facingYaw;
    this.soft = best(alive, from, aimYaw, SOFT_RANGE, SOFT_CONE);
  }
}

/** Highest score = close and near the aim direction. `minDot` rejects targets outside the cone. */
function best(targets: readonly Target[], from: Vector3, yaw: number, range: number, minDot: number): Target | null {
  const dir = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  let pick: Target | null = null;
  let score = -Infinity;
  for (const t of targets) {
    const to = t.pos.subtract(from);
    to.y = 0;
    const dist = to.length();
    if (dist > range) continue;
    const dot = dist < 0.01 ? 1 : Vector3.Dot(to.scaleInPlace(1 / dist), dir);
    if (dot < minDot) continue;
    const s = dot * 2 - dist / range;
    if (s > score) { score = s; pick = t; }
  }
  return pick;
}
