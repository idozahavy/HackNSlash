import type { DeckView, HitDef, MoveDef, ProjectileDef } from "./types";

/**
 * Shortcut decks (decisions 3b / 4c / 6; keyboard 2a): 1-4 alone cast the MAGIC deck; hold Tab (or the
 * mouse forward side button) for the ITEMS deck, then 1-4. Gamepad: hold LT (magic) / RT (items), then
 * Y B X A. Spells cost MP (refills slowly, faster on landed melee hits); items are counted and refill on a
 * sandbox reset. Casting or using an item is a short move (vulnerable; spells and items work in the air,
 * where they hang the hero briefly). Pure data + bookkeeping; the sim applies the effects.
 *
 * Non-weapon moves (spells, items, reactions) carry weapon "blade" only because MoveDef needs one; it is
 * never used to pick their sounds or combos.
 */

export type SpellId = "fire" | "ice" | "thunder" | "heal" | "gravity" | "aero" | "magnet";
/** A spell that can sit in the magic deck (round 9: 7 spells, the deck shows 4 of them; a slot can be empty). */
export type MagicId = SpellId;
/** One deck slot: a known spell, or empty (round 9: the picker's "None"). */
export type LoadoutSlot = MagicId | null;
export type ItemId = "potion" | "ether" | "elixir" | "megaPotion";
export type DeckName = "magic" | "items";

/** Every spell, in menu order. */
export const MAGIC_IDS: readonly MagicId[] = ["fire", "ice", "thunder", "heal", "gravity", "aero", "magnet"];

export function isMagicId(v: unknown): v is MagicId {
  return typeof v === "string" && (MAGIC_IDS as readonly string[]).includes(v);
}

/**
 * A valid magic deck: exactly 4 slots, each a known spell or empty (null), no spell repeated.
 * Returns the copy to store, or an error message.
 */
export function validateLoadout(ids: unknown): { ok: true; loadout: LoadoutSlot[] } | { ok: false; error: string } {
  if (!Array.isArray(ids) || ids.length !== 4) return { ok: false, error: "the magic deck holds exactly 4 slots" };
  if (!ids.every((v) => v === null || isMagicId(v))) return { ok: false, error: `unknown spell in ${JSON.stringify(ids)}; known: ${MAGIC_IDS.join(", ")}` };
  const filled = ids.filter((v): v is MagicId => v !== null);
  if (new Set(filled).size !== filled.length) return { ok: false, error: "a spell can sit in the deck only once" };
  return { ok: true, loadout: [...ids] as LoadoutSlot[] };
}

export const MP = {
  max: 100,
  /** Passive refill (MP per second). */
  regenPerSec: 1.5,
  /** Refill per landed melee hit. */
  perMeleeHit: 1.5,
} as const;

const shape = (r: number) => ({ kind: "sphere" as const, at: { x: 0, y: 0, z: 0 }, r });
const hit = (damage: number, extra: Partial<HitDef>): HitDef => ({
  from: 0, to: 1, shape: shape(0.5), damage, reaction: "flinch", push: { back: 2, up: 0 }, stun: 20, style: 8, ...extra,
});

/** A cast / item use: short, hangs the hero in the air (float budget), turns to the target until it fires. */
const deckMove = (id: string, name: string, anim: string, frames: number, extra: Partial<MoveDef>): MoveDef => ({
  id, name, weapon: "blade", anim, air: false, float: true, frames, cancelFrom: frames - 8,
  motion: [{ from: 0, to: frames, gravity: 0.3 }], hits: [], ...extra,
});

export interface SpellDef {
  id: SpellId;
  name: string;
  /** MP cost. */
  cost: number;
  move: MoveDef;
  /** Heal: fraction of max HP restored. */
  heal?: number;
}

