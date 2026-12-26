import type { HitDef, MoveDef, ReactionView } from "./types";

/**
 * Reaction commands on E (decisions 3b / 5b / 6): a one-key contextual prompt, one at a time.
 * Priority (first that applies wins): Counter (perfect-guard stagger window, time critical) >
 * Finisher (kill an enemy under 15% HP) > Shield Crash (rip the shield off a staggered / guard-broken
 * brute) > Wisp Snare (yank a hovering wisp to the ground). Within a command the nearest target wins.
 *
 * Each reaction is a move (anim key = move id) the hero cannot be hit during; its strike is applied
 * directly to the chosen target at the move's effect frame (no hitbox, it always connects). Counter,
 * Shield Crash and Finisher warp the hero next to the target first; the snare pulls from range.
 */

export type ReactionCommand = "counter" | "shieldCrash" | "snare" | "finisher";

export const REACTION_PRIORITY: readonly ReactionCommand[] = ["counter", "finisher", "shieldCrash", "snare"];

export interface ReactionDef {
  command: ReactionCommand;
  name: string;
  move: MoveDef;
  /** Applied to the target at the move's effect frame (Finisher: damage = the target's remaining HP). */
  hit: HitDef;
  /** Horizontal reach (m) for the prompt. */
  range: number;
  /** Warp next to the target when used. */
  warp: boolean;
}

/** Finisher threshold: fraction of max HP. */
export const FINISHER_HP = 0.15;
/** Shield Crash: frames the brute goes without its shield (then it regrows). */
export const SHIELD_CRASH_FRAMES = 900;
/**
 * How far up or down (m) a command reaches: as far as the Finisher and Shield Crash reach sideways, and just over the
 * double jump's top (4.4 m). Without it E took the hero off a 10 m wall top to an enemy at its foot, and snared a wisp
 * down there. An enemy launched over his head counts from the floor under it (World.commandRise).
 */
export const COMMAND_HEIGHT = 4.5;

const shape = { kind: "sphere" as const, at: { x: 0, y: 1, z: 1 }, r: 1 };
const strike = (damage: number, extra: Partial<HitDef>): HitDef => ({
  from: 0, to: 1, shape, damage, reaction: "knockback", push: { back: 6, up: 3 }, stun: 40, style: 40, heavy: true, ...extra,
});
const reactMove = (id: ReactionCommand, name: string, frames: number, at: number): MoveDef => ({
  id: `react.${id}`, name, weapon: "blade", anim: `react.${id}`, air: false, frames, cancelFrom: frames - 8, invuln: true,
  effect: { at, id: `react.${id}` }, hits: [],
});

export const REACTIONS: Record<ReactionCommand, ReactionDef> = {
  counter: { command: "counter", name: "Counter", range: 6, warp: true, move: reactMove("counter", "Counter", 40, 10), hit: strike(40, { push: { back: 10, up: 5 }, style: 60 }) },
  finisher: { command: "finisher", name: "Finisher", range: 4.5, warp: true, move: reactMove("finisher", "Finisher", 60, 24), hit: strike(0, { reaction: "launch", push: { back: 4, up: 12 }, style: 50 }) }, // style 80 -> 50: random E presses made a third of a masher's points (review of playtest 2 #2)
  shieldCrash: {
    command: "shieldCrash", name: "Shield Crash", range: 4.5, warp: true, move: reactMove("shieldCrash", "Shield Crash", 50, 16),
    hit: strike(20, { reaction: "stagger", push: { back: 3, up: 0 }, stun: 60, breaksGuard: true }),
  },
  snare: { command: "snare", name: "Wisp Snare", range: 8, warp: false, move: reactMove("snare", "Wisp Snare", 40, 14), hit: strike(8, { reaction: "slam", push: { back: 1, up: -20 }, style: 25 }) },
};

/** What the prompt needs to know about one live target. */
export interface ReactionCandidate {
  id: number;
  kind: string;
  /** An enemy (not a training dummy). */
  enemy: boolean;
  /** Horizontal distance to the hero (m). */
  dist: number;
  hp: number;
  hpMax: number;
  staggered: boolean;
  airborne: boolean;
  down: boolean;
  /** Brute: frames its shield stays down, and whether it still has the shield at all. */
  shieldDown: number;
  hasShield: boolean;
  /** Wisp: floating at its hover height (not knocked down, not falling). */
  hovering: boolean;
}

export function qualifies(cmd: ReactionCommand, c: ReactionCandidate, counterTarget: number | null): boolean {
  if (c.dist > REACTIONS[cmd].range) return false;
  switch (cmd) {
    case "counter":
      return c.id === counterTarget;
    case "finisher":
      return c.enemy && c.hp > 0 && c.hp <= FINISHER_HP * c.hpMax;
    case "shieldCrash":
      return c.kind === "brute" && c.hasShield && (c.staggered || c.shieldDown > 0) && !c.airborne && !c.down;
    case "snare":
      return c.kind === "wisp" && c.hovering;
  }
}

/**
 * The one prompt to show (priority, then nearest), or null. `rise(id, warp)`: how far up or down a command (one that
 * warps to the target or not) would reach for that target (m), asked only of its candidates; over COMMAND_HEIGHT they are out.
 */
export function pickReaction(cands: readonly ReactionCandidate[], counterTarget: number | null, rise?: (id: number, warp: boolean) => number): { command: ReactionCommand; target: number } | null {
  for (const command of REACTION_PRIORITY) {
    const warp = REACTIONS[command].warp;
    let best: ReactionCandidate | null = null;
    for (const c of cands) if (qualifies(command, c, counterTarget) && (!best || c.dist < best.dist) && (!rise || rise(c.id, warp) <= COMMAND_HEIGHT)) best = c;
    if (best) return { command, target: best.id };
  }
  return null;
}

export function freshReactionView(): ReactionView {
  return { command: null, target: null, active: null };
}
