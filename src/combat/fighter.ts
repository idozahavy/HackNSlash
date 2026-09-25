import type { Direction, Moveset } from "./combo";
import { HitTracker } from "./hits";
import type { FighterView, HitDef, MoveDef, ProjectileKind } from "./types";

/** Walk speed multiplier while holding a charge (the stance can reposition, slowly). */
export const CHARGE_WALK = 0.35;

/** One sim step of input, already interpreted by the body (grounded, lock direction, far target). */
export interface FighterInput {
  attackPressed: boolean;
  attackHeld: boolean;
  grounded: boolean;
  /** The body touched down this step (refills the float budget, ends air moves, starts a plunge's land hit). */
  landed: boolean;
  /** Lock-on directional command for a press this step (null = unlocked or neutral stick). */
  dir: Direction | null;
  /** Unlocked and the auto target is far (gap-closer). */
  far: boolean;
}

export type FighterEvent =
  | { type: "moveStart"; move: MoveDef }
  | { type: "swing"; move: MoveDef; heavy: boolean }
  | { type: "charge"; level: 1 | 2 }
  /** Launcher follow: jump with the victim at vertical speed `up`. */
  | { type: "follow"; up: number }
  | { type: "spawn"; kind: ProjectileKind; move: MoveDef }
  /** A plunge touched down (its landing hit starts now). */
  | { type: "landHit"; move: MoveDef };

/** How the body should move this step. */
export interface FighterMotion {
  /** Root motion along the facing (m/s); null = none (the body brakes). */
  forward: number | null;
  /** Vertical speed override (m/s); null = gravity. */
  up: number | null;
  gravity: number;
  /** Inside a move: movement input is ignored. */
  rooted: boolean;
  /** First frame of a move: face the aim target (or the stick) immediately. */
  snap: boolean;
  /** Keep turning toward the aim target. */
  track: boolean;
  /** Movement speed multiplier when not rooted. */
  moveScale: number;
}

export interface ActiveHit {
  def: HitDef;
  /** Bookkeeping slot: index in move.hits; the land hit uses hits.length. */
  slot: number;
}

/**
 * Combat state machine for one fighter: current move and frame, input buffer, chain / pause timing,
 * charge stance, launcher follow, plunge landing, air float budget, blade availability. Pure logic:
 * the sim body feeds it one FighterInput per step, applies `motion()` and tests `activeHits()`.
 */
export class Fighter {
  move: MoveDef | null = null;
  frame = 0;
  /** Frames since a plunge landed (-1 = not in a landing phase). */
  landFrame = -1;
  /** The current move has landed a hit (stopOnHit root motion halts). */
  connected = false;
  /** Increments every move start: identifies one use of a move (style variety, readout). */
  useId = 0;
  floatLeft: number;
  bladeOut = true;
  charging = false;
  chargeFrames = 0;
  chargeLevel: 0 | 1 | 2 = 0;
  /** Local step counter; stands still during hitstop so buffers and multi-hit cadence do too. */
  tick = 0;
  readonly tracker = new HitTracker();
  /** Events from the last step (cleared at the start of each step). */
  readonly events: FighterEvent[] = [];
  private buffer: { at: number; dir: Direction | null; far: boolean } | null = null;
  private heldSincePress = false;
  private holdFromStart = false;
  private last: { id: string; endedAt: number } | null = null;

  constructor(readonly set: Moveset, readonly view: FighterView) {
    this.floatLeft = set.timing.floatBudget;
  }

  step(inp: FighterInput): void {
    this.events.length = 0;
    this.tick++;
    const air = !inp.grounded;
    this.notePress(inp);

    let handled = false;
    if (inp.landed) {
      this.floatLeft = this.set.timing.floatBudget;
      const m = this.move;
      if (m?.landHit && this.landFrame < 0) {
        this.landFrame = 0;
        this.events.push({ type: "landHit", move: m });
        handled = true;
      } else if (m?.air) {
        this.endMove(false);
        handled = true;
      }
    }
    if (!handled) this.advance(inp, air);
    this.consumeBuffer(air);
    if (this.move) this.frameEffects(inp, air);
    this.writeView();
  }

  /** Hitstop: time stands still, but presses are still buffered. */
  frozenStep(inp: Pick<FighterInput, "attackPressed" | "attackHeld" | "dir" | "far">): void {
    this.events.length = 0;
    this.notePress(inp);
  }

  motion(air: boolean): FighterMotion {
    const out: FighterMotion = { forward: null, up: null, gravity: 1, rooted: false, snap: false, track: false, moveScale: 1 };
    if (this.charging) {
      out.moveScale = CHARGE_WALK;
      return out;
    }
    const m = this.move;
    if (!m) return out;
    out.rooted = true;
    if (this.landFrame >= 0) {
      out.forward = 0;
      return out;
    }
    const f = this.frame;
    out.snap = f === 0;
    out.track = f < trackUntil(m);
    // an air hang move whose budget is spent falls normally
    const hang = !m.float || (air && this.floatLeft > 0);
    for (const seg of m.motion ?? []) {
      if (f < seg.from || f >= seg.to) continue;
      if (seg.forward !== undefined && out.forward === null) out.forward = seg.stopOnHit && this.connected ? 0 : seg.forward;
      if (!hang) continue;
      if (seg.up !== undefined && out.up === null) out.up = seg.up;
      if (seg.gravity !== undefined) out.gravity = seg.gravity;
    }
    return out;
  }

  activeHits(): ActiveHit[] {
    const m = this.move;
    if (!m) return [];
    if (this.landFrame >= 0) {
      const h = m.landHit;
      return h && this.landFrame >= h.from && this.landFrame < h.to ? [{ def: h, slot: m.hits.length }] : [];
    }
    const out: ActiveHit[] = [];
    m.hits.forEach((def, slot) => {
      if (this.frame >= def.from && this.frame < def.to) out.push({ def, slot });
    });
    return out;
  }

