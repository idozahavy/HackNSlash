import { Vector3 } from "@babylonjs/core";
import { angleDiff } from "../combat/vec";
import type { InputFrame } from "../input/actions";
import type { Target } from "./actors";

const LOCK_RANGE = 20;
const LOCK_BREAK_RANGE = 26;
const SOFT_RANGE = 6.5;
const SOFT_CONE = Math.cos((75 * Math.PI) / 180);

/**
 * Decision: toggle lock (RMB) + soft target; round 8: switching and hopping.
 * - Pressing lock with no target locks the best enemy in front of the camera; pressing again releases.
 * - lockNext / lockPrev (wheel down / up, right-stick flick) while locked jump to the next target to the
 *   right / left of the current one as seen from the camera (wrapping round).
 * - When the locked target dies or breaks, the lock hops to the nearest live target in range.
 * - While unlocked, `soft` is the enemy attacks should auto-aim at (in front, close).
 * - `auto` is what an attack aims at: the lock target, else the soft target, else the nearest enemy in
 *   front within `autoRange` (the KH gap-closer reaches that far).
 */
export class LockOn {
  target: Target | null = null;
  soft: Target | null = null;
  auto: Target | null = null;
  /** The lock moved from one target to another this step (switch or hop), for the lockSwitch event. */
  switched: { from: number; to: number } | null = null;

  constructor(readonly autoRange = 9) {}

  step(input: InputFrame, from: Vector3, facingYaw: number, targets: readonly Target[]): void {
    this.switched = null;
    const alive = targets.filter((t) => t.alive);
    const cur = this.target;
    if (cur && !cur.alive) {
      const hop = nearest(alive, from, LOCK_RANGE);
      this.target = hop;
      if (hop) this.switched = { from: cur.id, to: hop.id };
    } else if (cur && Vector3.Distance(cur.pos, from) > LOCK_BREAK_RANGE) {
      this.target = null;
    }
    if (input.pressed.lock) {
      this.target = this.target ? null : best(alive, from, input.cameraYaw, LOCK_RANGE, -0.2);
      this.switched = null;
    } else if (this.target && (input.pressed.lockNext || input.pressed.lockPrev)) {
      const was = this.target;
      const next = switchTarget(alive, was, from, input.cameraYaw, input.pressed.lockNext ? 1 : -1);
      if (next) {
        this.target = next;
        this.switched = { from: was.id, to: next.id };
      }
    }
    if (this.target) {
      this.soft = null;
      this.auto = this.target;
      return;
    }
    const moving = Math.hypot(input.moveX, input.moveY) > 0.2;
    const aimYaw = moving ? input.cameraYaw + Math.atan2(input.moveX, input.moveY) : facingYaw;
    this.soft = best(alive, from, aimYaw, SOFT_RANGE, SOFT_CONE);
    this.auto = this.soft ?? nearest(alive, from, this.autoRange, aimYaw, SOFT_CONE);
  }

  clear(): void {
    this.target = this.soft = this.auto = null;
    this.switched = null;
  }
}

/**
 * The next target to the right (dir +1) or left (-1) of `cur`, by bearing from the hero relative to the
 * camera's view direction; wraps from the far right to the far left and back. Null if `cur` is alone.
 */
export function switchTarget(targets: readonly Target[], cur: Target, from: Vector3, cameraYaw: number, dir: 1 | -1): Target | null {
  const bearing = (t: Target) => angleDiff(cameraYaw, Math.atan2(t.pos.x - from.x, t.pos.z - from.z)); // + = right
  const others = targets.filter((t) => t !== cur && Math.hypot(t.pos.x - from.x, t.pos.z - from.z) <= LOCK_RANGE);
  if (others.length === 0) return null;
  const b0 = bearing(cur);
  const sorted = others.map((t) => ({ t, b: bearing(t) })).sort((a, c) => a.b - c.b || a.t.id - c.t.id);
  if (dir > 0) return (sorted.find((x) => x.b > b0) ?? sorted[0]!).t;
  return ([...sorted].reverse().find((x) => x.b < b0) ?? sorted.at(-1)!).t;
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

/** Closest target within range (and inside the cone when a yaw is given). */
function nearest(targets: readonly Target[], from: Vector3, range: number, yaw?: number, minDot = -1): Target | null {
  let pick: Target | null = null;
  let bestDist = Infinity;
  for (const t of targets) {
    const c = cone(t, from, yaw ?? 0, range, yaw === undefined ? -1 : minDot);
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
