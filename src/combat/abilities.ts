import type { AbilitiesView, MoveDef } from "./types";

/**
 * Abilities (decision round 8: KH ability list with AP cost). Each ability costs AP from a budget; the
 * pause menu's Abilities tab equips them (progression hook for later). Pure data + validation; the sim
 * reads `has(id)` where an ability changes behaviour.
 */

export type AbilityId = "explosion";

export interface AbilityDef {
  id: AbilityId;
  name: string;
  /** AP cost while equipped. */
  ap: number;
  description: string;
}

export const ABILITIES: Record<AbilityId, AbilityDef> = {
  explosion: {
    id: "explosion", name: "Explosion", ap: 3,
    description: "The last hit of the ground combo (blade or gauntlets) becomes a spinning magic burst that hits everything around you. No MP.",
  },
};

export const ABILITY_IDS: readonly AbilityId[] = ["explosion"];

/** AP budget in the sandbox. */
export const AP_BUDGET = 10;

export function isAbilityId(v: unknown): v is AbilityId {
  return typeof v === "string" && (ABILITY_IDS as readonly string[]).includes(v);
}

export type EquipResult = { ok: true } | { ok: false; reason: "unknown" | "equipped" | "ap" | "notEquipped" };

/** Equipped abilities against the AP budget. `view` is the object the HUD / menus read. */
export class AbilitySet {
  readonly view: AbilitiesView;

  constructor(apMax: number = AP_BUDGET) {
    this.view = { ap: 0, apMax, equipped: [] };
  }

  has(id: AbilityId): boolean {
    return this.view.equipped.includes(id);
  }

  equip(id: unknown): EquipResult {
    if (!isAbilityId(id)) return { ok: false, reason: "unknown" };
    if (this.has(id)) return { ok: false, reason: "equipped" };
    if (this.view.ap + ABILITIES[id].ap > this.view.apMax) return { ok: false, reason: "ap" };
    this.view.equipped.push(id);
    this.view.ap += ABILITIES[id].ap;
    return { ok: true };
  }

  unequip(id: unknown): EquipResult {
    if (!isAbilityId(id)) return { ok: false, reason: "unknown" };
    const i = this.view.equipped.indexOf(id);
    if (i < 0) return { ok: false, reason: "notEquipped" };
    this.view.equipped.splice(i, 1);
    this.view.ap -= ABILITIES[id].ap;
    return { ok: true };
  }

  clear(): void {
    this.view.equipped.length = 0;
    this.view.ap = 0;
  }
}

/**
 * Explosion: replaces the ground-string finisher (blade.s4 / gauntlets.j6) while equipped. A spinning
 * magic burst: everything within ~4.5 m is knocked away, big style, no MP.
 */
export const EXPLOSION_MOVE: MoveDef = {
  id: "ability.explosion", name: "Explosion", weapon: "blade", anim: "ability.explosion", air: false, frames: 50, cancelFrom: 38,
  hits: [{
    from: 12, to: 18, shape: { kind: "arc", rMin: 0, rMax: 4.5, a0: -180, a1: 180, y0: -0.5, y1: 3 }, damage: 30,
    reaction: "knockback", push: { back: 9, up: 5 }, stun: 40, style: 45, heavy: true,
  }],
};
