import type { Command, ComboEdge, MoveDef, ProjectileDef, ProjectileKind, Weapon } from "./types";

/** Timing windows the resolver needs (COMBO_TIMING in moves/blade.ts is the blade's set). */
export interface ComboTiming {
  buffer: number;
  chainGrace: number;
  pauseMin: number;
  pauseMax: number;
  farMin: number;
  farMax: number;
  charge1: number;
  charge2: number;
  floatBudget: number;
}

export type Direction = "toward" | "away" | "side";

/**
 * Lock-on directional command from the stick (world space) and the direction to the lock target.
 * The stick must be pushed past 0.3; then dot > 0.5 = toward, < -0.5 = away, otherwise side.
 */
export function directionCommand(stick: { x: number; z: number }, toTarget: { x: number; z: number }): Direction | null {
  const sl = Math.hypot(stick.x, stick.z);
  const tl = Math.hypot(toTarget.x, toTarget.z);
  if (sl <= 0.3 || tl < 1e-4) return null;
  const dot = (stick.x * toTarget.x + stick.z * toTarget.z) / (sl * tl);
  return dot > 0.5 ? "toward" : dot < -0.5 ? "away" : "side";
}

/** Everything the resolver needs to pick the next move for one attack press. */
export interface ComboContext {
  air: boolean;
  /** The move being performed (null = neutral). */
  current: MoveDef | null;
  /** `current` is at or past its cancel frame. */
  cancellable: boolean;
  /** Neutral only: the last finished move and frames since it ended (chain grace / pause branches). */
  last: { id: string; since: number } | null;
  /** Locked on with the stick pushed: the directional command. */
  dir: Direction | null;
  /** Unlocked and the auto target is between farMin and farMax. */
  far: boolean;
  /** The aim target is staggered and within grab reach (gauntlets turn the press into a grab). */
  grab?: boolean;
  /** A heavy press (round 9): resolved through the heavy commands only. */
  heavy?: boolean;
}

export interface Resolved {
  command: Command;
  edge: ComboEdge;
  move: MoveDef;
}

/**
 * Commands that get KH magnetism (round 8): plain attack/pause strings, plain heavy presses (round 9) and, round
 * 11 (decision "Heavy strings"), the lock-on heavies too. The light lock-on commands keep their own reach
 * (toward is already a dash, away a launcher in place). A whip reel never slides: it flies the hero itself.
 */
const MAGNET_COMMANDS = new Set<Command>(["attack", "pause", "heavy", "heavyToward", "heavyAway", "heavySide"]);

/**
 * Round 11 (decision "Heavy strings"): a heavy branches off every light step. `map` = heavy move -> the light
 * moves it branches from (ground edges on "heavy").
 */
export function heavyBranches(map: Readonly<Record<string, readonly string[]>>): ComboEdge[] {
  const out: ComboEdge[] = [];
  for (const [to, froms] of Object.entries(map)) for (const from of froms) out.push({ from, on: "heavy", to, air: false });
  return out;
}

/** A weapon's attack strings in order (combo steps), for swap continuation (round 8). */
export interface ComboStrings {
  ground: readonly string[];
  air: readonly string[];
  /** The heavy string H H H (round 9): a heavy after a swap continues it, a light takes the H L mix from that step. */
  heavy?: readonly string[];
}

/** A weapon's moves, combo graph and projectiles. */
export class Moveset {
  readonly moves = new Map<string, MoveDef>();
  readonly projectiles = new Map<ProjectileKind, ProjectileDef>();
  /** The weapon these moves belong to (from the first move). */
  readonly weapon: Weapon;
  /** KH magnetism (round 8): moves reached by an attack / pause press slide the hero into reach first. */
  readonly magnet = new Set<string>();

  constructor(
    moves: readonly MoveDef[],
    readonly edges: readonly ComboEdge[],
    projectiles: readonly ProjectileDef[],
    readonly timing: ComboTiming,
    readonly strings: ComboStrings = { ground: [], air: [] },
  ) {
    this.weapon = moves[0]?.weapon ?? "blade";
    for (const m of moves) this.moves.set(m.id, m);
    for (const p of projectiles) this.projectiles.set(p.kind, p);
    for (const e of edges) {
      if (!this.moves.has(e.to)) throw new Error(`combo edge to unknown move ${e.to}`);
      if (e.from !== null && e.from !== "*" && !this.moves.has(e.from)) throw new Error(`combo edge from unknown move ${e.from}`);
      const to = this.moves.get(e.to)!;
      if (MAGNET_COMMANDS.has(e.on) && !to.holds && !to.hits.some((h) => h.reel)) this.magnet.add(e.to);
    }
    for (const id of [...strings.ground, ...strings.air, ...(strings.heavy ?? [])]) if (!this.moves.has(id)) throw new Error(`combo string has unknown move ${id}`);
  }

  /** Where a move sits in this weapon's strings (0-based step), or null. */
  stepOf(id: string): { air: boolean; step: number; last: boolean } | null {
    for (const air of [false, true]) {
      const list = air ? this.strings.air : this.strings.ground;
      const step = list.indexOf(id);
      if (step >= 0) return { air, step, last: step === list.length - 1 };
    }
    return null;
  }

  move(id: string): MoveDef {
    const m = this.moves.get(id);
    if (!m) throw new Error(`unknown move ${id}`);
    return m;
  }

