/**
 * Trigger Surge as data (decision round 5b: DT classic). Activation, drain and the glowing look are
 * phase 4; the sandbox fills the meter now. Each style may later bring its own SurgeDef (ideas.md #7).
 */
export interface SurgeDef {
  id: string;
  name: string;
  /** Outgoing damage multiplier. */
  damageMul: number;
  /** Attack animation speed multiplier (move frames play this much faster). */
  attackSpeed: number;
  /** HP regained per second while active. */
  regenPerSec: number;
  /** Hits with this reaction weight or lighter do not interrupt the player. */
  superArmor: "none" | "light";
  /** Meter drained per second while active (meter max = SURGE_MAX). */
  drainPerSec: number;
  /** Meter needed to activate. */
  minToActivate: number;
}

export const SURGE_DT_CLASSIC: SurgeDef = {
  id: "dtClassic",
  name: "Trigger Surge",
  damageMul: 1.4,
  attackSpeed: 1.15,
  regenPerSec: 2,
  superArmor: "light",
  drainPerSec: 9,
  minToActivate: 30,
};

export const SURGE_MAX = 100;

/**
 * Meter per point of damage dealt, before the style-rank multiplier. 0.15 -> 0.182 with the style drain and its
 * variety gates (playtest 2 #2 and its reviews): ranks sit lower now, so the base rate rose x1.21 to keep a
 * typical fight's Surge gain the same as under the old rules (mean of the varied-play style bots,
 * `npm run style-table`: 1178 / min before and after); mashing fills it slower.
 */
export const SURGE_PER_DAMAGE = 0.182;

/** Decision: higher style rank fills the Surge faster. Index = style rank (0 = no rank). */
export const SURGE_RANK_MUL = [1, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5] as const;

export function surgeGain(damage: number, styleRank: number): number {
  const mul = SURGE_RANK_MUL[Math.max(0, Math.min(SURGE_RANK_MUL.length - 1, styleRank))]!;
  return damage * SURGE_PER_DAMAGE * mul;
}

export class SurgeMeter {
  value = 0;
  active = false;

  constructor(readonly def: SurgeDef = SURGE_DT_CLASSIC) {}

  /** Meter from a landed hit (not while the surge itself is running). */
  onHit(damage: number, styleRank: number): number {
    if (this.active || damage <= 0) return 0;
    const g = surgeGain(damage, styleRank);
    this.value = Math.min(SURGE_MAX, this.value + g);
    return g;
  }

  /** Enough meter to trigger (3 of the 10 bars for DT classic). */
  get canActivate(): boolean {
    return !this.active && this.value >= this.def.minToActivate;
  }

  /** Flat meter cost (round 9: burst escape, 1 bar). Spends and returns true, or refuses and returns false. */
  spend(amount: number): boolean {
    if (this.value < amount) return false;
    this.value -= amount;
    return true;
  }

  /** 0..10 bars for the HUD. */
  get bars(): number {
    return (this.value / SURGE_MAX) * 10;
  }

  activate(): boolean {
    if (!this.canActivate) return false;
    this.active = true;
    return true;
  }

  deactivate(): void {
    this.active = false;
  }

  /** One step of drain while active; returns true when the meter ran dry this step (surge ends). */
  drain(dt: number): boolean {
    if (!this.active) return false;
    this.value = Math.max(0, this.value - this.def.drainPerSec * dt);
    if (this.value > 0) return false;
    this.active = false;
    return true;
  }

  /** Light hits (flinch weight) do not interrupt the hero while active. */
  armors(reaction: string): boolean {
    return this.active && this.def.superArmor === "light" && reaction !== "knockback" && reaction !== "launch" && reaction !== "slam";
  }

  reset(): void {
    this.value = 0;
    this.active = false;
  }
}
