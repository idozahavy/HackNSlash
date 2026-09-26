import { describe, expect, it } from "vitest";
import { ABILITIES, AbilitySet, AP_BUDGET, EXPLOSION_MOVE } from "../../src/combat/abilities";
import { freshDeckView, ItemBag, MAGIC_IDS, MpMeter, SPELL_PROJECTILES, SPELLS, validateLoadout, writeDeckView } from "../../src/combat/decks";
import { StickFlick } from "../../src/input/gamepad";
import { DEFAULT_BINDINGS, PAD, PAD_BINDINGS, WHEEL_BINDINGS } from "../../src/input/bindings";
import { WheelNotches } from "../../src/input/keyboardMouse";

describe("abilities with AP (round 8)", () => {
  it("Explosion costs 3 AP from a budget of 10; equip / unequip validate id, duplicates and the budget", () => {
    expect(ABILITIES.explosion).toMatchObject({ id: "explosion", name: "Explosion", ap: 3 });
    expect(AP_BUDGET).toBe(10);
    const a = new AbilitySet();
    expect(a.view).toEqual({ ap: 0, apMax: 10, equipped: [] });
    expect(a.equip("explosion")).toEqual({ ok: true });
    expect(a.view).toEqual({ ap: 3, apMax: 10, equipped: ["explosion"] });
    expect(a.has("explosion")).toBe(true);
    expect(a.equip("explosion")).toEqual({ ok: false, reason: "equipped" });
    expect(a.equip("fireball")).toEqual({ ok: false, reason: "unknown" });
    expect(a.equip(42)).toEqual({ ok: false, reason: "unknown" });
    expect(a.unequip("explosion")).toEqual({ ok: true });
    expect(a.view).toEqual({ ap: 0, apMax: 10, equipped: [] });
    expect(a.unequip("explosion")).toEqual({ ok: false, reason: "notEquipped" });
    const poor = new AbilitySet(2);
    expect(poor.equip("explosion")).toEqual({ ok: false, reason: "ap" });
  });

  it("the Explosion move: a 360 degree magic burst of ~4.5 m, knockback, big style, no MP", () => {
    const h = EXPLOSION_MOVE.hits[0]!;
    expect(EXPLOSION_MOVE).toMatchObject({ id: "ability.explosion", anim: "ability.explosion" });
    expect(h.shape).toMatchObject({ kind: "arc", rMax: 4.5, a0: -180, a1: 180 });
    expect(h).toMatchObject({ reaction: "knockback", heavy: true });
    expect(h.style).toBeGreaterThanOrEqual(40);
  });
});

describe("Gravity and the spell loadout (round 8)", () => {
  it("five spells; Gravity costs 20 MP and drops a 3 m dome dealing 30% of current HP (min 5)", () => {
    expect(MAGIC_IDS).toEqual(["fire", "ice", "thunder", "heal", "gravity"]);
    expect(SPELLS.gravity).toMatchObject({ cost: 20, move: { id: "magic.gravity", anim: "magic.gravity", spawn: { kind: "gravity" } } });
    const dome = SPELL_PROJECTILES.find((p) => p.kind === "gravity")!;
    expect(dome).toMatchObject({ radius: 3, speed: 0, pierce: true, hit: { hpPercent: 0.3, damage: 5, drag: true, reaction: "stagger" } });
  });

  it("loadout validation: exactly 4, unique, known spells", () => {
    expect(validateLoadout(["fire", "ice", "thunder", "gravity"])).toEqual({ ok: true, loadout: ["fire", "ice", "thunder", "gravity"] });
    expect(validateLoadout(["fire", "ice", "thunder"]).ok).toBe(false);
    expect(validateLoadout(["fire", "fire", "thunder", "heal"]).ok).toBe(false);
    expect(validateLoadout(["fire", "ice", "thunder", "meteor"]).ok).toBe(false);
    expect(validateLoadout("fire").ok).toBe(false);
  });

  it("the deck view follows the loadout (names, costs, usable)", () => {
    const v = freshDeckView();
    const mp = new MpMeter();
    mp.value = 19;
    writeDeckView(v, "magic", mp, new ItemBag(), ["gravity", "heal", "fire", "ice"]);
    expect(v.magic.map((s) => [s.id, s.name, s.cost, s.usable])).toEqual([["gravity", "Gravity", 20, false], ["heal", "Cure", 40, false], ["fire", "Fire", 12, true], ["ice", "Blizzard", 14, true]]);
  });
});

describe("lock switching and Rush input (round 8)", () => {
  it("bindings: Rush on X and the left stick click (Surge keeps D-pad up only); wheel down / up = lockNext / lockPrev", () => {
    expect(DEFAULT_BINDINGS.rush).toEqual([{ kind: "key", code: "KeyX" }]);
    expect(PAD_BINDINGS.rush).toEqual([PAD.L3]);
    expect(PAD_BINDINGS.surge).toEqual([PAD.UP]);
    expect(WHEEL_BINDINGS).toEqual({ lockNext: 1, lockPrev: -1 });
    const used = Object.values(DEFAULT_BINDINGS).flat().filter((b) => b.kind === "key").map((b) => (b.kind === "key" ? b.code : ""));
    expect(used.filter((c) => c === "KeyX")).toHaveLength(1);
  });

  it("wheel notches: a mouse click (~100 px) is one notch; trackpad deltas add up; direction change and idle reset", () => {
    const w = new WheelNotches();
    expect(w.add(100, 0, 0)).toBe(1);
    expect(w.add(-120, 0, 10)).toBe(-1);
    expect([w.add(20, 0, 100), w.add(20, 0, 110), w.add(20, 0, 120)]).toEqual([0, 0, 1]);
    expect([w.add(30, 0, 200), w.add(-30, 0, 210), w.add(-30, 0, 220)]).toEqual([0, 0, -1]); // flipped direction starts over
    expect([w.add(30, 0, 300), w.add(30, 0, 800)]).toEqual([0, 0]); // a pause forgets the partial scroll
    expect(w.add(3, 1, 900)).toBe(1); // 3 lines
    expect(w.add(0, 0, 1000)).toBe(0);
    expect(w.add(Number.NaN, 0, 1100)).toBe(0);
  });

  it("right-stick flick fires once per push past 0.75 and re-arms under 0.3", () => {
    const f = new StickFlick();
    expect([0.5, 0.8, 0.9, 0.6, 0.4, 0.2, 0.9].map((x) => f.step(x))).toEqual([0, 1, 0, 0, 0, 0, 1]);
    expect([0, -0.8].map((x) => f.step(x))).toEqual([0, -1]);
  });
});