export const SPELLS: Record<SpellId, SpellDef> = {
  fire: { id: "fire", name: "Fire", cost: 12, move: deckMove("magic.fire", "Fire", "magic.fire", 30, { spawn: { at: 10, kind: "fire" } }) },
  ice: { id: "ice", name: "Blizzard", cost: 14, move: deckMove("magic.ice", "Blizzard", "magic.ice", 30, { spawn: { at: 10, kind: "ice" } }) },
  thunder: { id: "thunder", name: "Thunder", cost: 18, move: deckMove("magic.thunder", "Thunder", "magic.thunder", 36, { spawn: { at: 14, kind: "thunder" } }) },
  heal: { id: "heal", name: "Cure", cost: 40, heal: 0.35, move: deckMove("magic.heal", "Cure", "magic.heal", 40, { effect: { at: 18, id: "heal" } }) },
  // Round 9: KH final-Gravity rework (a ball above the hero pulls the arena in, then crushes) is more
  // powerful than the old single-pulse dome, so the cost went up 20 -> 26 (design/round9/magic.md).
  gravity: { id: "gravity", name: "Gravity", cost: 26, move: deckMove("magic.gravity", "Gravity", "magic.gravity", 36, { spawn: { at: 14, kind: "gravity" } }) },
  // Round 9: a wind barrier around the hero for AERO.frames; touching it knocks the attacker back.
  aero: { id: "aero", name: "Aero", cost: 16, move: deckMove("magic.aero", "Aero", "magic.aero", 26, { spawn: { at: 10, kind: "aero" } }) },
  // Round 9: KH2 Magnet -- an orb pulls a group into a slowly spinning clump and ticks small damage.
  magnet: { id: "magnet", name: "Magnet", cost: 24, move: deckMove("magic.magnet", "Magnet", "magic.magnet", 34, { spawn: { at: 14, kind: "magnet" } }) },
};

export const SPELL_PROJECTILES: readonly ProjectileDef[] = [
  /** Homing fireball; bursts where it ends (hit or out of range) for a small area hit. */
  {
    kind: "fire", speed: 16, life: 60, radius: 0.5, seek: { hover: 0, returns: false },
    hit: hit(14, { reaction: "knockback", push: { back: 4, up: 2 }, stun: 26, style: 10 }),
    burst: { radius: 2.4, hit: hit(8, { reaction: "knockback", push: { back: 5, up: 3 }, stun: 24, style: 4 }) },
  },
  /** One of the Blizzard fan's shards (5 of them, +-24 degrees): pierces, slows the AI to half speed ~2 s. */
  { kind: "ice", speed: 18, life: 16, radius: 0.6, pierce: true, hit: hit(5, { push: { back: 1.5, up: 0 }, stun: 20, style: 4, freeze: 120 }) },
  /** A bolt dropped from above onto one target (juggles an airborne one: reaches wisps). */
  { kind: "thunder", speed: 45, life: 24, radius: 0.7, hit: hit(18, { reaction: "juggle", push: { back: 0.5, up: 3 }, stun: 30, style: 10, heavy: true }) },
];

export const SPELL_TUNING = {
  /** Blizzard shards: count and fan half-angle (degrees). */
  iceShards: 5,
  iceSpread: 24,
  /** Thunder: bolts, reach (m, around the hero) and drop height above the target's chest. */
  thunderBolts: 3,
  thunderRange: 10,
  thunderHeight: 7,
} as const;

/**
 * Gravity (round 9, KH final-Gravity): a ball forms `height` m above the hero (a little `ahead` of him,
 * so the chase camera keeps it in frame) and sucks every living target within `radius` m of the hero
 * into a clump round it over `pullFrames`, holds them `holdFrames` while the clump spins and squeezes
 * in, then crushes (GRAVITY_HIT: a share of current HP) and drops them (round 11: training dummies too). World.stepGravityWell drives it;
 * the clump's shell grows with the crowd (combat/wells.ts), never under `clumpRadius`.
 */
export const GRAVITY = {
  radius: 9,
  height: 3,
  ahead: 1.2,
  pullFrames: 30, // ~0.5 s
  holdFrames: 24, // ~0.4 s
  clumpRadius: 0.8,
  spinRate: 2.4, // rad/s the clump turns while it pulls and holds
  squeeze: 0.72, // shell radius at the crush, as a share of the settled one
} as const;

