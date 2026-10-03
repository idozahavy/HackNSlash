import { AI_RULES, type Difficulty, type DirectorRules } from "./difficulty";
import { dangerFrame, type EnemyAttack } from "./moves/enemies";
import type { MoveDef } from "./types";

/**
 * The attack director (playtest 2 #11; decision "attack director + two difficulty settings", replacing the
 * round 7 rule "at most 2 melee attackers at once"). Every enemy attack, melee and ranged, needs one of a few
 * shared attack slots. The director hands them out, one at a time and with a breather in between, to enemies
 * that are ready to attack and in front of the camera, longest-waiting first; the rest wait their turn (imps
 * on a slowly turning ring outside their pounce band, see SurroundRing). How many slots, the breather, the camera
 * cone, cooldowns and windups come from the Enemy AI difficulty (difficulty.ts AI_RULES).
 *
 * The protocol, once per world step:
 *   begin(frame) -> offer() one Contender per enemy that could fight -> decide() (drops stale reservations,
 *   hands out free slots) -> each enemy's brain sees `holds(id)` as its token -> its mind calls start(id) when
 *   the attack begins (refused inside the breather) and release(id) when it ends, is interrupted or dies.
 *
 * Plugging in a new kind (charger, blink assassin, harrier, bomber, armored knight, climbing imps): give its
 * EnemyStats a `slot` profile (cost: slot points per attack, capped at the preset's slots, so a cost-2 knight
 * attacks alone on Normal; priority: who goes first, a higher priority is never overtaken by a lower one) and
 * an ENGAGE rule in ai.ts (when it is close enough to want a slot). Ranged-ness comes from its attacks.
 * Pure logic: no Babylon, deterministic (no randomness of its own).
 */

/** How one enemy kind asks for attack slots (EnemyStats.slot). */
export interface SlotProfile {
  /** Slot points one of its attacks uses (1 = one of Normal's two slots). Capped at the preset's slot count. */
  cost: number;
  /** Who goes first when several wait: a higher priority first, then whoever has waited longest. */
  priority: number;
}

/** One enemy as the director sees it this step (a pooled record: offer() hands it out, the world fills every field). */
export interface Contender {
  id: number;
  cost: number;
  priority: number;
  /** Only ranged attacks (wisp, gunner): counts toward the ranged cap. */
  ranged: boolean;
  /** Could start an attack soon: free (no attack, cooldown done, not reeling), AI on, the hero up, close enough (ai.ts ENGAGE). */
  ready: boolean;
  /** Angle (rad, 0..PI) between the camera's forward and the direction from the hero to this enemy. */
  offCamera: number;
  /** Horizontal distance to the hero (m): the nearer of two equal waiters goes first. */
  dist: number;
}

/** What an enemy's mind uses (EnemyMind); the AttackDirector is the one implementation. */
export interface AttackSlots {
  /** Holds a slot (its brain's `token`). */
  holds(id: number): boolean;
  /** The attack begins: true when `id` holds a slot and the breather has passed. */
  start(id: number, attack: EnemyAttack): boolean;
  /** The attack ended, was interrupted, or the enemy died: the slot goes back (no-op without one). */
  release(id: number): void;
  /** The attack as the current difficulty runs it (windups stretched; the same object every time). */
  variant(attack: EnemyAttack): EnemyAttack;
  /** Cooldown multiplier. */
  readonly cooldownMul: number;
}

const DEG = Math.PI / 180;

export const DIRECTOR = {
  /** A slot handed out but not used for an attack within this many frames goes back (the enemy could not get in). */
  claimTimeout: 150,
  /** A waiting holder that drifts this far past the camera cone loses its slot (hysteresis against flicker at the edge). */
  coneSlack: 15 * DEG,
} as const;

interface Holder {
  cost: number;
  ranged: boolean;
  /** Uses the shared slots (and the breather). */
  shared: boolean;
  /** Frame the slot was handed out. */
  since: number;
  /** Its attack is running (false = it holds the slot while it closes in). */
  attacking: boolean;
}

const NEVER = -1e9;

export class AttackDirector implements AttackSlots {
  private lvl: Difficulty;
  private r: DirectorRules;
  private frame = 0;
  private readonly holders = new Map<number, Holder>();
  /**
   * Queue ticket per enemy, drawn when it is first seen and again whenever it finishes (or loses) a turn: the
   * lowest ticket has waited longest and goes first.
   */
  private readonly waited = new Map<number, number>();
  private ticket = 0;
  private lastStart = NEVER;
  private lastEnd = NEVER;
  private lastGrant = NEVER;
  private readonly pool: Contender[] = [];
  private n = 0;
  private readonly queue: Contender[] = [];
  private readonly variants = new Map<EnemyAttack, EnemyAttack>();

  constructor(level: Difficulty = "normal") {
    this.lvl = level;
    this.r = AI_RULES[level];
  }

  get level(): Difficulty {
    return this.lvl;
  }

  get rules(): DirectorRules {
    return this.r;
  }

  get cooldownMul(): number {
    return this.r.cooldownMul;
  }

