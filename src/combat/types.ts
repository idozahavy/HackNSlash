/**
 * Combat data contract. Pure TypeScript with no Babylon imports, so every rule runs headless in tests.
 *
 * Units: frames are 60 Hz sim steps, distances metres, speeds m/s.
 * Hit shapes live in the attacker's local space: x = right, y = up from the feet, z = forward
 * along the attacker's facing. Angles in degrees, 0 = straight ahead, positive = to the right.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Weapon = "blade" | "gauntlets" | "guns";
export type Team = "player" | "enemy";

/** Actor id of the player; targets and enemies count up from 1. */
export const PLAYER_ID = 0;

/**
 * What a hit does to the victim.
 * flinch: short stun in place. knockback: pushed away. launch: popped high (launcher).
 * juggle: air hit, small lift that keeps an airborne victim hanging. slam: driven down, bounces.
 * stagger: long stun that opens a reaction command. grab: victim is held by the attacker (gauntlets).
 */
export type HitReaction = "flinch" | "knockback" | "launch" | "juggle" | "slam" | "stagger" | "grab";

export type HitShape =
  /** Horizontal ring sector swept by a slash: radius band, angle band, height band. */
  | { kind: "arc"; rMin: number; rMax: number; a0: number; a1: number; y0: number; y1: number }
  /** Ball at a local offset. */
  | { kind: "sphere"; at: Vec3; r: number };

export interface HitDef {
  /** Active window, frames relative to move start: from inclusive, to exclusive. */
  from: number;
  to: number;
  shape: HitShape;
  damage: number;
  reaction: HitReaction;
  /** Victim velocity set on hit, in the attacker's frame: back = away from the attacker, up = vertical. */
  push: { back: number; up: number };
  /** Frames the victim cannot act. */
  stun: number;
  /** Multi-hit: a target already hit by this HitDef can be hit again after this many frames. Default: once per move. */
  every?: number;
  /** Style points for landing it (before the variety penalty). */
  style: number;
  /** Bigger shake, sparks and sound. */
  heavy?: boolean;
  /** Ignores guard (shield brute, guarding enemies). */
  breaksGuard?: boolean;
}

/** Root motion while a move runs. Missing fields leave that axis to normal physics. */
export interface MotionSeg {
  from: number;
  to: number;
  /** Forward speed along the facing (m/s). */
  forward?: number;
  /** Vertical speed set each frame (m/s). */
  up?: number;
  /** Gravity multiplier (air hang: well below 1). */
  gravity?: number;
  /** Root motion stops once the move connects (lunges must not pass through the target). */
  stopOnHit?: boolean;
}

export type ProjectileKind = "bladeThrow" | "wave" | "bullet" | "bulletCharged" | "orb" | "fire" | "ice" | "thunder";

export interface ProjectileDef {
  kind: ProjectileKind;
  speed: number;
  /** Frames before it ends (or turns back, for returning projectiles). */
  life: number;
  /** Collision radius against hurt capsules. */
  radius: number;
  /** from / to are ignored; `every` makes it multi-hit. */
  hit: HitDef;
  /** Flies to the owner's target, hovers there `hover` frames, then (optionally) returns to the owner. */
  seek?: { hover: number; returns: boolean };
  /** Travels along the ground (shockwave). */
  ground?: boolean;
  /** Keeps going after a hit. */
  pierce?: boolean;
}

export interface MoveDef {
  id: string;
  /** Shown in the readout and, later, the skill list. */
  name: string;
  weapon: Weapon;
  /** Pose track key for the view. Moves may share one. */
  anim: string;
  /** Performed in the air. */
  air: boolean;
  /** Total length in frames. */
  frames: number;
  /** From this frame a buffered attack command starts the next move. */
  cancelFrom: number;
  /** Jump / guard may interrupt from this frame. Default: cancelFrom. */
  interruptFrom?: number;
  /** Turn toward the target until this frame. Default: the first hit's `from`. */
  trackUntil?: number;
  motion?: MotionSeg[];
  hits: HitDef[];
  /** Spawns a projectile at a frame (sword throw, shockwave). */
  spawn?: { at: number; kind: ProjectileKind };
  /** Launcher follow-up: if attack is still held at `at`, the attacker jumps with vertical speed `up`. */
  follow?: { at: number; up: number };
  /** Air move that ends on landing (plunge); `landHit` is active for its window counted from the landing frame. */
  landHit?: HitDef;
  landRecovery?: number;
  /** Air move that keeps the attacker hanging; spends the per-jump float budget. */
  float?: boolean;
}