/** Gravity's crush (World.stepGravityWell): a share of the victim's current HP; airborne victims slam down. */
export const GRAVITY_HIT: HitDef = hit(6, { reaction: "stagger", push: { back: 0, up: 0 }, stun: 60, style: 14, heavy: true, hpPercent: 0.3, drag: true });

/**
 * Magnet (round 9, KH2 Magnet): an orb appears over the lock / auto target (or `ahead` m in front of
 * the hero) and pulls every living target within `radius` m into a slowly spinning clump held there for
 * `holdFrames`, ticking small damage every `tickEvery` frames, so a follow-up Thunder or a sweep can
 * hit the whole group; round 11 (KH2) the hold ends in a small crush (MAGNET_CRUSH_HIT) that knocks the whole
 * clump down. Training dummies are pulled too (round 11). World.stepMagnetWell drives it.
 */
export const MAGNET = {
  radius: 7,
  ahead: 5,
  height: 1.6,
  pullFrames: 20, // ~0.33 s
  holdFrames: 150, // ~2.5 s
  tickEvery: 20,
  clumpRadius: 0.7,
  spinRate: 1.6, // rad/s the clump turns round the orb
} as const;

/** Magnet's hold tick (World.stepMagnetWell): small, no push (the well holds the position each frame). */
export const MAGNET_TICK_HIT: HitDef = hit(4, { reaction: "flinch", push: { back: 0, up: 0 }, stun: 10, style: 3 });
/** Round 11 (KH2): the crush that ends the hold: slammed down out of the clump (pushed out from the orb), landing knocked down. */
export const MAGNET_CRUSH_HIT: HitDef = hit(8, { reaction: "slam", push: { back: 3, up: -12 }, stun: 40, style: 10, heavy: true });

/**
 * Aero (round 9): a wind barrier around the hero for `frames`; a living target that touches it (within
 * `radius` m of the hero) is knocked back with small damage, at most once every `tickEvery` frames per
 * target so steady contact still ticks. A juggled / airborne target, or a light one (imp), is launched
 * ("blown up") instead of just pushed back. It never blocks the hero's own attacks. Round 11: the cast opens
 * with a shove pulse (AERO_PULSE_HIT) that pushes everything within `pulseRadius` m away. World.stepAero drives it.
 */
export const AERO = {
  frames: 360, // ~6 s
  radius: 1.7, // beyond the hero's own radius
  tickEvery: 14,
  /** Round 11: the cast's shove pulse reaches this far from the hero (m, plus the target's radius). */
  pulseRadius: 4.5,
} as const;

export const AERO_KNOCKBACK_HIT: HitDef = hit(5, { reaction: "knockback", push: { back: 5, up: 1 }, stun: 24, style: 4 });
export const AERO_LAUNCH_HIT: HitDef = hit(5, { reaction: "launch", push: { back: 3, up: 9 }, stun: 30, style: 6 });
/** Round 11: Aero's cast pulse: a strong shove out of the barrier's way (small damage, no launch). */
export const AERO_PULSE_HIT: HitDef = hit(4, { reaction: "knockback", push: { back: 9, up: 1.5 }, stun: 26, style: 6 });

export interface ItemDef {
  id: ItemId;
  name: string;
  /** Count after a sandbox reset. */
  start: number;
  /** Fractions of max HP / MP restored. */
  hp: number;
  mp: number;
  move: MoveDef;
}

const itemMove = (id: ItemId, name: string) => deckMove(`item.${id}`, name, "item.use", 36, { effect: { at: 18, id: `item.${id}` } });

export const ITEMS: Record<ItemId, ItemDef> = {
  potion: { id: "potion", name: "Potion", start: 5, hp: 0.3, mp: 0, move: itemMove("potion", "Potion") },
  ether: { id: "ether", name: "Ether", start: 3, hp: 0, mp: 0.5, move: itemMove("ether", "Ether") },
  elixir: { id: "elixir", name: "Elixir", start: 1, hp: 1, mp: 1, move: itemMove("elixir", "Elixir") },
  /** Party heal later; a large self-heal in the solo sandbox. */
  megaPotion: { id: "megaPotion", name: "Mega-Potion", start: 2, hp: 0.6, mp: 0, move: itemMove("megaPotion", "Mega-Potion") },
};

