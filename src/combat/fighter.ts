import { continuation, type Direction, type Moveset } from "./combo";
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
  /** The aim target is staggered within grab reach (gauntlets: the press grabs). */
  grab?: boolean;
  /** Heavy attack pressed this step (round 9); buffered like an attack press. */
  heavyPressed?: boolean;
  /** Heavy attack held (round 9): drives the heavy launcher's follow-up, mirrors attackHeld / holdFromStart. */
  heavyHeld?: boolean;
}

export type FighterEvent =
  | { type: "moveStart"; move: MoveDef }
  | { type: "swing"; move: MoveDef; heavy: boolean }
  | { type: "charge"; level: 1 | 2 }
  /** Launcher follow: jump with the victim at vertical speed `up`. */
  | { type: "follow"; up: number }
  | { type: "spawn"; kind: ProjectileKind; move: MoveDef }
  /** A plunge touched down (its landing hit starts now). */
  | { type: "landHit"; move: MoveDef }
  /** A move's non-hit effect frame (heal, item, reaction strike). */
  | { type: "effect"; id: string; move: MoveDef }
  /** A holding move lets its grabbed victim go (throw / suplex / air slam). */
  | { type: "release"; move: MoveDef }
  /** A holding move strikes its victim without letting go (round 9 ground slam): `index` into move.heldHits. */
  | { type: "heldHit"; move: MoveDef; index: number };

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
  /** Facing turn rate (deg/s) from the move's root motion (giant swing); 0 / missing = none. */
  turn?: number;
  /** Round 11: a holding move with its victim in hand turns with the lock target (the body decides which, if any). */
  trackLock?: boolean;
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
 *
 * Phase 4: the moveset can be swapped (weapon swap at neutral or a cancel frame), `speed` > 1 plays
 * moves faster (Trigger Surge; frame events of skipped frames still fire), and the sim can force a move
 * that is not in the combo graph (grab hold, spells, items, reaction commands).
 */
export class Fighter {
  /** Moves of the weapon in hand. */
  set: Moveset;
  /** The moveset the current move came from (it plays on after a mid-move swap). */
  moveSet: Moveset;
  /** KH magnetism: frames the current move holds its frame while the body slides into reach (the sim sets and clears it). */
  stall = 0;
  /** Ability hook: may replace a move chosen by a press (Explosion replaces the ground-string finisher). */
  substitute: ((m: MoveDef) => MoveDef) | null = null;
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
  /** False while the thrown scythe orbits the hero (round 9): scythe moves wait for it. */
  scytheOut = true;
  charging = false;
  chargeFrames = 0;
  chargeLevel: 0 | 1 | 2 = 0;
  /** Move playback speed (Trigger Surge: 1.15). Root motion scales with it so distances stay the same. */
  speed = 1;
  /** Local step counter; stands still during hitstop so buffers and multi-hit cadence do too. */
  tick = 0;
  readonly tracker = new HitTracker();
  /** Events from the last step (cleared at the start of each step). */
  readonly events: FighterEvent[] = [];
  private buffer: { at: number; dir: Direction | null; far: boolean; grab: boolean; heavy: boolean } | null = null;
  private heldSincePress = false;
  private holdFromStart = false;
  /** Round 9: the same tracking as heldSincePress / holdFromStart, but for a heavy press (heavy launcher follow-up). */
  private heavyHeldSincePress = false;
  private holdHeavyFromStart = false;
  private last: { id: string; endedAt: number; set: Moveset } | null = null;
  private frameAcc = 0;