/**
 * Inputs the combo graph reacts to (hybrid decision: KH mash strings + DMC lock/direction and pause).
 * attack: tap within the chain window. pause: tap after a deliberate pause following a string move.
 * toward / away / side: lock-on held + stick toward / away from / sideways to the target + attack.
 * far: unlocked attack while the soft/auto target is far (KH gap-closer).
 * charge1 / charge2: attack released after holding it to charge level 1 / 2.
 */
export type Command = "attack" | "pause" | "toward" | "away" | "side" | "far" | "charge1" | "charge2";

/**
 * Edge of the combo graph. `from: null` = from neutral (not in a move, or in the charge stance for
 * charge1/charge2); `from: "*"` = from neutral or from any move of the same weapon past its cancel frame.
 */
export interface ComboEdge {
  from: string | null;
  on: Command;
  to: string;
  air: boolean;
}

/** Fighter combat state the view and HUD read (the sim writes it every step). */
export interface FighterView {
  state: "free" | "move" | "charge" | "guard" | "hurt";
  move: MoveDef | null;
  /** Frames into `move`. */
  frame: number;
  /** Frames attack has been held in the charge stance (0 when not charging). */
  charge: number;
  chargeLevel: 0 | 1 | 2;
  /** False while the thrown blade is away. */
  bladeOut: boolean;
  /** Trigger Surge active. */
  surge: boolean;
  /** Frames since a plunge touched down (its land hit + landRecovery); undefined / -1 otherwise. `frame` holds still meanwhile. */
  land?: number;
  /** Air hang frames left this jump (float budget); landing refills it. */
  floatLeft?: number;
}

/** Victim state the view reads for hit reactions. */
export interface HurtView {
  reaction: HitReaction | null;
  /** Frames of stun left. */
  stun: number;
  airborne: boolean;
  /** Knocked down on the ground. */
  down: boolean;
  /** Sim frame of the last hit taken (-1 = never), for hit flashes. */
  lastHitFrame: number;
  /** Unit direction of the last hit (attacker -> victim). */
  dir: Vec3;
  /** Frames left of getting up after a knockdown (0 / undefined = not getting up). */
  getUp?: number;
}

/** Sandbox enemy types (decision round 4a). */
export type EnemyKind = "imp" | "wisp" | "brute" | "gunner";

/** Enemy AI state the view reads (poses, telegraphs, shields). Written by the sim every step. */
export interface EnemyView {
  kind: EnemyKind;
  state: "idle" | "move" | "windup" | "attack" | "recover" | "guard" | "hurt" | "down" | "dead";
  /** Current attack (enemy moves use the same MoveDef data as the player), null when not attacking. */
  move: MoveDef | null;
  /** Frames into `move`. */
  frame: number;
  /** Frames until the current attack turns dangerous (telegraph), 0 = no telegraph running. */
  tell: number;
  /** Shield brute: frontal guard raised. */
  guarding: boolean;
  /** Unit aim direction for ranged enemies (gunner, wisp), world space. */
  aim: Vec3;
}

/** Player guard state the view / HUD read. */
export interface GuardView {
  /** Guard held (C / mouse back / gamepad). */
  up: boolean;
  /** Frames since the guard went up (perfect-guard timing is measured against incoming hits). */
  held: number;
  /** Sim frame of the last perfect guard (-1 = never), for the flash. */
  lastPerfect: number;
}

export interface ProjectileView {
  id: number;
  kind: ProjectileKind;
  owner: number;
  pos: Vec3;
  prevPos: Vec3;
  yaw: number;
  /** Frames alive. */
  age: number;
  /** Seekers: flying out, hovering on the target, or returning to the owner. */
  phase?: "fly" | "hover" | "return";
}

export function freshFighterView(): FighterView {
  return { state: "free", move: null, frame: 0, charge: 0, chargeLevel: 0, bladeOut: true, surge: false };
}

export function freshHurtView(): HurtView {
  return { reaction: null, stun: 0, airborne: false, down: false, lastHitFrame: -1, dir: { x: 0, y: 0, z: 1 } };
}