  /** Enemy AI difficulty (the sandbox / settings menu); running attacks finish as they started. */
  setLevel(level: Difficulty): void {
    if (level === this.lvl) return;
    this.lvl = level;
    this.r = AI_RULES[level];
    this.variants.clear();
  }

  /** Step start: last step's contenders are forgotten. */
  begin(frame: number): void {
    this.frame = frame;
    this.n = 0;
  }

  /** A record for one enemy this step (pooled: fill every field). */
  offer(): Contender {
    let c = this.pool[this.n];
    if (!c) {
      c = { id: 0, cost: 1, priority: 0, ranged: false, ready: false, offCamera: 0, dist: 0 };
      this.pool.push(c);
    }
    this.n++;
    return c;
  }

  /** Drops stale reservations (gone, not ready, behind the camera, timed out), then hands out free slots. */
  decide(): void {
    const r = this.r;
    for (const [id, h] of this.holders) {
      if (h.attacking) continue;
      const c = this.find(id);
      const behind = r.cone !== null && c !== null && c.offCamera > r.cone + DIRECTOR.coneSlack;
      if (c === null || !c.ready || behind) this.holders.delete(id);
      else if (this.frame - h.since > DIRECTOR.claimTimeout) {
        this.holders.delete(id);
        this.waited.set(id, ++this.ticket); // back of the queue
      }
    }
    let used = 0;
    let ranged = 0;
    for (const h of this.holders.values()) {
      if (h.shared) used += h.cost;
      if (h.ranged) ranged++;
    }
    const q = this.queue;
    q.length = 0;
    for (let i = 0; i < this.n; i++) {
      const c = this.pool[i]!;
      if (!this.waited.has(c.id)) this.waited.set(c.id, this.ticket + 0.5); // first seen together: equal, the nearest goes first
      if (!c.ready || this.holders.has(c.id) || (r.cone !== null && c.offCamera > r.cone)) continue;
      q.push(c);
    }
    if (q.length === 0) return;
    if (q.length > 1) q.sort((a, b) => b.priority - a.priority || this.waited.get(a.id)! - this.waited.get(b.id)! || a.dist - b.dist || a.id - b.id);
    let open = this.frame - Math.max(this.lastGrant, this.lastStart, this.lastEnd) >= r.gap;
    let blocked = -Infinity; // a waiter of this priority found no room: nobody of a lower one overtakes it
    for (const c of q) {
      if (c.priority < blocked) break;
      if (c.ranged && ranged >= r.rangedMax) continue;
      const shared = !c.ranged || r.rangedShared;
      if (!shared) {
        this.grant(c, false);
        ranged++;
        continue;
      }
      const cost = Math.max(1, Math.min(c.cost, r.slots));
      if (!open || used + cost > r.slots) {
        blocked = Math.max(blocked, c.priority);
        continue;
      }
      this.grant(c, true);
      used += cost;
      if (c.ranged) ranged++;
      this.lastGrant = this.frame;
      open = r.gap <= 0;
    }
  }

  holds(id: number): boolean {
    return this.holders.has(id);
  }

  start(id: number, _attack: EnemyAttack): boolean {
    const h = this.holders.get(id);
    if (!h) return false;
    if (h.attacking) return true;
    if (h.shared && this.frame - Math.max(this.lastStart, this.lastEnd) < this.r.gap) return false;
    // the slot is kept a little past the cone (no flicker at its edge), but the attack itself starts only inside it
    const c = this.r.cone === null ? null : this.find(id);
    if (c && c.offCamera > this.r.cone!) return false;
    h.attacking = true;
    if (h.shared) this.lastStart = this.frame;
    return true;
  }

  release(id: number): void {
    const h = this.holders.get(id);
    if (!h) return;
    this.holders.delete(id);
    this.waited.set(id, ++this.ticket);
    if (h.attacking && h.shared) this.lastEnd = this.frame;
  }

  /** The enemy is gone for good (corpse removed, despawned): nothing kept about it. */
  forget(id: number): void {
    this.release(id);
    this.waited.delete(id);
  }

  /** Every slot back, no breather pending (sandbox clear / reset). */
  clear(): void {
    this.holders.clear();
    this.waited.clear();
    this.lastStart = this.lastEnd = this.lastGrant = NEVER;
  }

  /** Slots handed out (attacking or closing in). */
  get count(): number {
    return this.holders.size;
  }

  /** Holders whose attack is running. */
  get attacking(): number {
    let k = 0;
    for (const h of this.holders.values()) if (h.attacking) k++;
    return k;
  }

  variant(attack: EnemyAttack): EnemyAttack {
    let v = this.variants.get(attack);
    if (!v) {
      const r = this.r;
      const k = Math.max(r.windupMul, r.minTell > 0 && attack.tell > 0 ? r.minTell / attack.tell : 1);
      v = k > 1.001 ? stretchWindup(attack, k) : attack;
      this.variants.set(attack, v);
    }
    return v;
  }

  private grant(c: Contender, shared: boolean): void {
    this.holders.set(c.id, { cost: shared ? Math.max(1, Math.min(c.cost, this.r.slots)) : 0, ranged: c.ranged, shared, since: this.frame, attacking: false });
  }

