/**
 * Style memory keys (reviews of playtest 2 #2): the variety memory counts input GESTURES, not move ids, so
 * random buttons, a random stick and weapon swaps do not read as variety.
 * - Each command gesture is one entry across all weapons (and the grapple): lock + toward / far (lunge, thrust,
 *   straight), away (the launchers, suplex), side (throw, grab, sweeps), toward / away / side + heavy (heavy
 *   lunges and launchers, zip, sky toss, bowling; hook, snatch, ground slam), the charge, the pause branches;
 *   in the air the same gestures are entries of their own.
 * - The reaction commands (E: Counter, Finisher, Shield Crash, Snare) share one entry.
 * - Openers and first branches are one entry too (STYLE.openers, in style.ts).
 * String steps (s2.., j2.., h2.., llh..) keep their own move ids. Derived from the combo graphs, so a new move
 * reached by a command joins its gesture's entry without a list to keep in sync.
 */
import { MELEE } from "./movesets";
import type { Command, ComboEdge } from "./types";

const GESTURE: Partial<Record<Command, string>> = {
  far: "toward",
  toward: "toward",
  away: "away",
  side: "side",
  grab: "side",
  heavyToward: "heavyToward",
  heavyAway: "heavyAway",
  heavySide: "heavySide",
  charge1: "charge",
  charge2: "charge",
  pause: "pause",
};

/**
 * Move id -> gesture entry for every move that only a command reaches ("gesture:toward", "gesture:air away", ...).
 * A move any plain attack / heavy press also reaches is a string step and keeps its own id.
 */
export function gestureKeys(edgeSets: readonly (readonly ComboEdge[])[]): Map<string, string> {
  const keys = new Map<string, string>();
  const plain = new Set<string>();
  for (const edges of edgeSets) {
    for (const e of edges) {
      const g = GESTURE[e.on];
      if (!g) plain.add(e.to);
      else if (!keys.has(e.to)) keys.set(e.to, `gesture:${e.air ? "air " : ""}${g}`);
    }
  }
  for (const m of plain) keys.delete(m);
  return keys;
}

/** The four melee weapons' gestures (the grapple's are part of the gauntlets' graph). */
export const STYLE_GESTURES: ReadonlyMap<string, string> = gestureKeys(MELEE.map((m) => m.edges));

/** All reaction commands (move ids `react.<command>`) share this entry. */
export const REACTION_KEY = "react";

/**
 * Move categories for the top-rank variety gates (user decision on the review of playtest 2 #2: "weapon switching
 * counts but needs variety too"): SS needs 3 of them in the recent window, SSS 4 plus 2 melee weapons.
 */
export type StyleCategory = "light" | "heavy" | "air" | "command" | "gun" | "magic" | "reaction";

const COMMAND_CATEGORY: Record<Command, StyleCategory> = {
  attack: "light",
  pause: "light",
  heavy: "heavy",
  charge1: "heavy",
  charge2: "heavy",
  away: "air", // the launchers
  heavyAway: "air",
  toward: "command",
  far: "command",
  side: "command",
  grab: "command",
  heavyToward: "command",
  heavySide: "command",
};
/** When several edges reach a move, the first category in this order wins. */
const CATEGORY_ORDER: readonly StyleCategory[] = ["reaction", "air", "command", "heavy", "light"];

/**
 * Melee move id -> category, from the combo graphs: an air edge = air; a ground edge by its command (light string,
 * pause branches and the far gap-closer lunges = light; heavy string, charge and an attack straight out of a heavy
 * (H L) = heavy; away / heavy + away launchers = air; lock + toward / side / grab and heavy + toward / side =
 * command); a move that holds a body (the grapple) = reaction.
 */
export function moveCategories(sets: readonly { readonly edges: readonly ComboEdge[]; readonly moves: ReadonlyMap<string, { readonly holds?: boolean }> }[]): Map<string, StyleCategory> {
  const cat = new Map<string, StyleCategory>();
  const put = (id: string, c: StyleCategory) => {
    const cur = cat.get(id);
    if (!cur || CATEGORY_ORDER.indexOf(c) < CATEGORY_ORDER.indexOf(cur)) cat.set(id, c);
  };
  for (const s of sets) {
    for (const e of s.edges) put(e.to, s.moves.get(e.to)?.holds ? "reaction" : e.air ? "air" : COMMAND_CATEGORY[e.on]);
    for (const [id, m] of s.moves) if (m.holds) put(id, "reaction");
  }
  for (const s of sets) {
    for (const e of s.edges) {
      // branches: a light press straight out of a heavy step (blade.hl) is a heavy branch, not a light-string step
      if (e.on === "attack" && !e.air && e.from && e.from !== "*" && cat.get(e.from) === "heavy" && cat.get(e.to) === "light") cat.set(e.to, "heavy");
      // the far gap-closer is a plain press (no lock, no direction): its lunge counts as a light move even where
      // lock + toward reaches the same move, or random mashing earns the command category by walking away
      if (e.on === "far") cat.set(e.to, "light");
    }
  }
  return cat;
}

export const STYLE_CATEGORIES: ReadonlyMap<string, StyleCategory> = moveCategories(MELEE);

/** A move's category: guns, magic and reactions by their id prefix, melee moves from the combo graphs; null = none (dodges...). */
export function categoryOf(move: string, melee: ReadonlyMap<string, StyleCategory> = STYLE_CATEGORIES): StyleCategory | null {
  if (move.startsWith("guns.")) return "gun";
  if (move.startsWith("magic.")) return "magic";
  if (move.startsWith("react.")) return "reaction";
  return melee.get(move) ?? null;
}

const MELEE_WEAPONS = new Set<string>(MELEE.map((m) => m.weapon));

/** The melee weapon a move belongs to (blade / gauntlets / whip / scythe), or null (guns, magic, reactions...). */
export function weaponOf(move: string): string | null {
  const w = move.slice(0, move.indexOf("."));
  return MELEE_WEAPONS.has(w) ? w : null;
}
