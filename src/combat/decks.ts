import type { DeckView, HitDef, MoveDef, ProjectileDef } from "./types";

/**
 * Shortcut decks (decisions 3b / 4c / 6): hold Shift for the MAGIC deck or Tab for the ITEMS deck, then
 * 1-4. Spells cost MP (refills slowly, faster on landed melee hits); items are counted and refill on a
 * sandbox reset. Casting or using an item is a short move (vulnerable; spells and items work in the air,
 * where they hang the hero briefly). Pure data + bookkeeping; the sim applies the effects.
 *
 * Non-weapon moves (spells, items, reactions) carry weapon "blade" only because MoveDef needs one; it is
 * never used to pick their sounds or combos.
 */

export type SpellId = "fire" | "ice" | "thunder" | "heal";
export type ItemId = "potion" | "ether" | "elixir" | "megaPotion";
export type DeckName = "magic" | "items";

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

/** Deck slot order (1-4). */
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
 * Emits open / close changes in `events`.
 */
export class Decks {
  open: DeckName | null = null;
  readonly events: { deck: DeckName; open: boolean }[] = [];

  /** `slots` = slot1..slot4 pressed this step. Returns the pressed slot of the open deck, if any. */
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
    if (!this.open) return null;
    const slot = slots.findIndex(Boolean);
    return slot >= 0 && slot < 4 ? { deck: this.open, slot } : null;
  }
}

export function freshDeckView(): DeckView {
  return {
    open: null,
    magic: MAGIC_SLOTS.map((id) => ({ id, name: SPELLS[id].name, cost: SPELLS[id].cost, usable: true })),
    items: ITEM_SLOTS.map((id) => ({ id, name: ITEMS[id].name, count: ITEMS[id].start, usable: true })),
  };
}

/** Refreshes the HUD's deck view in place (same objects every step). */
export function writeDeckView(v: DeckView, open: DeckName | null, mp: MpMeter, bag: ItemBag): void {
  v.open = open;
  MAGIC_SLOTS.forEach((id, i) => {
    v.magic[i]!.usable = mp.canPay(SPELLS[id].cost);
  });
  ITEM_SLOTS.forEach((id, i) => {
    const s = v.items[i]!;
    s.count = bag.counts[id];
    s.usable = bag.counts[id] > 0;
  });
}
