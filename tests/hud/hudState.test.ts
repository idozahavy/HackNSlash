import { describe, expect, it } from "vitest";
import { freshDeckView } from "../../src/combat/decks";
import type { GameEvent } from "../../src/combat/events";
import { Readout } from "../../src/combat/readout";
import { REACTIONS } from "../../src/combat/reactions";
import { freshFighterView, type HitReaction } from "../../src/combat/types";
import { buildHudState, createHudState, READOUT_MOVE_ROWS, reactionVerb, type HudContext, type HudSource, type HudTarget } from "../../src/hud/hudState";
import { HUD_PRESETS, hudPreset, isHudPreset } from "../../src/hud/presets";

function target(id: number, over: Partial<HudTarget> & { lastHit?: number; reaction?: HitReaction | null } = {}): HudTarget {
  return { id, kind: "dummy", alive: true, hp: 300, hpMax: 300, hurt: { lastHitFrame: over.lastHit ?? -1, reaction: over.reaction ?? null }, ...over };
}

function source(over: Partial<{ targets: HudTarget[]; lock: number | null; armed: boolean; hp: number; hpMax: number; readout: Readout; surge: HudSource["surge"]; reaction: string | null }> = {}): HudSource {
  const targets = over.targets ?? [target(1), target(2), target(3)];
  const lockId = over.lock ?? null;
  return {
    frame: 100,
    player: { hp: over.hp ?? 100, hpMax: over.hpMax ?? 100, mp: { value: 30, max: 100 }, deck: freshDeckView(), combat: freshFighterView(), guns: { view: { gun: "pistols", charge: 0, level: 0 } } },
    targets,
    lock: { target: lockId === null ? null : { id: lockId }, armed: over.armed ?? lockId !== null },
    style: { rank: 0, progress: 0 },
    surge: over.surge ?? { bars: 0, active: false, canActivate: false },
    readout: over.readout ?? new Readout(),
    reaction: { command: over.reaction ?? null, target: null },
  };
}

const ctx = (events: GameEvent[] = []): HudContext => ({ area: "plaza", layout: "stack", events });

describe("buildHudState: enemy bar", () => {
  it("follows the lock target first", () => {
    const s = buildHudState(source({ targets: [target(1, { lastHit: 90 }), target(2)], lock: 2 }), ctx());
    expect(s.enemyShow).toBe(true);
    expect(s.enemyId).toBe(2);
    expect(s.enemyLocked).toBe(true);
    expect(s.enemyName).toBe("Training Dummy");
  });

  it("else the last enemy hit while it lives, else nothing", () => {
    const s = buildHudState(source({ targets: [target(1, { lastHit: 40 }), target(2, { lastHit: 90, kind: "brute", reaction: "stagger" }), target(3)] }), ctx());
    expect(s.enemyId).toBe(2);
    expect(s.enemyLocked).toBe(false);
    expect(s.enemyName).toBe("Shield Brute");
    expect(s.enemyTag).toBe("Stagger");
    const dead = buildHudState(source({ targets: [target(1, { lastHit: 90, alive: false })] }), ctx());
    expect(dead.enemyShow).toBe(false);
    expect(buildHudState(source(), ctx()).enemyShow).toBe(false);
  });

  it("lock armed with no target (the fight is over): no enemy bar, the armed line instead; beside an unlocked enemy, armed too", () => {
    const empty = buildHudState(source({ targets: [target(1, { alive: false })], armed: true }), ctx());
    expect(empty.enemyShow).toBe(false);
    expect(empty.lockArmed).toBe(true);
    const lastHit = buildHudState(source({ targets: [target(1, { lastHit: 90 })], armed: true }), ctx());
    expect([lastHit.enemyShow, lastHit.enemyLocked, lastHit.lockArmed]).toEqual([true, false, true]);
    expect(buildHudState(source(), ctx()).lockArmed).toBe(false);
    expect(hudPreset("lock-armed", "plaza", "stack")).toMatchObject({ enemyShow: false, lockArmed: true });
  });

  it("hides a dead lock target and clamps bad numbers", () => {
    expect(buildHudState(source({ targets: [target(1, { alive: false })], lock: 1 }), ctx()).enemyShow).toBe(false);
    const s = buildHudState(source({ targets: [target(1, { hp: Number.NaN, hpMax: 0 })], lock: 1, hp: -5, hpMax: Number.NaN }), ctx());
    expect(s.enemyHp).toBe(0);
    expect(s.enemyHpMax).toBe(1);
    expect(s.hp).toBe(0);
    expect(s.hpMax).toBe(1);
  });
});

describe("buildHudState: low-HP warning", () => {
  it("is on under 25% HP and off at 25%, while knocked out, and in presets above it", () => {
    expect(buildHudState(source({ hp: 24, hpMax: 100 }), ctx()).lowHp).toBe(true);
    expect(buildHudState(source({ hp: 25, hpMax: 100 }), ctx()).lowHp).toBe(false);
    const ko = source({ hp: 0, hpMax: 100 });
    (ko.player as { ko?: boolean }).ko = true;
    expect(buildHudState(ko, ctx()).lowHp).toBe(false);
    expect(hudPreset("low-hp", "eclipse", "stack").lowHp).toBe(true);
    expect(hudPreset("full", "eclipse", "stack").lowHp).toBe(false);
  });
});

