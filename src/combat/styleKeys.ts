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
