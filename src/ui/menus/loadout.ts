/**
 * Abilities tab logic (decision round 8; picker rework round 9), no DOM: which spell sits in which
 * magic-deck slot, and the one-line messages the tab shows. Round 9 (user specified, playtest 1): a
 * slot's popup lists only the spells not already in the deck, plus "None" (an empty slot is allowed);
 * picking one replaces just that slot, so the other three never move.
 */
import { ABILITIES, isAbilityId } from "../../combat/abilities";
import { MAGIC_IDS, SPELLS, type LoadoutSlot, type MagicId } from "../../combat/decks";

export interface SpellChange {
  loadout: LoadoutSlot[];
  /** What the tab says about the change ("" when nothing changed). */
  message: string;
}

/** Puts `spell` (or null for "None") into `slot` (0-3). The other slots are never touched. */
export function setSlot(loadout: readonly LoadoutSlot[], slot: number, spell: LoadoutSlot): SpellChange {
  const next = [...loadout];
  const old = next[slot] ?? null;
  if (old === spell) return { loadout: next, message: "" };
  next[slot] = spell;
  const message = spell ? `${SPELLS[spell].name} is in slot ${slot + 1}.` : `Slot ${slot + 1} is empty.`;
  return { loadout: next, message };
}

/** Spells not already in the deck: the picker's list (plus "None", offered separately). */
export function spareSpells(loadout: readonly LoadoutSlot[]): MagicId[] {
  return MAGIC_IDS.filter((id) => !loadout.includes(id));
}

export type EquipOutcome = { ok: true } | { ok: false; reason: string };

/** The line the tab shows after an equip / unequip attempt ("" when it simply worked). */
export function equipMessage(id: string, r: EquipOutcome, ap: { ap: number; apMax: number }): string {
  if (r.ok) return "";
  const name = isAbilityId(id) ? ABILITIES[id].name : id;
  const cost = isAbilityId(id) ? ABILITIES[id].ap : 0;
  switch (r.reason) {
    case "ap": return `Not enough AP: ${name} needs ${cost}, ${Math.max(0, ap.apMax - ap.ap)} left. Unequip another ability first.`;
    case "equipped": return `${name} is already equipped.`;
    case "notEquipped": return `${name} is not equipped.`;
    default: return `Unknown ability "${name}".`;
  }
}