  private find(id: number): Contender | null {
    for (let i = 0; i < this.n; i++) if (this.pool[i]!.id === id) return this.pool[i]!;
    return null;
  }
}

/**
 * The attack with its windup slowed evenly by `k` (> 1): every frame number before the first dangerous frame
 * scales, everything from it on shifts by the extra frames, so the telegraph grows with the windup (tell ~ k x)
 * and the active part and recovery keep their length. Root motion keeps its distance. Same id: the view finds
 * the attack and derives its poses from these numbers (rig/enemy/kit.ts movePhase).
 */
export function stretchWindup(a: EnemyAttack, k: number): EnemyAttack {
  const m = a.move;
  const d = dangerFrame(m);
  const d2 = Math.round(d * k);
  const shift = d2 - d;
  const at = (f: number) => (f <= d ? Math.round(f * k) : f + shift);
  const move: MoveDef = {
    ...m,
    frames: m.frames + shift,
    cancelFrom: at(m.cancelFrom),
    hits: m.hits.map((h) => ({ ...h, from: at(h.from), to: at(h.to) })),
  };
  if (m.trackUntil !== undefined) move.trackUntil = at(m.trackUntil);
  if (m.interruptFrom !== undefined) move.interruptFrom = at(m.interruptFrom);
  if (m.spawn) move.spawn = { ...m.spawn, at: at(m.spawn.at) };
  if (m.motion) {
    move.motion = m.motion.map((s) => {
      const from = at(s.from);
      const to = Math.max(from + 1, at(s.to));
      return s.forward === undefined ? { ...s, from, to } : { ...s, from, to, forward: (s.forward * (s.to - s.from)) / (to - from) };
    });
  }
  const tell = Math.min(d2, d2 - at(Math.max(0, d - a.tell)));
  return { ...a, move, tell };
}

/**
 * The waiting ring (decision: waiting enemies hold a ~4.5 m ring and circle slowly): evenly spaced slots round
 * the hero, handed out in the order the members already stand round him (nobody cuts through the middle), the
 * whole ring turning at `circle` rad/s but never more than `lead` rad ahead of its members. Re-forms (anchored on
 * the first member) whenever it was empty.
 */
export class SurroundRing {
  private yaw = 0;
  private formed = false;
  /** Members sorted by their angle round the hero, measured from the ring's yaw (pooled entries). */
  private readonly order: { id: number; a: number }[] = [];
  private readonly dirs: { x: number; z: number }[] = [];

  /** `lead` 0.1 rad (~0.45 m on the ring): above the ~0.07 rad a follower lags while circling, so it never brakes that. */
  constructor(readonly circle: number, readonly lead = 0.1) {}

  /** Writes each member's unit direction hero -> slot into `out` (cleared first). Members come in id order. */
  step(dt: number, hx: number, hz: number, members: readonly { id: number; pos: { x: number; z: number } }[], out: Map<number, { x: number; z: number }>): void {
    out.clear();
    const n = members.length;
    if (n === 0) {
      this.formed = false;
      return;
    }
    const TAU = Math.PI * 2;
    if (!this.formed) {
      const m = members[0]!;
      this.yaw = Math.atan2(m.pos.x - hx, m.pos.z - hz);
      this.formed = true;
    } else {
      this.yaw = (this.yaw + this.circle * dt) % TAU;
    }
    const o = this.order;
    for (let i = 0; i < n; i++) {
      const m = members[i]!;
      const a = Math.atan2(m.pos.x - hx, m.pos.z - hz) - this.yaw;
      const e = (o[i] ??= { id: 0, a: 0 });
      e.id = m.id;
      e.a = ((a % TAU) + TAU) % TAU;
    }
    o.length = n;
    o.sort((p, q) => p.a - q.a || p.id - q.id);
    // members keep their order round him; the ring's offset (whole spots) is the circular mean of how far each
    // stands from its spot in that order, so the ring moves them least
    const w = TAU / n;
    let sx = 0;
    let sz = 0;
    for (let i = 0; i < n; i++) {
      const d = o[i]!.a - i * w;
      sx += Math.sin(d);
      sz += Math.cos(d);
    }
    const best = (((Math.round(Math.atan2(sx, sz) / w) % n) + n) % n) || 0;
    // the ring leads its members round by at most `lead` (rad): one that was away (attacking, knocked back) comes
    // back to a spot next to where it is instead of running round after a ring that kept turning without it
    let rx = 0;
    let rz = 0;
    for (let i = 0; i < n; i++) {
      const e = o[i]!.a - ((i + best) % n) * w;
      rx += Math.sin(e);
      rz += Math.cos(e);
    }
    const m = Math.atan2(rx, rz); // members' mean offset from their spots (+ = ahead round the ring)
    if (m < -this.lead) this.yaw += m + this.lead;
    else if (m > this.lead) this.yaw += m - this.lead;
    for (let i = 0; i < n; i++) {
      const a = this.yaw + ((i + best) % n) * w;
      const d = (this.dirs[i] ??= { x: 0, z: 0 });
      d.x = Math.sin(a);
      d.z = Math.cos(a);
      out.set(o[i]!.id, d);
    }
  }
}