  /**
   * Hybrid resolution (decision round 2). Priority: grab on a staggered target (no stick command) >
   * lock-on direction > far gap-closer > chain / pause branch > neutral attack. A command with no
   * matching edge falls through to the next one, so e.g. a sideways stick in the air still does the air
   * string, and the blade (no grab edge) just attacks a staggered enemy. `from: null` edges only fire
   * from neutral, so a finisher's recovery cannot be cut short by restarting the string.
   */
  resolve(ctx: ComboContext): Resolved | null {
    const cur = ctx.current;
    if (cur && !ctx.cancellable) return null;
    const t = this.timing;
    // an edge from exactly the current move beats a "*" edge (holding a grab: away = suplex, not the launcher)
    const tryCmd = (command: Command, from: (e: ComboEdge) => boolean): Resolved | null => {
      let fallback: Resolved | null = null;
      for (const edge of this.edges) {
        if (edge.on !== command || edge.air !== ctx.air || !from(edge)) continue;
        if (cur && edge.from === cur.id) return { command, edge, move: this.move(edge.to) };
        fallback ??= { command, edge, move: this.move(edge.to) };
      }
      return fallback;
    };
    // "*" = neutral, or any move of the same weapon past its cancel frame
    const anyFrom = (e: ComboEdge) =>
      e.from === "*" ? !cur || this.move(e.to).weapon === cur.weapon : cur ? e.from === cur.id : e.from === null;
    if (ctx.heavy) {
      // heavy: lock-on + stick > chain from the current / just-finished move (L L H, H H...) > neutral
      const hdir = ctx.dir === "toward" ? "heavyToward" : ctx.dir === "away" ? "heavyAway" : ctx.dir === "side" ? "heavySide" : null;
      return (
        (hdir && tryCmd(hdir, anyFrom)) ||
        (cur
          ? tryCmd("heavy", (e) => e.from === cur.id || (e.from === "*" && anyFrom(e)))
          : (ctx.last && ctx.last.since <= t.chainGrace && tryCmd("heavy", (e) => e.from === ctx.last!.id)) || tryCmd("heavy", (e) => e.from === null || e.from === "*")) ||
        null
      );
    }
    const found =
      (ctx.grab && !ctx.dir && tryCmd("grab", anyFrom)) ||
      (ctx.dir && tryCmd(ctx.dir, anyFrom)) ||
      (ctx.far && tryCmd("far", anyFrom)) ||
      (cur
        ? tryCmd("attack", (e) => e.from === cur.id)
        : (ctx.last && ctx.last.since <= t.chainGrace && tryCmd("attack", (e) => e.from === ctx.last!.id)) ||
          (ctx.last && ctx.last.since >= t.pauseMin && ctx.last.since <= t.pauseMax && tryCmd("pause", (e) => e.from === ctx.last!.id)) ||
          tryCmd("attack", (e) => e.from === null));
    return found || null;
  }

  /** The pause-branch move that follows `fromId` (a tap after a pause), or null. */
  pauseBranch(fromId: string): MoveDef | null {
    const edge = this.edges.find((e) => e.on === "pause" && e.from === fromId);
    return edge ? this.move(edge.to) : null;
  }

  /** Charge release from the stance (neutral): charge1 / charge2 edges. */
  charge(level: 1 | 2, air: boolean): MoveDef | null {
    const edge = this.edges.find((e) => e.on === (level === 1 ? "charge1" : "charge2") && e.from === null && e.air === air);
    return edge ? this.move(edge.to) : null;
  }
}

/**
 * Swap anytime (round 8): after a string move of one weapon, the next attack continues the combo with the
 * other weapon from the same step. Step n (0-based) of the old string -> step n + 1 of the new one,
 * clamped to its finisher; ground strings map to ground strings, air to air (blade s2 -> gauntlets j3,
 * gauntlets j5 -> blade s4, blade a2 -> gauntlets a3). A finisher ends the combo: no continuation.
 * `heavy` = the press after the swap was a heavy one (see the heavy-string rules below).
 */
export function continuation(prevId: string, prevSet: Moveset, to: Moveset, air: boolean, heavy = false): MoveDef | null {
  // Round 9 heavies: the heavy string maps step to step like the light ones (blade h1 -> gauntlets h2); a
  // heavy after a light step takes the new weapon's L..H mix from that step, a light after a heavy its H L mix.
  const hs = prevSet.strings.heavy ?? [];
  const hStep = hs.indexOf(prevId);
  const toHeavy = to.strings.heavy ?? [];
  if (hStep >= 0) {
    if (air || hStep === hs.length - 1 || toHeavy.length === 0) return null;
    const at = Math.min(hStep, toHeavy.length - 1);
    return heavy ? to.move(toHeavy[Math.min(hStep + 1, toHeavy.length - 1)]!) : chainFrom(to, toHeavy[at]!, "attack");
  }
  const s = prevSet.stepOf(prevId);
  if (!s || s.last || s.air !== air) return null;
  const list = air ? to.strings.air : to.strings.ground;
  if (heavy) {
    // the last step with a heavy mix below the finisher (a finisher itself has none)
    return air ? null : chainFrom(to, list[Math.min(s.step, list.length - 2)] ?? "", "heavy");
  }
  const id = list[Math.min(s.step + 1, list.length - 1)];
  return id ? to.move(id) : null;
}

/** The move an `on` press chains into from `fromId` (ground edges only), or null. */
function chainFrom(set: Moveset, fromId: string, on: Command): MoveDef | null {
  const e = set.edges.find((x) => x.from === fromId && x.on === on && !x.air);
  return e ? set.move(e.to) : null;
}
