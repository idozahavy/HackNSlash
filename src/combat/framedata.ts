import type { ComboTiming } from "./combo";
import { EXPLOSION_MOVE } from "./abilities";
import { BURST_MOVE } from "./burst";
import { ITEM_SLOTS, ITEMS, MAGIC_IDS, SPELLS } from "./decks";
import { ENEMIES, ENEMY_KINDS } from "./moves/enemies";
import { COMBO_TIMING } from "./moves/blade";
import { GAUNTLET_TIMING } from "./moves/gauntlets";
import { SCYTHE_TIMING } from "./moves/scythe";
import { WHIP_TIMING } from "./moves/whip";
import { BLADE, GAUNTLETS, SCYTHE, WHIP } from "./movesets";
import { REACTION_PRIORITY, REACTIONS } from "./reactions";
import type { HitReaction, MoveDef, Weapon } from "./types";

/**
 * Frame data for the sandbox's hitbox / frame-data view (decision 4b). Derived from the MoveDefs, so it
 * can never drift from what the sim runs. Frames are 60 Hz; windows are [from, to) from the move start.
 */

export type WindowKind = "hit" | "projectile" | "effect" | "release" | "land";

export interface ActiveWindow {
  kind: WindowKind;
  from: number;
  to: number;
  /** Multi-hit cadence (frames between hits on the same target). */
  every?: number;
  reaction?: HitReaction;
  damage?: number;
  /** Projectile kind / effect id. */
  what?: string;
  breaksGuard?: boolean;
}

export interface FrameData {
  id: string;
  name: string;
  weapon: Weapon;
  anim: string;
  air: boolean;
  /** Total length (frames). */
  total: number;
  /** First frame anything happens (hit, projectile, effect, release); null = nothing (a stance). */
  startup: number | null;
  /** Active windows, in order. `land` windows count from the landing frame, not the move start. */
  active: ActiveWindow[];
  /** Frames after the last active frame (plunges: the landing recovery). */
  recovery: number;
  /** A buffered attack chains into the next move from here. */
  cancelFrom: number;
  /** Jump / guard / pistols may cut in from here. */
  interruptFrom: number;
  /** Damage if every hit connects once per window (multi-hit windows counted by cadence). */
  damage: number;
  /**
   * Frame advantage when the first hit connects: victim stun minus the frames until the attacker can
   * act again (cancelFrom - hit start). Positive = the attacker is free first. null when the first hit
   * knocks down / launches (the victim is out of play, advantage is not meaningful) or there is no hit.
   */
  onHit: number | null;
  /** Enemies: telegraph frames before the first active frame, and the cooldown range after. */
  tell?: number;
  cooldown?: readonly [number, number];
  /** Spells: MP cost. Enemies: the enemy kind. */
  cost?: number;
  kind?: string;
  /** Non-hitbox moves: what they do. */
  note?: string;
}

export interface FrameTable {
  id: "blade" | "gauntlets" | "whip" | "scythe" | "spells" | "items" | "reactions" | "abilities" | "burst" | "enemies";
  name: string;
  /** Combo windows (chain grace, pause branch window, buffer, charge levels) for weapon tables. */
  timing?: ComboTiming;
  moves: FrameData[];
}

const KNOCKDOWN: readonly HitReaction[] = ["knockback", "launch", "slam"];

