import { BRAINS, type Intent, type RandomSource, type Sense } from "./ai";
import type { AttackSlots } from "./director";
import { trackUntil, type ActiveHit } from "./fighter";
import { GUARD } from "./guard";
import { HitTracker } from "./hits";
import { activeEnd, dangerFrame, type EnemyAttack, type EnemyStats } from "./moves/enemies";
import type { EnemyView, HitDef, MoveDef, ProjectileKind } from "./types";

export const MIND = {
  /** Frames an enemy whose attack was interrupted waits before attacking again. */
  interruptCooldown: 30,
  /** Fresh spawns wait this many frames plus up to `spawnJitter` before their first attack. */
  spawnCooldown: 30,
  spawnJitter: 40,
} as const;

export type MindEvent =
  | { type: "moveStart"; move: MoveDef }
  /** The telegraph starts (enemyTell). */
  | { type: "tell"; move: MoveDef }
  | { type: "swing"; move: MoveDef; heavy: boolean }
  /** Ranged attack releases its projectile along the current aim. */
  | { type: "fire"; kind: ProjectileKind; move: MoveDef };

export interface MindInput {
  sense: Sense;
  /** A hit reaction is running (stun, airborne, knocked down, getting up): no acting. */
  stunned: boolean;
  /** Knocked down or getting up (EnemyView "down" rather than "hurt"). */
  down: boolean;
  dead: boolean;
  /** AI switched on (sandbox toggle); off = stand idle, still react to hits. */
  ai: boolean;
  /** The attack director: every attack (melee or ranged) needs one of its slots; it also scales windups and cooldowns. */
  slots: AttackSlots;
  rng: RandomSource;
}

/**
 * One enemy's combat state machine: asks its brain what to do when free, runs the chosen attack's frames
 * (telegraph, active hits, projectile release, root motion) as the difficulty runs them, starts / ends its
 * attacks with the attack director (director.ts) and rolls cooldowns. Pure logic; the sim body applies
 * `walk` / `forward` / `face` and tests `activeHits()`.
 */
export class EnemyMind {
  attack: EnemyAttack | null = null;
  /** Frames into `attack`. */
  frame = 0;
  /** Frames until it may attack again. */
  cooldown: number;
  /** The current attack landed (stopOnHit root motion halts). */
  connected = false;
  /** Shield brute: frames the shield stays down (guard broken / staggered). */
  shieldDown = 0;
  /** Increments every attack start (hit bookkeeping for projectiles). */
  useId = 0;
  readonly tracker = new HitTracker();
  /** Events from the last step. */
  readonly events: MindEvent[] = [];
  /** Walk velocity this step (m/s, world ground plane). */
  readonly walk = { x: 0, z: 0 };
  /** Turn toward the hero / the walk direction / keep the facing. */
  face: "player" | "move" | null = null;
  /** Root motion along the facing this step (m/s); null = none. */
  forward: number | null = null;
  /** The aim has locked for the current attack (ranged enemies stop tracking). */
  aimLocked = false;
  readonly view: EnemyView;

  constructor(readonly id: number, readonly stats: EnemyStats, cooldown = 0) {
    this.cooldown = cooldown;
    this.view = { kind: stats.kind, state: "idle", move: null, frame: 0, tell: 0, guarding: stats.guards, aim: { x: 0, y: 0, z: 1 } };
  }

  step(inp: MindInput): void {
    this.events.length = 0;
    this.walk.x = this.walk.z = 0;
    this.face = null;
    this.forward = null;
    if (this.shieldDown > 0) this.shieldDown--;
    if (inp.dead || inp.stunned) {
      this.cancel(inp.slots, inp.dead ? 0 : MIND.interruptCooldown);
      this.writeView(inp.dead ? "dead" : inp.down ? "down" : "hurt");
      return;
    }
    if (!inp.ai) {
      this.cancel(inp.slots, 0);
      this.writeView("idle");
      return;
    }
    if (this.attack) {
      if (++this.frame < this.attack.move.frames) {
        this.frameEffects();
        this.writeView(null);
        return;
      }
      this.finish(inp);
    }
    if (this.cooldown > 0) this.cooldown--;
    // the brain sees this step's cooldown (an attack that just ended has rolled a fresh one)
    this.apply(BRAINS[this.stats.kind]({ ...inp.sense, cooldown: this.cooldown }), inp);
    this.writeView(null);
  }

  /** Drop the current attack (hit, stagger, death, AI off) and give back its attack slot. */
  cancel(slots: AttackSlots, cooldown: number): void {
    slots.release(this.id);
    if (this.attack) {
      this.attack = null;
      this.frame = 0;
      this.cooldown = Math.max(this.cooldown, cooldown);
    }
    this.aimLocked = false;
  }

