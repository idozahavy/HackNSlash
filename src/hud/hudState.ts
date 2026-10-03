/**
 * What the combat HUD shows, as plain data (design/references/chosen.html, Twilight Stack 1.0.0).
 * `buildHudState` reads the sim (never writes it) into a reusable HudState; `Hud` (hud.ts) renders it.
 * No Babylon or DOM imports, so it runs headless in tests.
 */
import type { CastFailReason, GameEvent } from "../combat/events";
import { GUN_DEFS, GUN_ORDER, GUNS, type GunId } from "../combat/guns";
import { MELEE } from "../combat/movesets";
import type { ReadoutSnapshot } from "../combat/readout";
import { REACTIONS, type ReactionCommand } from "../combat/reactions";
import { STYLE_RANKS } from "../combat/style";
import { SURGE_RANK_MUL } from "../combat/surge";
import type { DeckSlotView, DeckView, FighterView, HitReaction, ReactionView, Weapon } from "../combat/types";
import type { Area } from "../ui/area";

export type HealthLayout = "stack" | "cells";
export type DeckName = "magic" | "items";

/** Moves in the readout's style block: the combo's top earners by style points. */
export const READOUT_MOVE_ROWS = 3;
/** Cells health variant: always 12 cells (scheme keep list), each hpMax / 12. */
export const CELL_COUNT = 12;
/** Surge meter cells. */
export const SURGE_CELLS = 10;
/** Low-HP warning below this fraction of max HP (decisions round 7). */
export const LOW_HP = 0.25;

export interface HudSlot {
  /** Key on the chip (1-4). */
  key: string;
  id: string;
  name: string;
  /** MP cost (magic) or items left (items). */
  value: number;
  /** Enough MP / items left. */
  usable: boolean;
  /** No spell or item in this slot. */
  empty: boolean;
  /** Its cast / use move is running. */
  casting: boolean;
}

export interface HudDeck {
  /** Shown open (slots listed). Magic: unless the items deck is open (decision 2a). Items: while its key is held. */
  open: boolean;
  slots: HudSlot[];
}

export interface HudMoveRow {
  name: string;
  points: number;
  hits: number;
}

export interface HudState {
  area: Area;
  layout: HealthLayout;
  hp: number;
  hpMax: number;
  /** Fixed damage-trail fraction for demos; null = the HUD runs its own trail from HP changes. */
  hpTrail: number | null;
  /** Under LOW_HP and not knocked out: the bar pulses, red edges breathe (and the game plays a heartbeat). */
  lowHp: boolean;
  mp: number;
  mpMax: number;
  /** 0..10 cells (fractional: the next cell fills up). */
  surgeBars: number;
  surge: "charging" | "ready" | "surging";
  /** 0 = no rank yet, 1..7 = D .. SSS. */
  rank: number;
  rankLetter: string;
  rankWord: string;
  /** 0..1 inside the current rank (the decaying rank bar); above 0 while a rank shows. */
  rankProgress: number;
  /** The last rank-up went back into a rank lost under a second ago: a quiet crossfade, not the slam. */
  rankRegain: boolean;
  /** Live combo rows under the rank (hidden when no combo runs). */
  comboShow: boolean;
  comboHits: number;
  comboDamage: number;
  comboPoints: number;
  enemyShow: boolean;
  enemyId: number;
  enemyName: string;
  enemyHp: number;
  enemyHpMax: number;
  enemyLocked: boolean;
  /**
   * Lock-on armed (G / R3 on; it stays on across fights). With no enemy bar the bar folds into one dashed
   * "lock on / searching" line; beside an enemy that is not the lock target the lock mark shows hollow.
   */
  lockArmed: boolean;
  /** Tag under the enemy bar ("Stagger"), "" = none. */
  enemyTag: string;
  enemyTrail: number | null;
  weapon: Weapon;
  nextWeapon: Weapon;
  /** Current gun and the next one on R (round 9). */
  gun: GunId;
  nextGun: GunId;
  /** Rocket launcher charge, like the old pistol charge: 0..1, 1 = the big shot is ready. */
  gunCharge: number;
  gunReady: boolean;
  magic: HudDeck;
  items: HudDeck;
  /** Incremented on every refused slot press (castFail); the HUD flashes that slot. */
  deniedSerial: number;
  deniedDeck: DeckName;
  deniedSlot: number;
  deniedReason: CastFailReason;
  /** Reaction prompt verb on E ("Counter"), "" = none. */
  reaction: string;
  readout: {
    /** No hit since the last reset: dashes and a one-line hint. */
    empty: boolean;
    hits: number;
    comboDamage: number;
    lastHit: number;
    dps: number;
    /** Surge fill multiplier from the style rank (decision: shown in the readout). */
    surgeRate: number;
    rankLetter: string;
    lastMove: string;
    moves: HudMoveRow[];
    moveCount: number;
  };
}