/** Frame data of one move. */
export function frameData(m: MoveDef): FrameData {
  const active: ActiveWindow[] = [];
  for (const h of m.hits) active.push({ kind: "hit", from: h.from, to: h.to, every: h.every, reaction: h.reaction, damage: h.damage, breaksGuard: h.breaksGuard });
  if (m.spawn) active.push({ kind: "projectile", from: m.spawn.at, to: m.spawn.at + 1, what: m.spawn.kind });
  if (m.effect) active.push({ kind: "effect", from: m.effect.at, to: m.effect.at + 1, what: m.effect.id });
  // round 9 grapple: blows on the held victim (ground slam) are release-kind windows that keep the hold
  for (const h of m.heldHits ?? []) active.push({ kind: "release", from: h.at, to: h.at + 1, reaction: h.hit.reaction, damage: h.hit.damage });
  if (m.release && !m.release.onLand) active.push({ kind: "release", from: m.release.at, to: m.release.at + 1, reaction: m.release.hit.reaction, damage: m.release.hit.damage });
  active.sort((a, b) => a.from - b.from || a.to - b.to);
  if (m.landHit) active.push({ kind: "land", from: m.landHit.from, to: m.landHit.to, reaction: m.landHit.reaction, damage: m.landHit.damage, breaksGuard: m.landHit.breaksGuard });
  // a release on landing (air piledriver) counts from the landing frame like the land hit
  if (m.release?.onLand) active.push({ kind: "land", from: 0, to: 1, reaction: m.release.hit.reaction, damage: m.release.hit.damage });
  const timed = active.filter((w) => w.kind !== "land");
  const startup = timed[0]?.from ?? null;
  const lastEnd = timed.reduce((e, w) => Math.max(e, w.to), 0);
  const recovery = m.landHit ? (m.landRecovery ?? 0) : Math.max(0, m.frames - lastEnd);
  let damage = 0;
  for (const h of m.hits) damage += h.damage * (h.every ? Math.ceil((h.to - h.from) / h.every) : 1);
  if (m.landHit) damage += m.landHit.damage;
  if (m.release) damage += m.release.hit.damage;
  for (const h of m.heldHits ?? []) damage += h.hit.damage;
  const first = m.hits[0];
  const onHit = first && !KNOCKDOWN.includes(first.reaction) ? first.stun - Math.max(0, m.cancelFrom - first.from) : null;
  return {
    id: m.id, name: m.name, weapon: m.weapon, anim: m.anim, air: m.air, total: m.frames, startup, active, recovery,
    cancelFrom: m.cancelFrom, interruptFrom: m.interruptFrom ?? m.cancelFrom, damage, onHit,
  };
}

let cache: FrameTable[] | null = null;

/** Every moveset's table: blade, gauntlets, spells, items, reactions, enemies. Built once. */
export function frameTables(): FrameTable[] {
  if (cache) return cache;
  const enemyRows: FrameData[] = [];
  for (const k of ENEMY_KINDS) {
    for (const a of ENEMIES[k].attacks) enemyRows.push({ ...frameData(a.move), tell: a.tell, cooldown: a.cooldown, kind: k });
  }
  cache = [
    { id: "blade", name: "Blade", timing: COMBO_TIMING, moves: [...BLADE.moves.values()].map(frameData) },
    { id: "gauntlets", name: "Gauntlets", timing: GAUNTLET_TIMING, moves: [...GAUNTLETS.moves.values()].map(frameData) },
    { id: "whip", name: "Whip", timing: WHIP_TIMING, moves: [...WHIP.moves.values()].map(frameData) },
    { id: "scythe", name: "Scythe", timing: SCYTHE_TIMING, moves: [...SCYTHE.moves.values()].map(frameData) },
    { id: "spells", name: "Magic", moves: MAGIC_IDS.map((id) => ({ ...frameData(SPELLS[id].move), cost: SPELLS[id].cost })) },
    { id: "items", name: "Items", moves: ITEM_SLOTS.map((id) => ({ ...frameData(ITEMS[id].move), note: describeItem(id) })) },
    { id: "reactions", name: "Reactions", moves: REACTION_PRIORITY.map((c) => ({ ...frameData(REACTIONS[c].move), note: `invulnerable; strikes the target at frame ${REACTIONS[c].move.effect!.at}` })) },
    { id: "abilities", name: "Abilities", moves: [{ ...frameData(EXPLOSION_MOVE), note: "Explosion ability: replaces the ground-string finisher while equipped" }] },
    { id: "burst", name: "Burst Escape", moves: [{ ...frameData(BURST_MOVE), note: "Guard + Heavy: invulnerable frames 0-12, costs 1 Trigger Surge bar" }] },
    { id: "enemies", name: "Enemies", moves: enemyRows },
  ];
  return cache;
}

/** One move's frame data by id (any table), or null. */
export function findFrameData(id: string): FrameData | null {
  for (const t of frameTables()) for (const m of t.moves) if (m.id === id) return m;
  return null;
}

/** Where a move is at `frame`: before its first active frame, inside an active window, or recovering. */
export function movePhase(fd: FrameData, frame: number): "startup" | "active" | "recovery" {
  if (fd.startup === null || frame < fd.startup) return "startup";
  for (const w of fd.active) if (w.kind !== "land" && frame >= w.from && frame < w.to) return "active";
  const lastEnd = fd.active.filter((w) => w.kind !== "land").reduce((e, w) => Math.max(e, w.to), 0);
  return frame < lastEnd ? "active" : "recovery";
}

function describeItem(id: (typeof ITEM_SLOTS)[number]): string {
  const it = ITEMS[id];
  const parts: string[] = [];
  if (it.hp > 0) parts.push(`+${Math.round(it.hp * 100)}% HP`);
  if (it.mp > 0) parts.push(`+${Math.round(it.mp * 100)}% MP`);
  return `${parts.join(", ")} at frame ${it.move.effect!.at}`;
}
