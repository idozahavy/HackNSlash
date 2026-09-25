import type { Command, ComboEdge, MoveDef, ProjectileDef, ProjectileKind } from "./types";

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
}

export interface Resolved {
  command: Command;
  edge: ComboEdge;
  move: MoveDef;
}

/** A weapon's moves, combo graph and projectiles. */
export class Moveset {
  readonly moves = new Map<string, MoveDef>();
  readonly projectiles = new Map<ProjectileKind, ProjectileDef>();

  constructor(moves: readonly MoveDef[], readonly edges: readonly ComboEdge[], projectiles: readonly ProjectileDef[], readonly timing: ComboTiming) {
    for (const m of moves) this.moves.set(m.id, m);
    for (const p of projectiles) this.projectiles.set(p.kind, p);
    for (const e of edges) {
      if (!this.moves.has(e.to)) throw new Error(`combo edge to unknown move ${e.to}`);
      if (e.from !== null && e.from !== "*" && !this.moves.has(e.from)) throw new Error(`combo edge from unknown move ${e.from}`);
    }
  }

  move(id: string): MoveDef {
    const m = this.moves.get(id);
    if (!m) throw new Error(`unknown move ${id}`);
    return m;
  }

  /**
   * Hybrid resolution (decision round 2). Priority: lock-on direction > far gap-closer > chain / pause
   * branch > neutral attack. A command with no matching edge falls through to the next one, so e.g. a
   * sideways stick in the air still does the air string. `from: null` edges only fire from neutral, so a
   * finisher's recovery cannot be cut short by restarting the string.
   */
  resolve(ctx: ComboContext): Resolved | null {
    const cur = ctx.current;
    if (cur && !ctx.cancellable) return null;
    const t = this.timing;
    const tryCmd = (command: Command, from: (e: ComboEdge) => boolean): Resolved | null => {
      for (const edge of this.edges) {
        if (edge.on !== command || edge.air !== ctx.air || !from(edge)) continue;
        return { command, edge, move: this.move(edge.to) };
      }
      return null;
    };
    // "*" = neutral, or any move of the same weapon past its cancel frame
    const anyFrom = (e: ComboEdge) =>
      e.from === "*" ? !cur || this.move(e.to).weapon === cur.weapon : cur ? e.from === cur.id : e.from === null;
    const found =
      (ctx.dir && tryCmd(ctx.dir, anyFrom)) ||
      (ctx.far && tryCmd("far", anyFrom)) ||
      (cur
        ? tryCmd("attack", (e) => e.from === cur.id)
        : (ctx.last && ctx.last.since <= t.chainGrace && tryCmd("attack", (e) => e.from === ctx.last!.id)) ||
          (ctx.last && ctx.last.since >= t.pauseMin && ctx.last.since <= t.pauseMax && tryCmd("pause", (e) => e.from === ctx.last!.id)) ||
          tryCmd("attack", (e) => e.from === null));
    return found || null;
  }

  /** Charge release from the stance (neutral): charge1 / charge2 edges. */
  charge(level: 1 | 2, air: boolean): MoveDef | null {
    const edge = this.edges.find((e) => e.on === (level === 1 ? "charge1" : "charge2") && e.from === null && e.air === air);
    return edge ? this.move(edge.to) : null;
  }
}
