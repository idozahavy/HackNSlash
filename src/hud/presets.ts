/**
 * Fixed HUD states for captures and reviews (`__game.hudDemo(name)`), modelled on the states of
 * design/references/chosen.html. Deck names, costs and counts come from the sim's deck data.
 */
import { ITEM_SLOTS, ITEMS, MAGIC_SLOTS, SPELLS, type LoadoutSlot } from "../combat/decks";
import { REACTIONS } from "../combat/reactions";
import { STYLE_RANKS } from "../combat/style";
import { SURGE_RANK_MUL } from "../combat/surge";
import type { Area } from "../ui/area";
import { createHudState, LOW_HP, type HealthLayout, type HudDeck, type HudState } from "./hudState";

export const HUD_PRESETS = ["full", "cells", "deck-magic", "deck-magic-empty", "deck-items", "reaction", "low-hp", "sss", "empty", "error", "lock-armed"] as const;
export type HudPreset = (typeof HUD_PRESETS)[number];

let deniedSerial = 1_000_000;

export function isHudPreset(v: unknown): v is HudPreset {
  return (HUD_PRESETS as readonly unknown[]).includes(v);
}

/** `loadout` defaults to the default deck (round 9: a slot can be null, shown empty like an out-of-items slot). */
function fillMagic(d: HudDeck, mp: number, open: boolean, casting = "", loadout: readonly LoadoutSlot[] = MAGIC_SLOTS): void {
  d.open = open;
  loadout.forEach((id, i) => {
    const s = d.slots[i]!;
    if (!id) {
      Object.assign(s, { id: "", name: "", value: 0, usable: false, empty: true, casting: false });
      return;
    }
    const sp = SPELLS[id];
    Object.assign(s, { id, name: sp.name, value: sp.cost, usable: mp >= sp.cost, empty: false, casting: id === casting });
  });
}

function fillItems(d: HudDeck, counts: readonly number[], open: boolean): void {
  d.open = open;
  ITEM_SLOTS.forEach((id, i) => {
    const s = d.slots[i]!;
    const n = counts[i] ?? ITEMS[id].start;
    Object.assign(s, { id, name: ITEMS[id].name, value: n, usable: n > 0, empty: false, casting: false });
  });
}

function setRank(s: HudState, rank: number, progress: number): void {
  const r = STYLE_RANKS[rank]!;
  s.rank = rank;
  s.rankLetter = r.letter;
  s.rankWord = r.word;
  s.rankProgress = progress;
  s.readout.rankLetter = r.letter;
  s.readout.surgeRate = SURGE_RANK_MUL[rank]!;
}

function setMoves(s: HudState, rows: [string, number, number][]): void {
  const ro = s.readout;
  const top = [...rows].reverse().sort((a, b) => b[1] - a[1]).slice(0, ro.moves.length);
  ro.moveCount = top.length;
  top.forEach(([name, points, hits], i) => Object.assign(ro.moves[i]!, { name, points, hits }));
  ro.lastMove = rows.at(-1)?.[0] ?? "";
  s.comboPoints = rows.reduce((a, r) => a + r[1], 0);
}

/** The reference state: locked on a staggered dummy mid-combo, Surge ready, magic deck held. */
function full(area: Area, layout: HealthLayout): HudState {
  const s = createHudState();
  Object.assign(s, {
    area, layout, hp: 62, hpMax: 100, hpTrail: 0.84, mp: 34, mpMax: 100, surgeBars: 6, surge: "ready",
    comboShow: true, comboHits: 27, comboDamage: 3412,
    enemyShow: true, enemyId: 1, enemyName: "Training Dummy", enemyHp: 192, enemyHpMax: 300, enemyLocked: true, lockArmed: true, enemyTag: "Stagger", enemyTrail: 0.71,
    weapon: "blade", nextWeapon: "gauntlets", reaction: REACTIONS.counter.name,
  });
  setRank(s, 4, 0.58);
  Object.assign(s.readout, { empty: false, hits: 27, comboDamage: 3412, lastHit: 186, dps: 412.6 });
  setMoves(s, [["Rising Slash", 64, 4], ["Crescent Sweep", 88, 6], ["Blade Throw", 41, 5], ["Sunset Cleave", 48, 3]]);
  fillMagic(s.magic, s.mp, true);
  fillItems(s.items, [5, 3, 1, 0], false);
  return s;
}

