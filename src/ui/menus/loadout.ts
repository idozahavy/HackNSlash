/**
 * Abilities tab logic (decision round 8), no DOM: which spell sits in which magic-deck slot, and the
 * one-line messages the tab shows. The deck always holds 4 different spells: putting a spell that is
 * already in the deck into another slot swaps the two, so the loadout is never invalid.
 */
import { ABILITIES, isAbilityId } from "../../combat/abilities";
import { MAGIC_IDS, SPELLS, type MagicId } from "../../combat/decks";

export interface SpellChange {
  loadout: MagicId[];
  /** What the tab says about the change. */
  message: string;
}

/** Puts `spell` into `slot` (0-3): a swap when it already sits in another slot, else it replaces the old one. */
export function assignSpell(loadout: readonly MagicId[], slot: number, spell: MagicId): SpellChange {
  const next = [...loadout];
  const old = next[slot];
  if (old === undefined || old === spell) return { loadout: next, message: "" };
  const at = next.indexOf(spell);
  next[slot] = spell;
  if (at >= 0) {
    next[at] = old;
    return { loadout: next, message: `${SPELLS[spell].name} moved to slot ${slot + 1}, ${SPELLS[old].name} to slot ${at + 1}.` };
  }
  return { loadout: next, message: `${SPELLS[spell].name} is in slot ${slot + 1}; ${SPELLS[old].name} left the deck.` };
}

/** Left / right on a slot: the previous / next spell in menu order. */
export function cycleSpell(loadout: readonly MagicId[], slot: number, dir: number): SpellChange {
  const cur = loadout[slot];
  if (cur === undefined) return { loadout: [...loadout], message: "" };
  const i = MAGIC_IDS.indexOf(cur);
  const next = MAGIC_IDS[(i + Math.sign(dir) + MAGIC_IDS.length) % MAGIC_IDS.length]!;
  return assignSpell(loadout, slot, next);
}

/** Spells left out of the deck. */
export function spareSpells(loadout: readonly MagicId[]): MagicId[] {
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