describe("buildHudState: decks, surge, reaction", () => {
  it("maps a castFail to its deck and slot and bumps the serial once per event", () => {
    const out = createHudState();
    const fail = (slot: string, reason: "mp" | "empty"): GameEvent => ({ type: "castFail", reason, slot });
    buildHudState(source(), ctx([fail("thunder", "mp")]), out);
    expect(out.deniedSerial).toBe(1);
    expect([out.deniedDeck, out.deniedSlot, out.deniedReason]).toEqual(["magic", 2, "mp"]);
    buildHudState(source(), ctx([fail("elixir", "empty"), fail("nope", "empty")]), out);
    expect(out.deniedSerial).toBe(2);
    expect([out.deniedDeck, out.deniedSlot, out.deniedReason]).toEqual(["items", 2, "empty"]);
    buildHudState(source(), ctx(), out);
    expect(out.deniedSerial).toBe(2);
  });

  it("round 11: an empty magic slot's castFail (id \"\") flashes the slot it names by index; a stunned burst flashes nothing", () => {
    const out = createHudState();
    buildHudState(source(), ctx([{ type: "castFail", reason: "empty", slot: "", deck: "magic", index: 3 }]), out);
    expect(out.deniedSerial).toBe(1);
    expect([out.deniedDeck, out.deniedSlot, out.deniedReason]).toEqual(["magic", 3, "empty"]);
    buildHudState(source(), ctx([{ type: "castFail", reason: "stunned", slot: "burst" }]), out);
    expect(out.deniedSerial).toBe(1);
  });

  it("reads costs, counts, usability and the casting slot", () => {
    const src = source();
    src.player.deck.open = "magic";
    src.player.deck.magic[3]!.usable = false;
    (src.player.combat as { move: unknown }).move = { id: "magic.ice" };
    const s = buildHudState(src, ctx());
    expect(s.magic.open).toBe(true);
    expect(s.items.open).toBe(false);
    expect(s.magic.slots.map((x) => x.casting)).toEqual([false, true, false, false]);
    expect(s.magic.slots[3]!.usable).toBe(false);
    expect(s.magic.slots[0]!.value).toBe(src.player.deck.magic[0]!.cost);
    expect(s.items.slots[0]!.value).toBe(src.player.deck.items[0]!.count);
  });

  it("surge: surging > ready > charging", () => {
    expect(buildHudState(source({ surge: { bars: 2, active: false, canActivate: false } }), ctx()).surge).toBe("charging");
    expect(buildHudState(source({ surge: { bars: 3, active: false, canActivate: true } }), ctx()).surge).toBe("ready");
    const on = buildHudState(source({ surge: { bars: 12, active: true, canActivate: false } }), ctx());
    expect(on.surge).toBe("surging");
    expect(on.surgeBars).toBe(10);
  });

  it("names the reaction command on E", () => {
    expect(buildHudState(source({ reaction: "shieldCrash" }), ctx()).reaction).toBe(REACTIONS.shieldCrash.name);
    expect(reactionVerb(null)).toBe("");
    expect(reactionVerb("mystery")).toBe("mystery");
  });
});

describe("buildHudState: readout and combo rows", () => {
  it("is empty before the first hit", () => {
    const s = buildHudState(source(), ctx());
    expect(s.readout.empty).toBe(true);
    expect(s.comboShow).toBe(false);
  });

  it("keeps the top earners by style points, sums every move's points, hides combo rows once the combo ends", () => {
    const r = new Readout();
    const moves = ["A", "B", "C", "D", "E", "F"];
    const pts = [12, 30, 5, 30, 18, 1];
    moves.forEach((m, i) => r.onHit(10 + i, 20, m, pts[i]!));
    r.step(20);
    const out = createHudState();
    const slots = out.magic.slots;
    const s = buildHudState(source({ readout: r }), ctx(), out);
    expect(s).toBe(out);
    expect(s.magic.slots).toBe(slots);
    expect(s.readout.moveCount).toBe(READOUT_MOVE_ROWS);
    // highest first; the tie at 30 goes to the later move (D before B)
    expect(s.readout.moves.slice(0, s.readout.moveCount).map((m) => [m.name, m.points])).toEqual([["D", 30], ["B", 30], ["E", 18]]);
    expect(s.readout.lastMove).toBe("F");
    expect(s.comboPoints).toBe(12 + 30 + 5 + 30 + 18 + 1);
    expect(s.comboShow).toBe(true);
    r.step(15 + 200);
    expect(buildHudState(source({ readout: r }), ctx(), out).comboShow).toBe(false);
    expect(out.readout.empty).toBe(false); // the readout keeps the last combo readable
  });
});

describe("hud presets", () => {
  it("every preset builds a consistent state; unknown names are rejected", () => {
    for (const p of HUD_PRESETS) {
      const s = hudPreset(p, "golden", "stack");
      expect(s.area).toBe("golden");
      expect(s.hp).toBeLessThanOrEqual(s.hpMax);
      expect(s.magic.slots).toHaveLength(4);
      expect(s.readout.moveCount).toBeLessThanOrEqual(READOUT_MOVE_ROWS);
    }
    expect(hudPreset("cells", "plaza", "stack").layout).toBe("cells");
    expect(isHudPreset("full")).toBe(true);
    expect(isHudPreset("live")).toBe(false);
    expect(isHudPreset({})).toBe(false);
  });
});
