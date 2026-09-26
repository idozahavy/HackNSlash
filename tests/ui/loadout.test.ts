import { describe, expect, it } from "vitest";
import { AbilitySet } from "../../src/combat/abilities";
import { MAGIC_IDS, validateLoadout, type MagicId } from "../../src/combat/decks";
import { assignSpell, cycleSpell, equipMessage, spareSpells } from "../../src/ui/menus/loadout";

const DECK: MagicId[] = ["fire", "ice", "thunder", "heal"];

describe("magic deck loadout", () => {
  it("replaces a slot with a spare spell and names what left", () => {
    const c = assignSpell(DECK, 3, "gravity");
    expect(c.loadout).toEqual(["fire", "ice", "thunder", "gravity"]);
    expect(c.message).toMatch(/Gravity.*slot 4.*Cure|Gravity.*slot 4/);
    expect(spareSpells(c.loadout)).toEqual(["heal"]);
  });

  it("swaps when the spell already sits in another slot, so the deck stays valid", () => {
    const c = assignSpell(DECK, 0, "thunder");
    expect(c.loadout).toEqual(["thunder", "ice", "fire", "heal"]);
    expect(c.message).toMatch(/slot 1.*slot 3/);
    expect(validateLoadout(c.loadout).ok).toBe(true);
  });

  it("cycling every slot through every spell never breaks the deck", () => {
    let deck = [...DECK];
    for (let n = 0; n < 40; n++) {
      deck = cycleSpell(deck, n % 4, n % 3 === 0 ? -1 : 1).loadout;
      expect(validateLoadout(deck).ok).toBe(true);
      expect(new Set(deck).size).toBe(4);
      expect(deck.every((id) => MAGIC_IDS.includes(id))).toBe(true);
    }
    expect(assignSpell(DECK, 2, "thunder").message).toBe("");
  });
});

describe("ability messages", () => {
  it("explains an over-budget equip and stays quiet on success", () => {
    const set = new AbilitySet(2);
    const r = set.equip("explosion");
    expect(r.ok).toBe(false);
    expect(equipMessage("explosion", r, set.view)).toBe("Not enough AP: Explosion needs 3, 2 left. Unequip another ability first.");
    const ok = new AbilitySet(10);
    expect(equipMessage("explosion", ok.equip("explosion"), ok.view)).toBe("");
    expect(ok.view.ap).toBe(3);
    expect(equipMessage("explosion", ok.equip("explosion"), ok.view)).toMatch(/already equipped/);
  });
});
