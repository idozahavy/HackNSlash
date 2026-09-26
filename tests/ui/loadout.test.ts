import { describe, expect, it } from "vitest";
import { AbilitySet } from "../../src/combat/abilities";
import { MAGIC_IDS, validateLoadout, type LoadoutSlot } from "../../src/combat/decks";
import { equipMessage, setSlot, spareSpells } from "../../src/ui/menus/loadout";

const DECK: LoadoutSlot[] = ["fire", "ice", "thunder", "heal"];

describe("magic deck loadout (round 9 picker: only the spell in the activated slot ever moves)", () => {
  it("replaces a slot with a spare spell and names what changed; the other slots never move", () => {
    const c = setSlot(DECK, 3, "gravity");
    expect(c.loadout).toEqual(["fire", "ice", "thunder", "gravity"]);
    expect(c.message).toBe("Gravity is in slot 4.");
    expect(spareSpells(c.loadout)).toEqual(["heal", "aero", "magnet"]);
  });

  it("picking None empties the slot and says so", () => {
    const c = setSlot(DECK, 1, null);
    expect(c.loadout).toEqual(["fire", null, "thunder", "heal"]);
    expect(c.message).toBe("Slot 2 is empty.");
    expect(validateLoadout(c.loadout).ok).toBe(true);
  });

  it("picking a spell already in the deck is impossible from the picker (spareSpells excludes it); a direct setSlot call would just duplicate it, so validateLoadout catches that", () => {
    const bad = setSlot(DECK, 0, "thunder").loadout; // thunder already sits in slot 2
    expect(validateLoadout(bad)).toMatchObject({ ok: false });
  });

  it("re-picking the current spell (or None on an already-empty slot) changes nothing", () => {
    expect(setSlot(DECK, 2, "thunder").message).toBe("");
    const empty: LoadoutSlot[] = ["fire", null, "thunder", "heal"];
    expect(setSlot(empty, 1, null).message).toBe("");
  });

  it("spareSpells lists every spell not currently in the deck, in menu order", () => {
    expect(spareSpells(DECK)).toEqual(["gravity", "aero", "magnet"]);
    expect(spareSpells(["fire", null, null, null])).toEqual(MAGIC_IDS.filter((id) => id !== "fire"));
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
