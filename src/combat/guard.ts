import type { HitDef, Vec3 } from "./types";

/**
 * Guard + perfect guard (decisions 4a / 5b). One rule for the hero and for guarding enemies (shield brute):
 * a raised guard stops hits from the front; raised within the last `perfectWindow` frames it is a perfect
 * guard (the attacker is staggered); guard-breaking hits smash a plain guard. No guard meter: the only
 * ways through a guard are flanking, guard-breaking hits and launchers.
 */
export const GUARD = {
  /** Guard raised this many frames or fewer before the hit lands = perfect (9 frames = 150 ms). */
  perfectWindow: 9,
  /** Re-raising the guard sooner than this after dropping it gives a plain guard (no mashing into perfects). */
  rearm: 20,
  /** Half-angle of the guarded front (degrees); hits from further round are flank hits. */
  frontHalf: 75,
  /** Chip damage on a plain block, as a fraction of the hit's damage (0 = none). */
  chip: 0,
  /** A blocked hit slides the guarding hero back by this fraction of its push (braked by HERO.guardBrake). */
  blockPush: 1,
  /** Attacker stagger after a perfect guard (frames); the Counter reaction (phase 4) lives in this window. */
  stagger: 70,
  /** Hero stun after a guard break (frames). */
  breakStun: 45,
  /** Shield brute: frames the shield stays down after a guard break or a stagger. */
  shieldDown: 150,
} as const;

export type GuardOutcome = "none" | "block" | "perfect" | "break";

export interface GuardInput {
  /** Guard raised right now. */
  up: boolean;
  /** Frames since it went up (0 = raised this step). */
  held: number;
  /** A perfect guard is possible (the hero after a proper re-arm; never for enemies). */
  canPerfect: boolean;
}

/** Is `source` inside the defender's guarded front (horizontal angle)? A source on top of the defender counts as frontal. */
export function isFrontal(defPos: Vec3, defYaw: number, source: Vec3, halfDeg: number = GUARD.frontHalf): boolean {
  const dx = source.x - defPos.x;
  const dz = source.z - defPos.z;
  const l = Math.hypot(dx, dz);
  if (l < 1e-4) return true;
  const dot = (dx * Math.sin(defYaw) + dz * Math.cos(defYaw)) / l;
  return dot >= Math.cos((halfDeg * Math.PI) / 180) - 1e-9;
}

/**
 * Guard verdict for one hit. Priority: no guard / flank -> "none"; perfect timing -> "perfect" (beats
 * guard breakers too, like DMC's Royal Guard just-block); guard breakers and launchers (they lift from
 * under a shield) -> "break"; otherwise "block".
 */
export function resolveGuard(g: GuardInput, def: HitDef, defPos: Vec3, defYaw: number, source: Vec3): GuardOutcome {
  if (!g.up || !isFrontal(defPos, defYaw, source)) return "none";
  if (g.canPerfect && g.held < GUARD.perfectWindow) return "perfect";
  if (def.breaksGuard || def.reaction === "launch") return "break";
  return "block";
}

/** Chip damage a plain block lets through. */
export function chipDamage(def: HitDef): number {
  return Math.round(def.damage * GUARD.chip);
}