  /**
   * Taken out of the fight by something that bypasses the brain for a while (Gravity / Magnet wells,
   * round 9): the attack and its slot go, and the view reads "hurt" at once instead of freezing on
   * whatever it showed (a walk, a telegraph) until the brain runs again.
   */
  interrupt(slots: AttackSlots, cooldown: number): void {
    this.cancel(slots, cooldown);
    this.walk.x = this.walk.z = 0;
    this.writeView("hurt");
  }

  /** Hit windows active this frame. */
  activeHits(): ActiveHit[] {
    const m = this.attack?.move;
    if (!m) return [];
    const out: ActiveHit[] = [];
    m.hits.forEach((def, slot) => {
      if (this.frame >= def.from && this.frame < def.to) out.push({ def, slot });
    });
    return out;
  }

  /** Light hits bounce off an armored attack (brute): damage only, no reaction. */
  armored(def: HitDef): boolean {
    return this.attack?.armor === true && !def.breaksGuard && (def.reaction === "flinch" || def.reaction === "juggle");
  }

  /** Shield up when free (the sim also requires "not stunned"). */
  get canGuard(): boolean {
    return this.stats.guards && this.attack === null && this.shieldDown === 0;
  }

  private apply(intent: Intent, inp: MindInput): void {
    switch (intent.type) {
      case "idle":
        this.face = "player";
        return;
      case "move":
        this.walk.x = intent.x * intent.speed;
        this.walk.z = intent.z * intent.speed;
        this.face = intent.face;
        return;
      case "attack": {
        const a = this.stats.attacks.find((x) => x.id === intent.attack);
        // no slot, or inside the breather after the last attack: it stands its ground facing the hero
        if (!a || !inp.slots.start(this.id, a)) {
          this.face = "player";
          return;
        }
        this.start(inp.slots.variant(a));
      }
    }
  }

  private start(a: EnemyAttack): void {
    this.attack = a;
    this.frame = 0;
    this.connected = false;
    this.aimLocked = false;
    this.useId++;
    this.tracker.reset();
    this.events.push({ type: "moveStart", move: a.move });
    this.frameEffects();
  }

  private frameEffects(): void {
    const a = this.attack!;
    const m = a.move;
    const f = this.frame;
    const danger = dangerFrame(m);
    if (f === Math.max(0, danger - a.tell)) this.events.push({ type: "tell", move: m });
    for (const h of m.hits) if (h.from === f) this.events.push({ type: "swing", move: m, heavy: h.heavy ?? false });
    if (m.spawn && m.spawn.at === f) this.events.push({ type: "fire", kind: m.spawn.kind, move: m });
    for (const seg of m.motion ?? []) {
      if (f < seg.from || f >= seg.to || seg.forward === undefined) continue;
      this.forward = seg.stopOnHit && this.connected ? 0 : seg.forward;
      break;
    }
    this.face = f < trackUntil(m) ? "player" : null;
    this.aimLocked = f >= danger - (a.aimLock ?? 0);
  }

  private finish(inp: MindInput): void {
    const a = this.attack!;
    inp.slots.release(this.id);
    const [lo, hi] = a.cooldown;
    this.cooldown = Math.round((lo + Math.floor((hi - lo + 1) * inp.rng.next())) * inp.slots.cooldownMul);
    this.attack = null;
    this.frame = 0;
    this.aimLocked = false;
  }

  /** Brute: still carries its shield (a Shield Crash keeps it down far longer than a guard break). */
  get hasShield(): boolean {
    return this.stats.guards && this.shieldDown <= GUARD.shieldDown;
  }

  private writeView(forced: EnemyView["state"] | null): void {
    const v = this.view;
    const a = this.attack;
    v.move = a?.move ?? null;
    v.frame = this.frame;
    if (this.stats.guards) v.shield = this.hasShield;
    if (forced) {
      v.state = forced;
      v.tell = 0;
      v.guarding = forced === "idle" && this.canGuard;
      if (v.guarding) v.state = "guard";
      return;
    }
    if (a) {
      const danger = dangerFrame(a.move);
      v.state = this.frame < danger ? "windup" : this.frame < activeEnd(a.move) ? "attack" : "recover";
      v.tell = this.frame >= danger - a.tell && this.frame < danger ? danger - this.frame : 0;
      v.tellLen = a.tell;
      v.guarding = false;
      return;
    }
    v.guarding = this.canGuard;
    v.state = this.walk.x !== 0 || this.walk.z !== 0 ? "move" : v.guarding ? "guard" : "idle";
    v.tell = 0;
  }
}