/** Everything buildHudState reads; World satisfies it structurally (tests pass plain objects). */
export interface HudSource {
  readonly frame: number;
  readonly player: {
    readonly hp: number;
    readonly hpMax: number;
    /** 0 HP knockout running (no low-HP warning while down). */
    readonly ko?: boolean;
    readonly mp: { readonly value: number; readonly max: number };
    readonly deck: DeckView;
    readonly combat: FighterView;
    readonly guns: { readonly view: { readonly gun: GunId; readonly charge: number; readonly level: 0 | 1 } };
  };
  readonly targets: readonly HudTarget[];
  readonly lock: { readonly target: { readonly id: number } | null; readonly armed: boolean };
  readonly style: { readonly rank: number; readonly progress: number; readonly regain?: boolean };
  readonly surge: { readonly bars: number; readonly active: boolean; readonly canActivate: boolean };
  readonly readout: { snapshot(): ReadoutSnapshot };
  readonly reaction: ReactionView;
}

export interface HudTarget {
  readonly id: number;
  readonly kind: string;
  readonly alive: boolean;
  readonly hp: number;
  readonly hpMax: number;
  readonly hurt: { readonly lastHitFrame: number; readonly reaction: HitReaction | null };
}

export interface HudContext {
  area: Area;
  layout: HealthLayout;
  /** Events drained this render (castFail flashes a slot). */
  events: readonly GameEvent[];
}

export const ENEMY_NAMES: Readonly<Record<string, string>> = {
  dummy: "Training Dummy",
  imp: "Imp",
  wisp: "Wisp",
  brute: "Shield Brute",
  gunner: "Gunner",
};

export const WEAPON_NAMES: Readonly<Record<Weapon, string>> = { blade: "Blade", gauntlets: "Gauntlets", whip: "Whip", scythe: "Scythe", guns: "Pistols" };
export const GUN_NAMES: Readonly<Record<GunId, string>> = { pistols: "Pistols", shotgun: "Shotgun", rocket: "Rocket", spread: "Spread" };

/** Melee weapons in cycle order (Q), from the sim's moveset list. */
const MELEE_WEAPONS: readonly Weapon[] = MELEE.map((m) => m.weapon);

function slot(key: string): HudSlot {
  return { key, id: "", name: "", value: 0, usable: false, empty: true, casting: false };
}

export function createHudState(): HudState {
  const deck = (): HudDeck => ({ open: false, slots: ["1", "2", "3", "4"].map(slot) });
  return {
    area: "plaza", layout: "stack",
    hp: 100, hpMax: 100, hpTrail: null, lowHp: false, mp: 100, mpMax: 100,
    surgeBars: 0, surge: "charging",
    rank: 0, rankLetter: "", rankWord: "", rankProgress: 0, rankRegain: false,
    comboShow: false, comboHits: 0, comboDamage: 0, comboPoints: 0,
    enemyShow: false, enemyId: -1, enemyName: "", enemyHp: 0, enemyHpMax: 1, enemyLocked: false, lockArmed: false, enemyTag: "", enemyTrail: null,
    weapon: "blade", nextWeapon: "gauntlets",
    gun: "pistols", nextGun: "shotgun", gunCharge: 0, gunReady: false,
    magic: { ...deck(), open: true }, items: deck(),
    deniedSerial: 0, deniedDeck: "magic", deniedSlot: 0, deniedReason: "mp",
    reaction: "",
    readout: {
      empty: true, hits: 0, comboDamage: 0, lastHit: 0, dps: 0, surgeRate: 1, rankLetter: "", lastMove: "",
      moves: Array.from({ length: READOUT_MOVE_ROWS }, () => ({ name: "", points: 0, hits: 0 })), moveCount: 0,
    },
  };
}