  /** Jump / guard may cut in: free, charging, or past the move's interrupt frame. */
  canInterrupt(): boolean {
    if (this.charging || !this.move) return true;
    if (this.landFrame >= 0) return false;
    return this.frame >= (this.move.interruptFrom ?? this.move.cancelFrom);
  }

  /** Drop the current move or charge (jump cancel; later: getting hurt). */
  interrupt(): void {
    if (this.move) this.endMove(false);
    this.stopCharge();
    this.writeView();
  }

  /** Forget a buffered attack press (getting hurt: a press from before the hit must not fire on recovery). */
  dropBuffer(): void {
    this.buffer = null;
  }

  /** The thrown blade came back. */
  catchBlade(): void {
    this.bladeOut = true;
    this.view.bladeOut = true;
  }

  private notePress(inp: Pick<FighterInput, "attackPressed" | "attackHeld" | "dir" | "far">): void {
    if (inp.attackPressed) {
      this.buffer = { at: this.tick, dir: inp.dir, far: inp.far };
      this.heldSincePress = true;
    }
    if (!inp.attackHeld) {
      this.heldSincePress = false;
      this.holdFromStart = false;
    }
  }

  private advance(inp: FighterInput, air: boolean): void {
    const m = this.move;
    if (m) {
      if (this.landFrame >= 0) {
        if (++this.landFrame >= (m.landRecovery ?? 0)) this.endMove(false);
      } else if (++this.frame >= m.frames) {
        this.endMove(!air && inp.attackHeld);
      }
      return;
    }
    if (!this.charging) return;
    if (!inp.attackHeld) {
      const level = this.chargeLevel;
      this.stopCharge();
      const next = level > 0 ? this.set.charge(level as 1 | 2, air) : null;
      if (next && this.bladeOut) this.start(next, false);
      return;
    }
    this.chargeFrames++;
    const t = this.set.timing;
    if (this.chargeFrames === t.charge1 || this.chargeFrames === t.charge2) {
      this.chargeLevel = this.chargeFrames === t.charge1 ? 1 : 2;
      this.events.push({ type: "charge", level: this.chargeLevel });
    }
  }

  private consumeBuffer(air: boolean): void {
    const b = this.buffer;
    if (!b) return;
    if (this.tick - b.at > this.set.timing.buffer || this.charging) {
      this.buffer = null;
      return;
    }
    if (this.landFrame >= 0) return;
    const m = this.move;
    const cancellable = !m || this.frame >= m.cancelFrom;
    if (!cancellable) return;
    if (!this.bladeOut) {
      if (!m) this.buffer = null;
      return;
    }
    const last = !m && this.last ? { id: this.last.id, since: this.tick - this.last.endedAt } : null;
    const r = this.set.resolve({ air, current: m, cancellable, last, dir: b.dir, far: b.far });
    if (r) {
      this.buffer = null;
      this.start(r.move, true);
    } else if (!m) {
      this.buffer = null; // neutral and nothing applies: the press is spent
    }
  }

  private start(m: MoveDef, byPress: boolean): void {
    this.move = m;
    this.frame = 0;
    this.landFrame = -1;
    this.connected = false;
    this.useId++;
    this.tracker.reset();
    this.holdFromStart = byPress && this.heldSincePress;
    this.events.push({ type: "moveStart", move: m });
  }

  private frameEffects(inp: FighterInput, air: boolean): void {
    const m = this.move!;
    if (this.landFrame >= 0) {
      if (m.landHit && this.landFrame === m.landHit.from) this.events.push({ type: "swing", move: m, heavy: m.landHit.heavy ?? false });
      return;
    }
    const f = this.frame;
    for (const h of m.hits) if (h.from === f) this.events.push({ type: "swing", move: m, heavy: h.heavy ?? false });
    if (m.spawn && m.spawn.at === f) {
      this.events.push({ type: "spawn", kind: m.spawn.kind, move: m });
      if (this.set.projectiles.get(m.spawn.kind)?.seek?.returns) this.bladeOut = false;
    }
    if (m.follow && m.follow.at === f && this.holdFromStart && inp.attackHeld && !air) this.events.push({ type: "follow", up: m.follow.up });
    if (m.float && air && this.floatLeft > 0) this.floatLeft--;
  }

  private endMove(toCharge: boolean): void {
    const m = this.move;
    if (m) this.last = { id: m.id, endedAt: this.tick };
    this.move = null;
    this.frame = 0;
    this.landFrame = -1;
    // Held attack past the end of the move it started: charge stance (neutral, ground only).
    if (toCharge && this.holdFromStart && this.bladeOut && this.set.charge(1, false)) {
      this.charging = true;
      this.chargeFrames = 0;
      this.chargeLevel = 0;
    }
  }

  private stopCharge(): void {
    this.charging = false;
    this.chargeFrames = 0;
    this.chargeLevel = 0;
  }

  private writeView(): void {
    const v = this.view;
    v.state = this.charging ? "charge" : this.move ? "move" : "free";
    v.move = this.move;
    v.frame = this.frame;
    v.charge = this.chargeFrames;
    v.chargeLevel = this.chargeLevel;
    v.bladeOut = this.bladeOut;
    v.land = this.landFrame;
    v.floatLeft = this.floatLeft;
  }
}

/** Frames the attacker keeps turning toward its target. */
export function trackUntil(m: MoveDef): number {
  return m.trackUntil ?? m.hits[0]?.from ?? m.spawn?.at ?? 0;
}