/** Default magic deck (slots 1-4); World.setSpellLoadout can swap in any of the other 3 spells, or leave a slot empty. */
export const MAGIC_SLOTS: readonly SpellId[] = ["fire", "ice", "thunder", "heal"];
export const ITEM_SLOTS: readonly ItemId[] = ["potion", "ether", "elixir", "megaPotion"];

/** Magic points: spend on casts, refill over time and on landed melee hits. */
export class MpMeter {
  value: number;

  constructor(readonly max: number = MP.max) {
    this.value = max;
  }

  canPay(cost: number): boolean {
    return this.value >= cost;
  }

  spend(cost: number): boolean {
    if (!this.canPay(cost)) return false;
    this.value -= cost;
    return true;
  }

  add(n: number): void {
    this.value = Math.max(0, Math.min(this.max, this.value + n));
  }

  step(dt: number): void {
    this.add(MP.regenPerSec * dt);
  }

  onMeleeHit(): void {
    this.add(MP.perMeleeHit);
  }
}

/** Item counts. */
export class ItemBag {
  readonly counts = {} as Record<ItemId, number>;

  constructor() {
    this.refill();
  }

  use(id: ItemId): boolean {
    if (this.counts[id] <= 0) return false;
    this.counts[id]--;
    return true;
  }

  refill(): void {
    for (const id of ITEM_SLOTS) this.counts[id] = ITEMS[id].start;
  }
}

/**
 * Which deck is open (its modifier held; the first one held wins) and which slot was pressed.
 * Emits open / close changes in `events`. A slot pressed with no deck open casts from the magic deck
 * (decision 2a: keyboard 1-4 alone); the gamepad's face buttons are slots only while LT / RT is held.
 */
export class Decks {
  open: DeckName | null = null;
  readonly events: { deck: DeckName; open: boolean }[] = [];

  /** `slots` = slot1..slot4 pressed this step. Returns the pressed slot of the open deck (magic when none is open), if any. */
  step(magicHeld: boolean, itemsHeld: boolean, slots: readonly boolean[]): { deck: DeckName; slot: number } | null {
    this.events.length = 0;
    if ((this.open === "magic" && !magicHeld) || (this.open === "items" && !itemsHeld)) {
      this.events.push({ deck: this.open, open: false });
      this.open = null;
    }
    if (!this.open) {
      this.open = magicHeld ? "magic" : itemsHeld ? "items" : null;
      if (this.open) this.events.push({ deck: this.open, open: true });
    }
    const slot = slots.findIndex(Boolean);
    return slot >= 0 && slot < 4 ? { deck: this.open ?? "magic", slot } : null;
  }
}

export function freshDeckView(): DeckView {
  return {
    open: null,
    magic: MAGIC_SLOTS.map((id) => ({ id, name: SPELLS[id].name, cost: SPELLS[id].cost, usable: true })),
    items: ITEM_SLOTS.map((id) => ({ id, name: ITEMS[id].name, count: ITEMS[id].start, usable: true })),
  };
}

/** Refreshes the HUD's deck view in place (same objects every step); the magic slots follow the loadout. */
export function writeDeckView(v: DeckView, open: DeckName | null, mp: MpMeter, bag: ItemBag, loadout: readonly LoadoutSlot[] = MAGIC_SLOTS): void {
  v.open = open;
  loadout.forEach((id, i) => {
    const s = v.magic[i]!;
    if (!id) {
      // empty slot (round 9 picker's "None"): the HUD and the tab show it empty, pressing it does nothing
      s.id = "";
      s.name = "";
      s.cost = 0;
      s.usable = false;
      return;
    }
    const spell = SPELLS[id];
    s.id = id;
    s.name = spell.name;
    s.cost = spell.cost;
    s.usable = mp.canPay(spell.cost);
  });
  ITEM_SLOTS.forEach((id, i) => {
    const s = v.items[i]!;
    s.count = bag.counts[id];
    s.usable = bag.counts[id] > 0;
  });
}