const finite = (v: number, fallback = 0): number => (Number.isFinite(v) ? v : fallback);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, finite(v)));

/** Reaction verb for the E prompt; unknown commands are shown by id rather than hidden. */
export function reactionVerb(command: string | null): string {
  if (!command) return "";
  return (REACTIONS as Partial<Record<string, { name: string }>>)[command as ReactionCommand]?.name ?? command;
}

function fillDeck(out: HudDeck, views: readonly DeckSlotView[], kind: DeckName, open: boolean, moveId: string | undefined): void {
  out.open = open;
  for (let i = 0; i < out.slots.length; i++) {
    const s = out.slots[i]!;
    const v = views[i];
    // round 9: a magic slot can be empty (v.id === ""), same treatment as a missing view record
    if (!v || v.id === "") {
      s.id = ""; s.name = ""; s.value = 0; s.usable = false; s.empty = true; s.casting = false;
      continue;
    }
    s.id = v.id;
    s.name = v.name;
    s.value = Math.max(0, Math.round(finite(kind === "magic" ? (v.cost ?? 0) : (v.count ?? 0))));
    s.usable = v.usable;
    s.empty = false;
    s.casting = moveId !== undefined && moveId === `${kind === "magic" ? "magic" : "item"}.${v.id}`;
  }
}

/**
 * Reads the sim into `out` (reused every render: no per-frame allocation beyond the readout
 * snapshot). The enemy bar follows the lock target, else the last enemy hit while it lives.
 */
