import type { GunId } from "./guns";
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

/** Melee weapons (Q cycles them, round 9 adds whip + scythe) and "guns" for shots (R cycles the gun). */
export type Weapon = "blade" | "gauntlets" | "whip" | "scythe" | "guns";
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
  /** Ice: the victim's AI and animation run at half speed for this many frames. */
  freeze?: number;
  /** Gravity: damage is this fraction of the victim's current HP (`damage` is then the minimum). */
  hpPercent?: number;
  /** Gravity: airborne / hovering victims are dragged to the floor (slam); grounded ones are pinned in place (stagger, no push). */
  drag?: boolean;
  /**
   * Crowd control (round 9): a landed hit staggers every OTHER enemy within `radius` of the victim
   * (stagger reaction, `stun` frames, pushed `push` m/s away from the victim; no style) and deals it
   * `damage` (round 11: small, 3-5). A juggled victim is kept up instead (juggle), a knocked-down one
   * stays down (round 11: both are hit now). A shielded brute facing the victim blocks it unless this
   * HitDef also has `breaksGuard`.
   */
  splash?: { radius: number; stun: number; push: number; damage: number };
  /**
   * Whip (round 9): a landed hit drags the victim over `frames` frames to the point `to` m in front of the
   * attacker (fixed when the hit lands). `spread` > 0 stops each victim that far short of the point, on its
   * own side (a group pile instead of a stack). Heavy kinds (PULL_ANCHORED) are not dragged: the attacker
   * is reeled to them instead (DMC4 Snatch / Hell Hound).
   */
  pull?: { to: number; frames: number; spread?: number };
  /** Whip (round 9): a landed hit reels the attacker to the victim (at most `frames` frames, stopping `gap` m from its body); the move holds its frame meanwhile. */
  reel?: { frames: number; gap: number };
  /**
   * Scythe hook-and-drag (round 9): a landed hit (not blocked, not a kill) drags the victim along the ground
   * toward the attacker over `frames` frames, ending `to` m from it with its bearing pulled toward the
   * attacker's front (the group bunches up in front of the blade). See combat/moves/scythe.ts hookGoal.
   */
  hook?: { to: number; frames: number };
  /**
   * Sweeping arc (round 9 scythe, round 11 every melee weapon): instead of the whole arc being live for the
   * whole window, a band of it travels across [a0, a1] over the active frames, right to left ("rl": a1 -> a0)
   * or left to right ("lr"), so a wide swing reaches each victim when the weapon gets there. It matches the
   * pose's swing direction (tests/sweep-poses.test.ts). See combat/geometry.ts activeShape.
   */
  sweep?: "rl" | "lr";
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
  /** Turns the attacker's facing at this rate (deg/s, + = right) while the segment runs (round 9 giant swing). */
  turn?: number;
}

export type ProjectileKind = "bladeThrow" | "wave" | "bullet" | "pellet" | "rocket" | "rocketCharged" | "spreadShot" | "orb" | "fire" | "ice" | "thunder" | "gravity" | "aero" | "magnet" | "scytheOrbit";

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
  /** Bursts where it ends (Fire): `hit` lands on every other target within `radius`. */
  burst?: { radius: number; hit: HitDef };
  /**
   * Scythe throw (round 9): circles a centre for `frames` frames at `radius` m (growing out, then shrinking
   * back to be caught), `spin` rad/s, `y` m above / below the chest; `speed` and `life` are unused. Round 11:
   * the centre is the lock target's chest when thrown locked on (it glides there and back), else the owner's.
   */
  orbit?: { radius: number; spin: number; frames: number; y: number };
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
  /** Non-hit effect at a frame (spell heal, item use, reaction strike); the sim dispatches on `id`. */
  effect?: { at: number; id: string };
  /** Gauntlets: a grabbed victim stays held (pinned in front) while this move runs. */
  holds?: boolean;
  /**
   * Gauntlets: the held victim is let go at `at` with `hit` (throw / suplex / air slam), placed at local `to` first.
   * `thrown` = it becomes a missile that hits others, aimed at the nearest enemy in the throw direction (round 9).
   * Round 9 grapple: `stick` = thrown toward the stick direction (else the facing); `onLand` = let go when the
   * air move touches down (`at` unused); `roll` = slides along the ground at `speed` m/s for `frames` (bowling).
   */
  release?: { at: number; hit: HitDef; thrown?: boolean; to?: Vec3; stick?: boolean; onLand?: boolean; roll?: { speed: number; frames: number } };
  /** Round 9 grapple: where the held victim is carried (attacker-local), linear between keys; default = pinned in front. */
  carry?: readonly { at: number; to: Vec3 }[];
  /** Round 9 grapple: hits landed on the held victim at a frame without letting go (ground slam impacts). */
  heldHits?: readonly { at: number; hit: HitDef }[];
  /** Round 9 grapple: the attacker may walk at this fraction of the run speed while the move runs (human shield). */
  walk?: number;
  /** Round 9 grapple: enemy shots and blows from the front hit the held victim instead (human shield). */
  shield?: boolean;
  /** Starts this move (same moveset) when this one ends on its own (grab hold -> auto throw). */
  next?: string;
  /** The attacker cannot be hit while this move runs (reaction commands). */
  invuln?: boolean;
}