  constructor(set: Moveset, readonly view: FighterView) {
    this.set = set;
    this.moveSet = set;
    this.floatLeft = set.timing.floatBudget;
    this.writeView();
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
        if (m.release?.onLand) this.events.push({ type: "release", move: m });
        handled = true;
      } else if (m?.air) {
        this.endMove(false);
        handled = true;
      }
    }
    const before = this.move;
    const skipped = handled ? [] : this.advance(inp, air);
    this.consumeBuffer(air);
    if (this.move) {
      if (this.move === before) for (const f of skipped) this.frameEffects(inp, air, f, false);
      this.frameEffects(inp, air, this.frame, true);
    }
    this.writeView();
  }

  /** Hitstop: time stands still, but presses are still buffered. */
  frozenStep(inp: Pick<FighterInput, "attackPressed" | "attackHeld" | "dir" | "far" | "grab" | "heavyPressed" | "heavyHeld">): void {
    this.events.length = 0;
    this.notePress(inp);
  }

  motion(air: boolean): FighterMotion {
    const out: FighterMotion = { forward: null, up: null, gravity: 1, rooted: false, snap: false, track: false, moveScale: 1, turn: 0 };
    if (this.charging) {
      out.moveScale = CHARGE_WALK;
      return out;
    }
    const m = this.move;
    if (!m) return out;
    if (m.walk !== undefined && this.landFrame < 0) {
      // a walking hold (human shield): the stick moves the attacker slowly, the move keeps running
      out.moveScale = m.walk;
      return out;
    }
    out.rooted = true;
    if (this.landFrame >= 0) {
      out.forward = 0;
      return out;
    }
    const f = this.frame;
    // a holding move with its victim already in hand (throws, grapple follow-ups) does not snap to the aim target;
    // round 11 (decision "Grapple facing"): it turns with the lock target instead, rate-limited (sim/player.ts)
    const inHand = holdsVictim(m);
    out.snap = f === 0 && !inHand;
    out.track = !inHand && f < trackUntil(m);
    out.trackLock = inHand;
    // an air hang move whose budget is spent falls normally
    const hang = !m.float || (air && this.floatLeft > 0);
    for (const seg of m.motion ?? []) {
      if (f < seg.from || f >= seg.to) continue;
      if (seg.forward !== undefined && out.forward === null) out.forward = seg.stopOnHit && this.connected ? 0 : seg.forward * this.speed;
      if (seg.turn !== undefined) out.turn = seg.turn * this.speed;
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

  /**
   * Weapon swap at any moment (round 8): the current move plays on; the next attack press continues the
   * combo with the new weapon from the same string step (see `continuation`), other commands act as from
   * neutral. A charge stance is dropped.
   */
  swap(set: Moveset): boolean {
    if (set === this.set) return false;
    this.stopCharge();
    this.set = set;
    this.writeView();
    return true;
  }

  /**
   * Starts a move outside the combo graph (grab hold, spell, item, reaction command), dropping whatever
   * was running. The caller announces it (moveStart). Frame-0 effects of forced moves do not fire, so
   * their data keeps effects at frame 1 or later.
   */
  forceMove(m: MoveDef): void {
    if (this.move) this.endMove(false);
    this.stopCharge();
    this.buffer = null;
    this.start(m, false);
    this.events.length = 0;
    this.writeView();
  }

  /** The thrown blade came back. */
  catchBlade(): void {
    this.bladeOut = true;
    this.view.bladeOut = true;
  }

  /** The orbiting scythe came back (round 9). */
  catchScythe(): void {
    this.scytheOut = true;
    this.view.scytheOut = true;
  }

  /** Blade moves need the blade in hand, scythe moves the scythe; the other weapons are always ready. */
  private get armed(): boolean {
    return (this.set.weapon !== "blade" || this.bladeOut) && (this.set.weapon !== "scythe" || this.scytheOut);
  }

  private notePress(inp: Pick<FighterInput, "attackPressed" | "attackHeld" | "dir" | "far" | "grab" | "heavyPressed" | "heavyHeld">): void {
    if (inp.attackPressed) {
      this.buffer = { at: this.tick, dir: inp.dir, far: inp.far, grab: inp.grab ?? false, heavy: false };
      this.heldSincePress = true;
    } else if (inp.heavyPressed) {
      // a heavy press never grabs or gap-closes; it does not start the attack-hold charge
      this.buffer = { at: this.tick, dir: inp.dir, far: false, grab: false, heavy: true };
      this.heavyHeldSincePress = true;
    }
    if (!inp.attackHeld) {
      this.heldSincePress = false;
      this.holdFromStart = false;
    }
    if (!inp.heavyHeld) {
      this.heavyHeldSincePress = false;
      this.holdHeavyFromStart = false;
    }
  }

  /** Advances the move (or charge); returns the frames a fast (Surge) step skipped over. */
  private advance(inp: FighterInput, air: boolean): number[] {
    const m = this.move;
    if (m) {
      if (this.landFrame >= 0) {
        if (++this.landFrame >= (m.landRecovery ?? 0)) this.endMove(false);
        return [];
      }
      if (this.stall > 0) {
        this.stall--;
        return [];
      }
      this.frameAcc += this.speed;
      const n = Math.max(1, Math.floor(this.frameAcc));
      this.frameAcc -= n;
      const skipped: number[] = [];
      for (let k = 1; k < n && this.frame + k < m.frames; k++) skipped.push(this.frame + k);
      this.frame += n;
      if (this.frame >= m.frames) {
        this.finish(m, !air && inp.attackHeld);
        return [];
      }
      return skipped;
    }
    if (!this.charging) return [];
    if (!inp.attackHeld) {
      const level = this.chargeLevel;
      this.stopCharge();
      const next = level > 0 ? (this.set.charge(level as 1 | 2, air) ?? this.set.charge(1, air)) : null;
      if (next && this.armed) this.start(next, false);
      return [];
    }
    this.chargeFrames++;
    const t = this.set.timing;
    const two = this.chargeFrames === t.charge2 && this.set.charge(2, false) !== null;
    if (this.chargeFrames === t.charge1 || two) {
      this.chargeLevel = two ? 2 : 1;
      this.events.push({ type: "charge", level: this.chargeLevel });
    }
    return [];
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
    if (!this.armed) {
      if (!m) this.buffer = null;
      return;
    }
    let next: MoveDef | null;
    // After a swap the previous move (running, or just ended within the chain grace) belongs to the
    // other weapon: a plain attack continues its string with the new weapon, anything else is neutral.
    const recent = this.last && this.tick - this.last.endedAt <= this.set.timing.chainGrace ? this.last : null;
    const prev = m ? { id: m.id, set: this.moveSet } : recent;
    if (prev && prev.set !== this.set) {
      const plain = !b.dir && !b.far && !b.grab;
      next = (plain ? continuation(prev.id, prev.set, this.set, air, b.heavy) : null)
        ?? this.set.resolve({ air, current: null, cancellable: true, last: null, dir: b.dir, far: b.far, grab: b.grab, heavy: b.heavy })?.move ?? null;
    } else {
      const last = !m && this.last ? { id: this.last.id, since: this.tick - this.last.endedAt } : null;
      next = this.set.resolve({ air, current: m, cancellable, last, dir: b.dir, far: b.far, grab: b.grab, heavy: b.heavy })?.move ?? null;
    }
    if (next) {
      this.buffer = null;
      this.start(this.substitute?.(next) ?? next, true, b.heavy);
    } else if (!m) {
      this.buffer = null; // neutral and nothing applies: the press is spent
    }
  }

  /** `heavy`: the press that started it was a heavy one (only that button's hold counts for follow / charge). */
  private start(m: MoveDef, byPress: boolean, heavy = false): void {
    this.move = m;
    this.moveSet = this.set;
    this.stall = 0;
    this.frame = 0;
    this.frameAcc = 0;
    this.landFrame = -1;
    this.connected = false;
    this.useId++;
    this.tracker.reset();
    this.holdFromStart = byPress && !heavy && this.heldSincePress;
    this.holdHeavyFromStart = byPress && heavy && this.heavyHeldSincePress;
    this.events.push({ type: "moveStart", move: m });
  }

  /** Frame events at frame `f` (`main` = the step's own frame, which also spends the float budget). */
  private frameEffects(inp: FighterInput, air: boolean, f: number, main: boolean): void {
    const m = this.move!;
    if (this.landFrame >= 0) {
      if (m.landHit && this.landFrame === m.landHit.from) this.events.push({ type: "swing", move: m, heavy: m.landHit.heavy ?? false });
      return;
    }
    for (const h of m.hits) if (h.from === f) this.events.push({ type: "swing", move: m, heavy: h.heavy ?? false });
    if (m.spawn && m.spawn.at === f) {
      this.events.push({ type: "spawn", kind: m.spawn.kind, move: m });
      if (this.moveSet.projectiles.get(m.spawn.kind)?.seek?.returns) this.bladeOut = false;
      if (this.moveSet.projectiles.get(m.spawn.kind)?.orbit) this.scytheOut = false;
    }
    const following = (this.holdFromStart && inp.attackHeld) || (this.holdHeavyFromStart && inp.heavyHeld);
    if (m.follow && m.follow.at === f && following && !air) this.events.push({ type: "follow", up: m.follow.up });
    if (m.effect && m.effect.at === f) this.events.push({ type: "effect", id: m.effect.id, move: m });
    if (m.release && !m.release.onLand && m.release.at === f) this.events.push({ type: "release", move: m });
    if (m.heldHits) m.heldHits.forEach((h, index) => { if (h.at === f) this.events.push({ type: "heldHit", move: m, index }); });
    if (main && m.float && air && this.floatLeft > 0) this.floatLeft--;
  }

  /** A move ran to its end: chain to its `next` move, else maybe into the charge stance. */
  private finish(m: MoveDef, toCharge: boolean): void {
    const next = m.next ? (this.moveSet.moves.get(m.next) ?? null) : null;
    const set = this.set;
    if (next) this.set = this.moveSet; // a chained follow-up (hold -> throw) stays with its own weapon
    this.endMove(next ? false : toCharge);
    if (next) {
      this.start(next, false);
      this.set = set;
    }
  }

  private endMove(toCharge: boolean): void {
    const m = this.move;
    if (m) this.last = { id: m.id, endedAt: this.tick, set: this.moveSet };
    this.move = null;
    this.frame = 0;
    this.landFrame = -1;
    // Held attack past the end of the move it started: charge stance (neutral, ground only).
    if (toCharge && this.holdFromStart && this.armed && this.set.charge(1, false)) {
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
    v.scytheOut = this.scytheOut;
    v.land = this.landFrame;
    v.floatLeft = this.floatLeft;
    v.weapon = this.set.weapon;
    const l = this.last;
    const since = l ? this.tick - l.endedAt : 0;
    const t = this.set.timing;
    const to = !this.move && !this.charging && l && l.set === this.set && since <= t.pauseMax ? this.set.pauseBranch(l.id) : null;
    v.ready = to && l ? { from: this.set.move(l.id), to, since, armed: since >= t.pauseMin } : null;
  }
}

/** A holding move that already has its victim in hand (not a grab itself: its hits never grab). */
function holdsVictim(m: MoveDef): boolean {
  if (!m.holds) return false;
  for (const h of m.hits) if (h.reaction === "grab") return false;
  return true;
}

/** Frames the attacker keeps turning toward its target. */
export function trackUntil(m: MoveDef): number {
  return m.trackUntil ?? m.hits[0]?.from ?? m.spawn?.at ?? 0;
}