export function buildHudState(src: HudSource, ctx: HudContext, out: HudState = createHudState()): HudState {
  const p = src.player;
  out.area = ctx.area;
  out.layout = ctx.layout;
  out.hpMax = Math.max(1, finite(p.hpMax, 1));
  out.hp = Math.min(out.hpMax, Math.max(0, finite(p.hp)));
  out.hpTrail = null;
  out.lowHp = out.hp / out.hpMax < LOW_HP && p.ko !== true;
  out.mpMax = Math.max(1, finite(p.mp.max, 1));
  out.mp = Math.min(out.mpMax, Math.max(0, finite(p.mp.value)));

  out.surgeBars = Math.min(SURGE_CELLS, Math.max(0, finite(src.surge.bars)));
  out.surge = src.surge.active ? "surging" : src.surge.canActivate ? "ready" : "charging";

  const rank = Math.max(0, Math.min(STYLE_RANKS.length - 1, Math.floor(finite(src.style.rank))));
  const r = STYLE_RANKS[rank]!;
  out.rank = rank;
  out.rankLetter = r.letter;
  out.rankWord = r.word;
  out.rankProgress = clamp01(src.style.progress);
  out.rankRegain = src.style.regain === true;

  // Readout + live combo rows
  const snap = src.readout.snapshot();
  const ro = out.readout;
  ro.empty = snap.hits === 0 && snap.lastMove === "";
  ro.hits = snap.hits;
  ro.comboDamage = finite(snap.comboDamage);
  ro.lastHit = finite(snap.lastHitDamage);
  ro.dps = finite(snap.dps);
  ro.surgeRate = SURGE_RANK_MUL[Math.min(SURGE_RANK_MUL.length - 1, rank)]!;
  ro.rankLetter = r.letter;
  ro.lastMove = snap.lastMove;
  let points = 0;
  for (const m of snap.styleByMove) points += m.points;
  // Top earners by style points (ties: the later move first), kept sorted in the preallocated rows.
  ro.moveCount = 0;
  for (const m of snap.styleByMove) {
    const pts = finite(m.points);
    let at = ro.moveCount;
    while (at > 0 && pts >= ro.moves[at - 1]!.points) at--;
    if (at >= READOUT_MOVE_ROWS) continue;
    for (let j = Math.min(ro.moveCount, READOUT_MOVE_ROWS - 1); j > at; j--) Object.assign(ro.moves[j]!, ro.moves[j - 1]!);
    Object.assign(ro.moves[at]!, { name: m.move, points: pts, hits: m.hits });
    ro.moveCount = Math.min(READOUT_MOVE_ROWS, ro.moveCount + 1);
  }
  out.comboShow = snap.active && snap.hits > 0;
  out.comboHits = snap.hits;
  out.comboDamage = finite(snap.comboDamage);
  out.comboPoints = points;

  // Enemy bar: lock target > last enemy hit (alive) > hidden
  let target: HudTarget | null = null;
  const lockId = src.lock.target?.id ?? null;
  let lastHit = -1;
  for (const t of src.targets) {
    if (lockId !== null && t.id === lockId) {
      target = t;
      break;
    }
    if (lockId === null && t.alive && t.hurt.lastHitFrame > lastHit) {
      lastHit = t.hurt.lastHitFrame;
      target = t;
    }
  }
  if (target && !target.alive) target = null;
  out.lockArmed = src.lock.armed === true;
  out.enemyShow = target !== null;
  out.enemyTrail = null;
  if (target) {
    if (out.enemyId !== target.id) out.enemyName = ENEMY_NAMES[target.kind] ?? target.kind;
    out.enemyId = target.id;
    out.enemyHpMax = Math.max(1, finite(target.hpMax, 1));
    out.enemyHp = Math.min(out.enemyHpMax, Math.max(0, finite(target.hp)));
    out.enemyLocked = lockId === target.id;
    out.enemyTag = target.hurt.reaction === "stagger" ? "Stagger" : "";
  }

  // Weapon hex: melee weapon in hand, the next one on Q
  const w = p.combat.weapon ?? "blade";
  out.weapon = w;
  const wi = MELEE_WEAPONS.indexOf(w);
  out.nextWeapon = MELEE_WEAPONS[(Math.max(0, wi) + 1) % MELEE_WEAPONS.length] ?? w;

  // Gun chip: current gun, the next one on R, and the rocket-launcher charge (round 9)
  const gv = p.guns.view;
  out.gun = gv.gun;
  const gi = GUN_ORDER.indexOf(gv.gun);
  out.nextGun = GUN_ORDER[(Math.max(0, gi) + 1) % GUN_ORDER.length] ?? gv.gun;
  const def = GUN_DEFS[gv.gun];
  out.gunReady = gv.level === 1;
  out.gunCharge = def.trigger === "charge" ? (out.gunReady ? 1 : clamp01(gv.charge / (GUNS.chargeFull - GUNS.chargeStart))) : 0;

  // Decks (decision 2a): 1-4 cast magic unless the items key is held, so the magic deck shows open
  // by default and folds while the items deck is open
  const moveId = p.combat.move?.id;
  fillDeck(out.magic, p.deck.magic, "magic", p.deck.open !== "items", moveId);
  fillDeck(out.items, p.deck.items, "items", p.deck.open === "items", moveId);
  for (const e of ctx.events) {
    if (e.type !== "castFail") continue;
    // round 11: an empty magic slot names itself by deck + index (its id is "", shared by every empty slot)
    const byIndex = e.deck !== undefined && e.index !== undefined;
    const inMagic = byIndex ? (e.deck === "magic" ? e.index! : -1) : p.deck.magic.findIndex((s) => s.id === e.slot);
    const inItems = byIndex ? (e.deck === "items" ? e.index! : -1) : inMagic < 0 ? p.deck.items.findIndex((s) => s.id === e.slot) : -1;
    if (inMagic < 0 && inItems < 0) continue;
    out.deniedSerial++;
    out.deniedDeck = inMagic >= 0 ? "magic" : "items";
    out.deniedSlot = inMagic >= 0 ? inMagic : inItems;
    out.deniedReason = e.reason;
  }

  out.reaction = reactionVerb(src.reaction.command);
  return out;
}