/**
 * Inputs the combo graph reacts to (hybrid decision: KH mash strings + DMC lock/direction and pause).
 * attack: tap within the chain window. pause: tap after a deliberate pause following a string move.
 * toward / away / side: lock-on held + stick toward / away from / sideways to the target + attack.
 * far: unlocked attack while the soft/auto target is far (KH gap-closer).
 * charge1 / charge2: attack released after holding it to charge level 1 / 2.
 * grab: attack while the aim target is staggered and within reach (gauntlets grab it).
 */
/**
 * Combo graph inputs. Light (attack) presses: attack, pause, toward / away / side (lock-on + stick), far,
 * charge1 / charge2 (hold release), grab. Heavy presses (round 9): heavy (string / chain / neutral / air) and
 * heavyToward / heavyAway / heavySide (lock-on + stick; heavyAway = the heavy launcher).
 */
export type Command =
  | "attack" | "pause" | "toward" | "away" | "side" | "far" | "charge1" | "charge2" | "grab"
  | "heavy" | "heavyToward" | "heavyAway" | "heavySide";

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
  /** False while the thrown scythe orbits the hero (round 9); undefined = in hand. */
  scytheOut?: boolean;
  /** Trigger Surge active. */
  surge: boolean;
  /** Frames since a plunge touched down (its land hit + landRecovery); undefined / -1 otherwise. `frame` holds still meanwhile. */
  land?: number;
  /** Air hang frames left this jump (float budget); landing refills it. */
  floatLeft?: number;
  /** Melee weapon in hand (blade / gauntlets); pistols are always available on Shoot. */
  weapon?: Weapon;
  /** KH magnetism: sliding into reach of the target before the swing (the move holds its first frame meanwhile). */
  magnet?: boolean;
  /**
   * Neutral right after a string move that has a pause branch, until the pause window closes: the view holds
   * a coiled stance leaning into `to` instead of relaxing (playtest 1). `armed` = an attack now takes the branch.
   */
  ready?: { from: MoveDef; to: MoveDef; since: number; armed: boolean } | null;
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
  /**
   * Full telegraph length (frames) of the current attack as this difficulty runs it (the attack director stretches
   * windups on Easy / Normal, combat/director.ts); unset = the attack's authored `tell`.
   */
  tellLen?: number;
  /** Shield brute: frontal guard raised. */
  guarding: boolean;
  /** Unit aim direction for ranged enemies (gunner, wisp), world space. */
  aim: Vec3;
  /** Frames left of the Ice slow (AI and animation at half speed); 0 / undefined = none. */
  slow?: number;
  /** Shield brute: still carries its shield (false after a Shield Crash ripped it off, until it regrows). */
  shield?: boolean;
}

