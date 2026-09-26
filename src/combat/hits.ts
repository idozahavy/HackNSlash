import type { HitDef, HitReaction, Vec3 } from "./types";
import { flatDir } from "./vec";

/** What one landed hit does, in world terms. */
export interface HitResult {
  damage: number;
  reaction: HitReaction;
  /** Velocity given to the victim (world space). */
  push: Vec3;
  /** Unit horizontal direction attacker -> victim. */
  dir: Vec3;
  stun: number;
  /** Base style points (the style meter applies the variety penalty). */
  style: number;
  heavy: boolean;
  /** The victim was guarding and the hit did not break the guard (phase 3: guard events, chip, stagger). */
  blocked: boolean;
}

export interface HitMods {
  /** Trigger Surge damage multiplier (phase 4). */
  damageMul?: number;
  /** Victim is guarding and facing the hit (phase 3 fills this in). */
  guarding?: boolean;
}

/** Turns a HitDef into world-space effects. `back` pushes away from the attacker, `up` is vertical. */
export function resolveHit(def: HitDef, from: Vec3, fromYaw: number, victim: Vec3, mods: HitMods = {}): HitResult {
  const dir = flatDir(from, victim, fromYaw);
  const blocked = (mods.guarding ?? false) && !def.breaksGuard;
  return {
    damage: blocked ? 0 : Math.round(def.damage * (mods.damageMul ?? 1)),
    reaction: blocked ? "flinch" : def.reaction,
    push: blocked ? { x: dir.x * def.push.back * 0.5, y: 0, z: dir.z * def.push.back * 0.5 } : { x: dir.x * def.push.back, y: def.push.up, z: dir.z * def.push.back },
    dir,
    stun: blocked ? 0 : def.stun,
    style: blocked ? 0 : def.style,
    heavy: def.heavy ?? false,
    blocked,
  };
}

/**
 * "Already hit" bookkeeping for one move (or one projectile): each HitDef hits a given target once,
 * or again every `every` frames for multi-hits. Keyed by the HitDef's slot in its move.
 */
export class HitTracker {
  /** Keyed by target * SLOTS + slot: a number, so the per-frame hit checks allocate no strings. */
  private readonly last = new Map<number, number>();
  /** Every target this use has hit, any slot (round 9: a splash spares victims the same swing hit directly). */
  private readonly any = new Set<number>();

  reset(): void {
    this.last.clear();
    this.any.clear();
  }

  hasHit(target: number): boolean {
    return this.any.has(target);
  }

  canHit(def: HitDef, slot: number, target: number, now: number): boolean {
    const t = this.last.get(target * SLOTS + slot);
    if (t === undefined) return true;
    return def.every !== undefined && now - t >= def.every;
  }

  record(slot: number, target: number, now: number): void {
    this.last.set(target * SLOTS + slot, now);
    this.any.add(target);
  }
}

/** Slots per target key: hit windows per move (plus the land hit) stay far below this. */
const SLOTS = 64;