/** Builds a named preset. `area` and `layout` come from the running game unless the preset fixes them. */
export function hudPreset(name: HudPreset, area: Area, layout: HealthLayout): HudState {
  const s = build(name, area, layout);
  s.lowHp = s.hp / s.hpMax < LOW_HP;
  return s;
}

function build(name: HudPreset, area: Area, layout: HealthLayout): HudState {
  const s = full(area, layout);
  switch (name) {
    case "full":
      break;
    case "cells":
      s.layout = "cells";
      s.magic.open = false;
      s.reaction = "";
      break;
    case "deck-magic":
      s.reaction = "";
      s.enemyShow = false;
      fillMagic(s.magic, s.mp, true, "fire");
      break;
    case "deck-magic-empty":
      s.reaction = "";
      s.enemyShow = false;
      fillMagic(s.magic, s.mp, true, "", ["fire", null, "thunder", "heal"]);
      break;
    case "deck-items":
      s.reaction = "";
      s.magic.open = false;
      fillItems(s.items, [5, 3, 0, 2], true);
      break;
    case "reaction":
      s.magic.open = false;
      s.reaction = REACTIONS.shieldCrash.name;
      Object.assign(s, { enemyName: "Shield Brute", enemyId: 7, enemyHp: 410, enemyHpMax: 600, enemyTrail: 0.74, enemyTag: "Stagger" });
      break;
    case "low-hp":
      Object.assign(s, { hp: 14, hpTrail: 0.4, mp: 0, surgeBars: 1.4, surge: "charging", reaction: "", comboShow: false, enemyTag: "" });
      setRank(s, 1, 0.3);
      s.magic.open = false;
      fillMagic(s.magic, 0, false);
      fillItems(s.items, [0, 0, 1, 0], false);
      break;
    case "sss":
      Object.assign(s, {
        hp: 96, hpTrail: 0.99, mp: 100, surgeBars: 10, surge: "surging", comboHits: 108, comboDamage: 12480, reaction: REACTIONS.finisher.name,
        enemyName: "Obsidian Cathedral Warden of the Eclipse", enemyId: 9, enemyHp: 38, enemyHpMax: 100, enemyTrail: 0.47, enemyTag: "",
        weapon: "gauntlets", nextWeapon: "blade",
      });
      setRank(s, 7, 0.92);
      Object.assign(s.readout, { hits: 108, comboDamage: 12480, lastHit: 1248, dps: 1873.4 });
      setMoves(s, [["Hundred Fists", 214, 40], ["Rising Uppercut", 96, 6], ["Suplex Slam", 180, 2], ["Full-Charge Ground Shockwave", 126, 3]]);
      fillMagic(s.magic, s.mp, false);
      break;
    case "empty": {
      const e = createHudState();
      e.area = area;
      e.layout = layout;
      fillMagic(e.magic, e.mp, false);
      fillItems(e.items, ITEM_SLOTS.map((id) => ITEMS[id].start), false);
      return e;
    }
    case "error":
      // A fresh serial on every call, so the refused-slot flash replays each time the preset is applied.
      Object.assign(s, { mp: 10, reaction: "", deniedSerial: ++deniedSerial, deniedDeck: "magic", deniedSlot: 2, deniedReason: "mp" });
      fillMagic(s.magic, 10, true);
      break;
    case "lock-armed":
      // the fight just ended: lock-on still armed, no target in range (the armed line instead of the enemy bar)
      Object.assign(s, { reaction: "", comboShow: false, enemyShow: false, enemyLocked: false, lockArmed: true });
      s.magic.open = false;
      break;
  }
  return s;
}