/** A Gravity / Magnet well as the view reads it (round 9; World.fields, same object every step). */
export interface WellView {
  /** Pulling or holding right now. */
  active: boolean;
  phase: "pull" | "hold";
  /** Frames into the phase. */
  t: number;
  center: Vec3;
  /** Shell radius the victims' centres sit on right now (m). */
  shell: number;
  /** Victims still held, in capture order. */
  ids: number[];
}

/** The round-9 spell fields the view draws from sim state (so a reset or re-cast never strands an effect). */
export interface SpellFieldsView {
  gravity: WellView;
  magnet: WellView;
  /** Aero barrier frames left (0 = off). */
  aeroLeft: number;
}

/** Current gun state the view / HUD read (aim pose, charge glow, muzzle flash). */
export interface GunView {
  /** Frames Shoot has been held past the charge start (0 = not charging). */
  charge: number;
  /** 1 = charged shot ready (release fires it). */
  level: 0 | 1;
  /** Sim frame of the last shot (-1 = never), for muzzle flashes. */
  lastShot: number;
  /** Unit aim direction of the last shot (world): both arms point along it (each shot flies from its muzzle to the target). */
  aim: Vec3;
  /** Gun in hand (round 9: R cycles). */
  gun: GunId;
  /** The hand whose gun fired the last shot (playtest 2 #14: the twin pistols alternate; the two-handed guns "R"). */
  hand: "R" | "L";
  /**
   * The hero's move use (Fighter.useId) the last shot was fired in, during its recovery (past its cancel frame); -1 = fired
   * from neutral. The view raises the guns over that move's recovery, so the arms point where the shot left.
   */
  shotUse: number;
}

/** One deck slot for the HUD. */
export interface DeckSlotView {
  /** Spell or item id (fire / ice / thunder / heal / gravity / aero / magnet, potion / ether / elixir / megaPotion); "" = an empty magic slot (round 9 picker's "None"). */
  id: string;
  name: string;
  /** MP cost (magic deck). */
  cost?: number;
  /** Items left (items deck). */
  count?: number;
  /** Enough MP / items left. */
  usable: boolean;
}

/** Shortcut decks (decision 3b / 4c; keyboard 2a): 1-4 = magic, hold Tab = items, then 1-4. */
export interface DeckView {
  /** The deck whose modifier is held (Tab / RT = items, LT = magic), else null (slots then cast magic). */
  open: "magic" | "items" | null;
  magic: DeckSlotView[];
  items: DeckSlotView[];
}

/** Reaction command prompt on E (decision 3b / 6). */
export interface ReactionView {
  /** counter / shieldCrash / snare / finisher, or null when nothing is available. */
  command: string | null;
  /** Actor the command would act on. */
  target: number | null;
  /** The reaction command being performed right now (its prompt has cleared) and its target, or null. */
  active?: { command: string; target: number } | null;
}

/** Equipped abilities (AP loadout, decision round 8). */
export interface AbilitiesView {
  /** AP spent on the equipped abilities. */
  ap: number;
  /** AP budget. */
  apMax: number;
  /** Equipped ability ids, in equip order. */
  equipped: string[];
}

/** Player guard state the view / HUD read. */
export interface GuardView {
  /** Guard held (C / mouse back / gamepad). */
  up: boolean;
  /** Frames since the guard went up (perfect-guard timing is measured against incoming hits). */
  held: number;
  /** Sim frame of the last perfect guard (-1 = never), for the flash. */
  lastPerfect: number;
  /** Guarding in the air (brief hang, then a slow drift down). */
  air?: boolean;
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
  /** An enemy shot the hero sent back (perfect guard or a swing): now the hero's, homing on its shooter. */
  reflected?: boolean;
  /**
   * Where its current flight started (World: the muzzle, or the point it was sent back from): the view never draws a
   * tracer tail behind it. Unset for previews.
   */
  from?: Vec3;
}

export function freshFighterView(): FighterView {
  return { state: "free", move: null, frame: 0, charge: 0, chargeLevel: 0, bladeOut: true, surge: false, weapon: "blade" };
}

export function freshHurtView(): HurtView {
  return { reaction: null, stun: 0, airborne: false, down: false, lastHitFrame: -1, dir: { x: 0, y: 0, z: 1 } };
}
