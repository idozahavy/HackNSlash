import { CharacterSupportedState, PhysicsCharacterController, Vector3, type Scene } from "@babylonjs/core";
import { directionCommand } from "../combat/combo";
import { FLAT_GROUND, STEP_UP, type Ground } from "./ground";
import { climbGate, freshSlope, SLOPE, slopeOf, steepClamp, uphillScale } from "./slope";
import { castRay, HERO_LAYER, type RayHit } from "./wallSense";
import { AbilitySet, EXPLOSION_MOVE } from "../combat/abilities";
import { BURST, BURST_MOVE } from "../combat/burst";
import { Decks, freshDeckView, ITEM_SLOTS, ITEMS, ItemBag, MAGIC_SLOTS, MpMeter, SPELLS, writeDeckView, type DeckName, type LoadoutSlot } from "../combat/decks";
import type { GameEvent } from "../combat/events";
import { Fighter, type FighterMotion } from "../combat/fighter";
import { GUARD, type GuardInput } from "../combat/guard";
import { GUN_DEFS, GUN_ORDER, Guns, type GunHand } from "../combat/guns";
import type { HitResult } from "../combat/hits";
import { BLADE, MELEE } from "../combat/movesets";
import { REEL_HOP, REEL_SPEED } from "../combat/moves/whip";
import { HOLD, SHIELD_MOVE } from "../combat/moves/grapple";
import { freshFighterView, freshHurtView, PLAYER_ID, type AbilitiesView, type DeckView, type FighterView, type GuardView, type HurtView, type MoveDef, type ProjectileKind, type Vec3 } from "../combat/types";
import { angleDiff, flatDist, forwardOf, yawTo } from "../combat/vec";
import type { InputFrame } from "../input/actions";
import type { Target } from "./actors";

export { angleDiff };

/** Movement tuning. Snappy action-game values: high accel, strong gravity, short coyote/buffer windows. */
export const MOVE = {
  /** Run speed (m/s). Decision #13 (playtest 2, 1b): 50% faster, 7.5 -> 11.25; Quick Run (x1.6) 18, glide (x1.3) 14.6. */
  runSpeed: 11.25,
  /**
   * Ground acceleration / braking (m/s^2), scaled with the run speed (70 / 90 at 7.5) so the times stay snappy:
   * 0 -> full run in 0.11 s (6-7 frames), a full stop in 0.08 s (5 frames, 0.47 m; was 0.31 m at 7.5).
   */
  groundAccel: 105,
  groundDecel: 135,
  /** Air control (m/s^2): kept, so wall kicks and the ledge / tower routes fly as before. */
  airAccel: 24,
  /** KH high jump (round 8): apex ~2.6 m (was 10.5 / 1.8 m). */
  jumpSpeed: 12.5,
  gravity: 30,
  turnRate: 16, // rad/s
  coyoteTime: 0.08,
  jumpBuffer: 0.12,
  /** Turn rate while a move tracks its target (rad/s): fast, but a sidestep can still dodge a slow lunge. */
  trackRate: 14,
  /** Braking inside a ground move once its root motion ends (m/s^2): lunges stop crisply. */
  moveBrake: 200,
  /** Braking inside an air move without root motion (m/s^2). */
  airBrake: 20,
  /** Fall speed that makes a landing "hard" (thud, dust). */
  hardLand: 14,
  /** Sideways speed that slips the hero off a dummy's head (m/s). */
  slideOff: 4,
};

/**
 * Hero hit reactions (phase 3). Every enemy hit interrupts for now (Surge light-hit armor is phase 4).
 * Knockback / launch / slam hits knock the hero down; everything else flinches.
 */
export const HERO = {
  /** Flinch length: the hit's stun clamped to this band (frames). */
  flinchMin: 12,
  flinchMax: 28,
  /** A knockdown pops the hero up at least this fast (m/s). */
  knockUp: 4,
  /** Frames lying down after a knockdown. */
  downFrames: 40,
  /** 0 HP (provisional sandbox rule): lies down ~2 s, then gets up with full HP. No game over. */
  koFrames: 120,
  getUpFrames: 24,
  /** Invulnerable frames after getting up (no stun-lock on wake-up). */
  wakeInvuln: 30,
  /** Braking of hit slides (m/s^2). */
  slideBrake: 25,
  /** Braking of the guard slide after a block (m/s^2): a claw nudges ~0.2 m, a shield bash ~1.5 m. */
  guardBrake: 12,
  /** Turn rate while guarding (rad/s): guard turns toward the lock target or the stick, never walks. */
  guardTurnRate: 10,
  /** Round 11: how fast a holding move (throws, grapple follow-ups) turns the hero with his lock target (rad/s). */
  grappleTurnRate: 7,
  /** Gauntlets: an attack on a staggered enemy within this reach (plus its radius) grabs it. */
  grabReach: 1.6,
  /** A deck slot pressed while the hero is busy is used within this many frames, if he frees up. */
  slotBuffer: 12,
};

/** KH mobility (decision round 8): double jump, glide, Quick Run, air guard hang, magnetism. */
export const MOBILITY = {
  /** Air jumps per airtime (landing resets) and the air jump's launch speed (+~1.8 m). */
  airJumps: 1,
  airJumpSpeed: 10.5,
  /** Glide (hold Jump after the air jump while falling): max fall speed, air speed x run speed, air accel. */
  glideFall: 2,
  glideSpeed: 1.3,
  glideAccel: 40,
  /** Quick Run: hold Rush at least `rushHold` frames while moving -> x`rushRun` run speed (the dodge roll is its burst). */
  rushRun: 1.6,
  rushHold: 8,
  /** Quick Run acceleration (m/s^2): scaled with the run speed (60 at 7.5), out of the dodge's 14 m/s to 18 in 0.04 s. */
  rushAccel: 90,
  /** Air guard: raising it hangs the hero this many frames (once per airtime), then a slow drift down (m/s). */
  airGuardHang: 18,
  airGuardDrift: 1.5,
  /** KH magnetism: combo attacks slide into reach of a target up to this far (m), at this speed, for at most this many frames. */
  magnetRange: 7,
  magnetSpeed: 20,
  magnetFrames: 16,
  /** Vertical homing toward an airborne target during an air attack's slide (m/s cap). */
  magnetRise: 8,
};

/**
 * Wall kick-jump and ledge grab (field scene, decision round 9, "Wall jumps / hangs"): pressing Jump in
 * the air near a wall kicks off it (up + away); the kick restores nothing else (no extra air jump), so a
 * couple of kicks between two close walls (or repeated kicks up one wall) are the whole trick. Falling or
 * rising next to a reachable ledge top grabs it automatically; Jump climbs up, moving away or guarding
 * drops, the stick along the ledge shimmies (round 11). Every kick lifts fully (round 11). Raycasts (src/sim/wallSense.ts) query the same static Havok world the character controller
 * walks on, so this works on any wall collider (the field's ruins, or the training arena's ring).
 */
export const WALL_KICK = {
  /** How close (m, from chest height) a wall must be to kick off. */
  range: 0.9,
  /** Kick velocity: away from the wall (m/s) and upward (m/s). */
  away: 6,
  up: 9.5,
  /** Frames before any wall can be kicked again (a chained kick needs to reach the other side first). */
  cooldown: 10,
  /** Frames the view shows the kick pose. Every kick lifts fully, the same wall again too (decision round 11). */
  poseFrames: 10,
};
export const LEDGE = {
  /** Heights (m, above the feet) the forward probes check for a wall face, highest first: a thin ledge
   *  (a shelf slab, a roof edge) is found at any hand height, not only when one fixed probe lines up. */
  probeHeights: [2.1, 1.75, 1.4, 1.05] as readonly number[],
  forwardRange: 0.9,
  /** A ledge top must be this far above the feet to grab (below reachLo it is just a step; the character
   *  controller walks up those). Above reachHi it is out of reach from a jump. */
  reachLo: 0.7,
  reachHi: 2.5,
  /** How far below the ledge top the hero hangs (feet position): arms up, the hands on the top (round 11 review: at 1.55 they floated half a metre over it). */
  hangDrop: 1.9,
  /** Frames the climb-up root motion takes. */
  climbFrames: 18,
  /** How far past the edge the climb ends (m, feet), unless the ledge is shallower (then short of its back wall). */
  climbIn: 0.85,
  /**
   * The climb never ends inside a solid (playtest 2 #6: a merlon beside the gap he grabbed): its end slides at most
   * this far along the ledge (m), or comes less far in, to where he stands clear; nowhere clear, no grab.
   */
  fitSlide: 0.6,
  /** Frames after letting go of a ledge before any ledge can be grabbed again (no instant re-grab). */
  regrab: 20,
  /**
   * Shimmy (decision round 11): the stick along the ledge moves the hang sideways at this speed (m/s,
   * full stick), stopping where the ledge ends, turns a corner, or runs into a wall across it.
   */
  shimmySpeed: 1.7,
  /** Stick share along the ledge needed to shimmy (below it, and while pushing away drops, the hero just hangs). */
  shimmyStick: 0.35,
};

/**
 * Dodge roll (decision round 8): tap Rush (X / L3) on the ground. A fast dash in the stick direction
 * (camera-relative; backward without stick), invulnerable for the first `invuln` frames. It can cancel
 * neutral, the charge stance, the guard, a run, or an attack's recovery once its hits connected; not while
 * hurt / KO or in the air. Holding Rush past `rushHold` while moving flows from the dash into Quick Run.
 * An enemy hit or shot that would have landed during the invulnerable frames is a perfect dodge.
 */
export const DODGE = {
  frames: 21,
  invuln: 15,
  /**
   * Dash speed (m/s) for `dashFrames`, then `recoverSpeed` until the end. Decision 12a: 50% faster with the run
   * (14 / 3 -> 21 / 4.5, 3.8 -> 5.7 m a roll), so a roll out of a run (11.25 m/s) does not brake: 1.87x the run again.
   */
  dash: 21,
  dashFrames: 15,
  recoverSpeed: 4.5,
  /**
   * Perfect dodge (review of decision 12a: a faster roll, not a harder perfect dodge): a hit or shot reaching the
   * body OR where the 14 m/s roll would have him (the roll's start + the distance rolled x this) during the
   * invulnerable frames counts, so the windows stay the 14 m/s ones (claw 5 frames sideways / 2 away, bullet
   * 1.5 m sideways / 3 m away: tests/dodge-window.test.ts).
   */
  perfectPace: 14 / 21,
  /** Perfect dodge: slow-mo frames signalled to the loop (World.slowMo) and style points. */
  slowMo: 30,
  style: 30,
};

/**
 * Steps and floor contact (round 12, playtest-2 #5): the hero walks up box steps like the enemies do (ground.ts
 * STEP_UP), and rides the terrain at his capsule's resting height instead of being pushed into slopes.
 */
export const STEP = {
  /** Highest box step he walks up (m): the rampart stair (0.55), the bridge deck's lip (0.35). Under the Moon Gate's
   *  1.2 m rows and LEDGE.reachLo (0.7), so those stay a climb. */
  up: STEP_UP,
  /** A step's top must go on this far past its edge along the run (m), and STEP.side either side of the line a
   *  STEP.side past the edge: a box thinner than ~0.4 m (the bridge rails, 0.3 m) fails one at any angle. */
  depth: 0.4,
  side: 0.25,
  /** How far ahead of his axis the step probe looks (m): the controller stops the capsule ~0.52 m off a face. */
  reach: 0.65,
  /** A box top holds him up while its edge is within this of his axis (m): Havok's capsule rests on an edge up to
   *  r sin 60 = 0.35 from its axis (the controller keeps ~0.5 from a face, so touching a box's side never counts). */
  support: 0.35,
  /**
   * Landing from the air, a box top holds him only while its edge is within this of his axis (m), his round
   * bottom on it within ~35 deg of straight down: a 0.15 m shelf (a sealed gate's top under its lintel) caught a
   * double jump on the capsule's side and he climbed out of the sealed courtyard from there. Less sits him
   * down, more slides him off the edge.
   */
  land: 0.2,
  /** ...and a step he walks onto holds him up from where the point this far ahead along his run reaches it (m),
   *  his axis still over the tread below. */
  supportAhead: 0.3,
  /** Clearance kept between the capsule's round bottom and a slope (m). */
  gap: 0.02,
  /** The capsule rests this high over a box top (m): the controller's own contact distance. */
  boxGap: 0.05,
  /** ...and this high while walking onto one, his axis short of its edge (m): clear of the edge's corner, which
   *  otherwise bent the run upward like a ramp and threw him off the step. */
  edgeGap: 0.16,
  /** Walking onto a step, the feet (pos.y) go up when this point ahead of the axis is over it: the boot at the riser. */
  toe: 0.3,
  /** The feet move at most this far a sim step up or down onto / off a box (m): a 0.55 m stair step in two frames. */
  feetStep: 0.35,
};

const HEIGHT = 1.8;
const RADIUS = 0.4;
const DOWN = new Vector3(0, -1, 0);
const GRAVITY_VEC = new Vector3(0, -MOVE.gravity, 0);
/** Scratch: controller centre, the velocity handed to the controller, probe origin / direction. */
const CENTER = new Vector3();
const CC_VEL = new Vector3();
const PROBE_FROM = new Vector3();
const PROBE_DIR = new Vector3();
/** Scratch for integrate's push out of solids: the controller's position before the step, after it, its velocity. */
const PREV_XZ = { x: 0, z: 0 };
const OUT_POS = new Vector3();
const OUT_VEL = new Vector3();
/** Player.fitClimb: the shallower climb ends it tries (m in from the edge), and its slide step along the ledge (m). */
const FIT_DEPTHS = [0.6, 0.4, 0.2] as const;
const FIT_STEP = 0.05;
/** Within this height above the floor (m) the hero counts as standing on it. */
const FLOOR_SNAP = 0.03;
/** Height above the floor where Havok's character controller can come to rest while descending (m). */
const CC_REST = 0.16;
/** Scratch terrain normal and slopes (the slope rules, sim/slope.ts). */
const SLOPE_N = { x: 0, y: 1, z: 0 };
const SLOPE_HERE = freshSlope();
const SLOPE_AHEAD = freshSlope();
/** Guard stance: rooted in place, gravity as usual. */
const GUARD_MOTION: FighterMotion = { forward: null, up: null, gravity: 1, rooted: true, snap: false, track: false, moveScale: 1 };

/**
 * Body state for poses. airJump = rising after the double jump; glide = gliding; rush = Quick Run on the
 * ground; dodge = rolling; wallKick = just kicked off a wall; hang = holding a grabbed ledge; shimmy =
 * hanging and moving along the ledge (round 11); climb = the brief root motion up onto a grabbed ledge.
 */
export type PlayerMotion = "idle" | "run" | "jump" | "fall" | "airJump" | "glide" | "rush" | "dodge" | "wallKick" | "hang" | "shimmy" | "climb";

type Support = ReturnType<PhysicsCharacterController["checkSupport"]>;

/** What the player's step needs from the world. */
export interface PlayerStepCtx {
  lock: Target | null;
  /** Everything hittable (the hero slips off their heads). */
  targets: readonly Target[];
  /** Aim target when unlocked: soft target, else the nearest enemy in front within the gap-closer range. */
  auto: Target | null;
  emit(e: GameEvent): void;
  spawn(kind: ProjectileKind, move: MoveDef, use: number): void;
  /** A gun fired (the world aims and spawns the shot from that hand's muzzle: the twin pistols alternate). */
  shoot(charged: boolean, hand: GunHand): void;
  /** A move's effect frame (heal, item, reaction strike). */
  effect(id: string, move: MoveDef): void;
  /** A holding move lets its grabbed victim go. */
  release(move: MoveDef): void;
  /** A holding move strikes its victim without letting go (round 9 ground slam). */
  heldHit?(move: MoveDef, index: number): void;
  /** Sim frame (muzzle flash timing). */
  frame: number;
  /** Burst escape (round 9): spend one Trigger Surge bar; false = not enough meter (refused). */
  burst(): boolean;
  /** The target in the hero's grip (round 11: grapple moves never turn toward it), or null. */
  heldId?: number | null;
}

/**
 * The hero's body: camera-relative movement and jumping on top of Havok's character controller
 * (which resolves collisions with the arena and dummies), driven by the combat Fighter while a move
 * runs (root motion, air hang, launcher follow, plunge, auto-aim facing). Phase 3 adds the guard
 * stance and hit reactions (flinch, knockdown, 0 HP knockout).
 */
export class Player {
  readonly radius = RADIUS;
  readonly height = HEIGHT;
  /** Feet position. */
  readonly pos = new Vector3();
  /** Feet position at the start of the current step (render interpolation). */
  readonly prevPos = new Vector3();
  readonly vel = new Vector3();
  yaw = 0;
  grounded = false;
  motion: PlayerMotion = "idle";
  /** Combat state for the view / HUD (move, frame, charge). */
  readonly combat: FighterView = freshFighterView();
  /** This step's stick direction in world space (camera-relative; round 9: the giant swing lets go that way). */
  readonly wish = { x: 0, z: 0 };
  /** Guard state for the view / HUD (phase 3). */
  readonly guard: GuardView = { up: false, held: 0, lastPerfect: -1, air: false };
  /** Hit reaction state for the view (reaction "flinch" / "stagger" / "knockback", down, getUp). */
  readonly hurt: HurtView = freshHurtView();
  readonly fighter = new Fighter(BLADE, this.combat);
  hp = 100;
  hpMax = 100;
  /** 0 HP knockout running: lying down, gets up with full HP. */
  ko = false;
  /** Invulnerable frames left after getting up. */
  invuln = 0;
  /** Magic points (spells). */
  readonly mp = new MpMeter();
  /** Item counts (items deck). */
  readonly items = new ItemBag();
  /** Deck state for the HUD (open deck, slots, costs / counts, usable). */
  readonly deck: DeckView = freshDeckView();
  /** Twin pistols (Shoot): trigger logic + view. */
  readonly guns = new Guns();
  /** Trigger Surge running (set by the world each step): faster moves, light-hit armor. */
  surgeActive = false;
  /** Move speed while surging (SurgeDef.attackSpeed, set by the world). */
  surgeSpeed = 1;
  /** Hitstop frames left: the body and its move stand still. */
  freeze = 0;
  /** Air jumps used this airtime (0 or 1); landing resets it. */
  airJumps = 0;
  /** The 4 magic deck slots (each of the 7 known spells, or empty), from World.setSpellLoadout. */
  spellLoadout: LoadoutSlot[] = [...MAGIC_SLOTS];
  /** Equipped abilities and AP (World.equipAbility / unequipAbility). */
  readonly abilitySet = new AbilitySet();
  readonly abilities: AbilitiesView = this.abilitySet.view;
  private readonly decks = new Decks();
  /** Dodge roll state for the view: rolling, invulnerable frames left, frame of the roll. */
  readonly dodge = { active: false, invuln: 0, frame: 0 };
  /** The current roll already scored a perfect dodge (one per roll). */
  dodgePerfected = false;
  /**
   * Attack or heavy pressed during the roll, the latest (user decision "Remember any press"): pressed for him on the
   * step the roll ends, with that step's stick and lock. Anything else that ends the roll drops it (endDodge).
   */
  private rollPress: "attack" | "heavy" | null = null;
  private readonly dodgeDir = { x: 0, z: 1 };
  /** Where the roll started, and the perfect-dodge ghost on its line (`dodgeGhost`, DODGE.perfectPace). */
  private readonly dodgeFrom = new Vector3();
  private readonly ghost = { pos: new Vector3(), radius: RADIUS, height: HEIGHT };
  private airJumpRising = false;
  private gliding = false;
  /** Quick Run: running with Rush held; frames Rush has been held. */
  private rushing = false;
  private rushHeld = 0;
  /** Left the ground while rushing: air control keeps the rush speed until landing. */
  private rushAir = false;
  /** Air guard hang frames left, and whether this airtime's hang is spent. */
  private airHang = 0;
  private airHangUsed = false;
  /** KH magnetism: sliding into reach of `target` (stop at `stop` m) before the swing. */
  private magnet: { target: Target; stop: number } | null = null;
  /**
   * Round 11 grapple facing: the lock target the hero turns with while a holding move runs, fixed when the hold
   * starts and changed only by a lock press or a deliberate switch (wheel / flick), never by the lock hopping to a
   * bystander when its target dies. undefined = not holding; null = no lock. The world's aimed throws use it too.
   */
  grappleLock: number | null | undefined = undefined;
  /** Whip reel (round 9): flying to `target` on the lash, stopping `gap` m from its body; the move holds its frame meanwhile. */
  private reel: { target: Target; gap: number; dist: number } | null = null;
  private pendingSlot: { deck: DeckName; slot: number; left: number } | null = null;
  /** Burst escape press kept this many frames (pressed in hitstop, or while it cannot fire yet). */
  private burstBuffer = 0;
  private coyote = 0;
  private jumpBuffer = 0;
  /** Touched the floor at the end of the last step (the fighter hears about it next step). */
  private justLanded = false;
  /** Standing on the terrain, not on a box top: the slope rules and the ride over slopes apply (round 12). */
  private onTerrain = true;
  /** Momentum for steep banks (sim/slope.ts climbLimit): the horizontal speed brought off walkable ground (m/s). */
  private climbRef = 0;
  /** Horizontal velocity at the end of the previous step (the steep-slope decay works from it). */
  private prevVx = 0;
  private prevVz = 0;
  /** Sliding back down a bank too steep to hold him, not running down it (shown standing, not running backwards). */
  private slipping = false;
  /** This step's run target speed before any slope slowed it (0 when not running freely): caps climbRef. */
  private driveSpeed = 0;
  private readonly cc: PhysicsCharacterController;
  /** Horizontal slide from a hit or a blocked hit (m/s), braked by HERO.slideBrake. */
  private readonly knock = { x: 0, z: 0 };
  /** In the air from a knockdown hit: lands lying down. */
  private knocked = false;
  private downLeft = 0;
  private getUpLeft = 0;
  /** Frames since the guard last dropped (perfect-guard re-arm). */
  private guardDownFor: number = GUARD.rearm;
  private guardPerfectOk = false;
  private readonly scene: Scene;
  /** The floor API (sim/ground.ts): flat y = 0 on the arena; the field's terrain plus ruin / tower tops. */
  private readonly ground: Ground;
  /** Wall kick-jump / ledge grab (field scene). */
  private hanging = false;
  private climbing = 0;
  private wallKickCd = 0;
  private wallKickPose = 0;
  /** Frames left before a ledge can be grabbed again after letting go. */
  private ledgeCd = 0;
  private readonly hangNormal = { x: 0, z: 1 };
  /** The grabbed ledge's top (world y) and how far onto it the climb ends (m). */
  private hangTop = 0;
  private hangDepth = 0.2;
  /**
   * Ledge shimmy for the view: direction this step (-1 = to the hero's left, 1 = right, 0 = still) and the
   * distance shimmied since the grab (m), which drives the hand-over-hand cycle.
   */
  readonly shimmy = { dir: 0, dist: 0 };
  private readonly ledgeView = { on: false, top: 0, nx: 0, nz: 1 };

  /** The ledge being held, for the view (the hands grip its lip): on = hanging; top = its height; n = its face normal (toward the hero). */
  get ledge(): { readonly on: boolean; readonly top: number; readonly nx: number; readonly nz: number } {
    const v = this.ledgeView;
    v.on = this.hanging;
    v.top = this.hangTop;
    v.nx = this.hangNormal.x;
    v.nz = this.hangNormal.z;
    return v;
  }
  private readonly climbFrom = new Vector3();
  private readonly climbTo = new Vector3();
  /** fitClimb's answer: where the climb ends (x, z) and how far in it came (m). */
  private readonly climbFit = { x: 0, z: 0, depth: 0 };
  /** Scratch for the wall probes (they run every airborne step). */
  private readonly approach = { x: 0, z: 1 };
  private readonly wallHit = { x: 0, y: 0, z: 0, nx: 0, nz: 0, dist: 0 };

  constructor(scene: Scene, spawn: Vector3, yaw = 0, ground: Ground = FLAT_GROUND) {
    this.scene = scene;
    this.ground = ground;
    this.pos.copyFrom(spawn);
    this.prevPos.copyFrom(spawn);
    this.yaw = yaw;
    this.grounded = spawn.y <= ground.floorAt(spawn.x, spawn.z, spawn.y) + FLOOR_SNAP;
    this.onTerrain = ground.floorAt(spawn.x, spawn.z, spawn.y) <= ground.terrainAt(spawn.x, spawn.z);
    this.cc = new PhysicsCharacterController(spawn.add(new Vector3(0, HEIGHT / 2, 0)), { capsuleHeight: HEIGHT, capsuleRadius: RADIUS }, scene);
    // the controller adds its capsule to the world as a body: on HERO_LAYER the static-only probes (the camera's
    // obstruction ray, the wall / ledge probes) never see it. In the static layer the camera ray, which starts
    // behind the hero while he runs at the camera, hit his own back and pulled the camera into his face
    // (playtest-2 #8). His own sweeps still collide with every layer (the filter's collide-with is unchanged).
    // Not BODY_LAYER: enemy capsules and the static world leave that layer out of what they collide with.
    this.cc.shape.filterMembershipMask = HERO_LAYER;
    this.seat(spawn.x, spawn.y, spawn.z);
    // Explosion ability: the ground-string finisher becomes the magic burst
    this.fighter.substitute = (m) => (this.abilitySet.has("explosion") && this.fighter.set.stepOf(m.id)?.last && !m.air ? EXPLOSION_MOVE : m);
  }

  /** Frees the character controller's Havok body, shape and query collectors (World.dispose; the physics engine must still be there). */
  dispose(): void {
    this.cc.dispose();
  }

  /** A hit reaction is running (flinch, guard-break stagger, knockdown, getting up). */
  get hurtActive(): boolean {
    return this.hurt.reaction !== null;
  }

  /** Enemy hits can land: not knocked down, getting up, knocked out, in wake-up frames, a reaction command or a dodge's invulnerable frames. */
  get vulnerable(): boolean {
    return !this.knocked && !this.hurt.down && this.getUpLeft === 0 && this.invuln === 0 && !this.ko && !this.fighter.move?.invuln && this.dodge.invuln === 0;
  }

  /** Knocked down / getting up / knocked out / waking: enemies hold their attacks (they keep attacking a dodging hero). */
  get downed(): boolean {
    return this.knocked || this.hurt.down || this.getUpLeft > 0 || this.invuln > 0 || this.ko;
  }

  /** In a dodge's invulnerable frames (hits that would land there are perfect dodges). */
  get dodging(): boolean {
    return this.dodge.active && this.dodge.invuln > 0;
  }

  /**
   * The perfect-dodge ghost while `dodging`: the hero's capsule on the roll's line where the 14 m/s roll would be
   * now (DODGE.perfectPace), at his height. The world counts a hit or shot on it (or on the body) as dodged.
   */
  get dodgeGhost(): { pos: Vector3; radius: number; height: number } {
    const k = DODGE.perfectPace, f = this.dodgeFrom;
    this.ghost.pos.set(f.x + (this.pos.x - f.x) * k, this.pos.y, f.z + (this.pos.z - f.z) * k);
    return this.ghost;
  }

  /** Hanging from a ledge or climbing onto it: his moves do not run there (step() returns early). */
  get onLedge(): boolean {
    return this.hanging || this.climbing > 0;
  }

  /** A reaction command can start now: anything but reeling, knocked out, on a ledge or hitstop (it cuts any move short, KH-style). */
  get canAct(): boolean {
    return !this.hurtActive && this.freeze === 0 && !this.ko && !this.onLedge;
  }

  /** Start a move outside the combo graph (grab hold, reaction command); drops the guard and ends a dodge roll. */
  forceMove(m: MoveDef, emit: (e: GameEvent) => void): void {
    if (this.guard.up) this.dropGuard();
    if (this.dodge.active) {
      // a roll still running would carry him off the target he warped to, its move going on without him
      this.endDodge();
      this.vel.x = this.vel.z = 0; // the dash's speed is the roll's, not his
    }
    this.fighter.forceMove(m);
    emit({ type: "moveStart", actor: PLAYER_ID, move: m.id });
  }

  /** External x/z move (a zone seal clearing its doorway before it closes): keeps y, yaw and velocity, just moves the feet. */
  nudgeXZ(x: number, z: number): void {
    this.pos.x = x;
    this.pos.z = z;
    this.seat(x, this.pos.y, z);
  }

  /** Teleport next to a reaction target, keeping every other state. */
  warp(x: number, z: number, yaw: number): void {
    // on the ground: onto the floor at the destination (a target uphill would otherwise put the feet
    // inside the terrain); in the air: kept at its height, never below the floor there
    const floor = this.ground.floorAt(x, z, this.pos.y);
    this.pos.set(x, this.grounded ? floor : Math.max(floor, this.pos.y), z);
    if (this.grounded) this.onTerrain = floor <= this.ground.terrainAt(x, z);
    this.prevPos.copyFrom(this.pos);
    this.yaw = yaw;
    this.seat(x, this.pos.y, z);
  }

  /**
   * Puts the capsule under feet at `y` over (x, z): a hero standing on the terrain has his capsule's round bottom
   * resting on the slope, Ground.restLift above the ground under his axis (his feet, `pos`, stay on the ground).
   */
  private seat(x: number, y: number, z: number): void {
    const lift = !this.grounded ? 0 : this.onTerrain ? this.ground.restLift(x, z, RADIUS + STEP.gap) : STEP.boxGap;
    this.cc.setPosition(CENTER.set(x, y + lift + HEIGHT / 2, z));
  }

  heal(hp: number): void {
    this.hp = Math.min(this.hpMax, this.hp + Math.max(0, Math.round(hp)));
  }

  /** Sandbox reset: no move, charge, guard, hit reaction or pending deck use; blade in hand; full HP / MP; items refilled. Weapon and position kept. */
  resetCombat(): void {
    this.fighter.interrupt();
    this.fighter.dropBuffer();
    this.fighter.catchBlade();
    this.fighter.catchScythe();
    if (this.guard.up) this.dropGuard();
    this.guard.lastPerfect = -1;
    this.clearHurt();
    this.freeze = 0;
    this.pendingSlot = null;
    this.rollPress = null;
    this.refill();
  }

  /** Full HP / MP, items refilled, weapon kept. */
  refill(): void {
    this.hp = this.hpMax;
    this.mp.value = this.mp.max;
    this.items.refill();
    this.guns.reset();
    writeDeckView(this.deck, this.decks.open, this.mp, this.items, this.spellLoadout);
  }

  /** Guard state for the guard rule (combat/guard.ts). */
  guardInput(): GuardInput {
    return { up: this.guard.up, held: this.guard.held, canPerfect: this.guardPerfectOk };
  }

  step(input: InputFrame, dt: number, ctx: PlayerStepCtx): void {
    this.prevPos.copyFrom(this.pos);
    this.prevVx = this.vel.x;
    this.prevVz = this.vel.z;
    this.driveSpeed = 0;
    if (this.invuln > 0) this.invuln--;
    if (this.wallKickCd > 0) this.wallKickCd--;
    if (this.wallKickPose > 0) this.wallKickPose--;
    if (this.ledgeCd > 0) this.ledgeCd--;
    const f = this.fighter;
    this.mp.step(dt);
    f.speed = this.surgeActive ? this.surgeSpeed : 1;
    this.combat.surge = this.surgeActive;
    if (this.onLedge) {
      if (this.climbing > 0) this.stepClimb(ctx);
      else this.stepHang(input, dt, ctx);
      this.stepGuns(input, ctx, false);
      // the decks follow their keys here too (nothing is cast: useSlot is not reached)
      this.stepDecks(input, ctx);
      writeDeckView(this.deck, this.decks.open, this.mp, this.items, this.spellLoadout);
      return;
    }

    // camera-relative wish direction
    const cy = input.cameraYaw;
    const wishX = Math.cos(cy) * input.moveX + Math.sin(cy) * input.moveY;
    const wishZ = -Math.sin(cy) * input.moveX + Math.cos(cy) * input.moveY;
    const wishLen = Math.hypot(wishX, wishZ);
    this.wish.x = wishX;
    this.wish.z = wishZ;

    // command context for an attack press: lock direction (or, holding a grab, the stick against the
    // facing: pull back = suplex), far gap-closer, grab on a staggered target
    const lock = ctx.lock;
    const holding = f.move?.holds === true;
    const ref = lock ? { x: lock.pos.x - this.pos.x, z: lock.pos.z - this.pos.z } : holding ? forwardOf(this.yaw) : null;
    const dir = ref ? directionCommand({ x: wishX, z: wishZ }, ref) : null;
    const far = !lock && ctx.auto !== null && flatDist(this.pos, ctx.auto.pos) > f.set.timing.farMin;
    const aimT = lock ?? ctx.auto;
    const grab = aimT !== null && aimT.alive && aimT.hurt.reaction === "stagger" && flatDist(this.pos, aimT.pos) <= aimT.radius + HERO.grabReach;

    this.stepDecks(input, ctx);
    // burst escape (guard + heavy): a heavy press with the guard held is the burst, never a heavy attack
    const burstPress = input.pressed.heavy && input.held.guard;
    const heavyPressed = input.pressed.heavy && !burstPress;
    if (burstPress) this.burstBuffer = BURST.buffer;
    else if (this.burstBuffer > 0 && (!input.held.guard || this.freeze === 0)) this.burstBuffer--;
    if (this.dodge.active) this.noteRollPress(input.pressed.attack, heavyPressed);
    if (this.freeze > 0) {
      this.freeze--;
      if (!this.dodge.active) f.frozenStep({attackPressed: input.pressed.attack, attackHeld: input.held.attack, dir, far, grab, heavyPressed, heavyHeld: input.held.heavy });
      if (input.pressed.jump) this.jumpBuffer = MOVE.jumpBuffer;
      this.stepGuns(input, ctx, false);
      return;
    }
    if (this.hurtActive) {
      // round 11: the burst no longer breaks a flinch / guard-break stagger (or a knockdown): a press is refused
      // with the deny feedback (once per press, also one pressed during the hitstop) and not kept for later
      if (this.burstBuffer > 0) ctx.emit({ type: "castFail", reason: "stunned", slot: "burst" });
      this.burstBuffer = 0;
    } else if (this.burstBuffer > 0 && input.held.guard && this.tryBurst(ctx)) {
      // burst escape: cuts through any of the hero's own moves
    }
    if (this.hurtActive) {
      this.stepHurt(dt, ctx);
      this.stepGuns(input, ctx, false);
      writeDeckView(this.deck, this.decks.open, this.mp, this.items, this.spellLoadout);
      return;
    }

    const support = this.cc.checkSupport(dt, DOWN);
    const landed = this.justLanded;
    this.justLanded = false;
    this.coyote = this.grounded ? MOVE.coyoteTime : Math.max(0, this.coyote - dt);
    this.jumpBuffer = input.pressed.jump ? MOVE.jumpBuffer : Math.max(0, this.jumpBuffer - dt);

    // Ledge grab (field scene): automatic when falling or rising next to a reachable ledge top, never
    // mid-move (a launcher follow, a holding grab, magnetism) so it cannot steal a combo's air time.
    if (!this.grounded && this.ledgeCd === 0 && !f.move && !f.charging && !this.guard.up && !this.dodge.active && !this.magnet && this.tryLedgeGrab(ctx)) {
      this.stepGuns(input, ctx, false);
      return;
    }

    // weapon swap at any moment (round 8): the running move plays on, the next attack continues with the new weapon
    if ((input.pressed.swapNext || input.pressed.swapPrev) && !holding) {
      const i = MELEE.indexOf(f.set as (typeof MELEE)[number]);
      const next = MELEE[(i + (input.pressed.swapNext ? 1 : MELEE.length - 1)) % MELEE.length]!;
      if (f.swap(next)) ctx.emit({ type: "weaponSwap", weapon: next.weapon });
    }
    // gun cycle (R, round 9): any time; a charge in progress is dropped
    if (input.pressed.gunNext && GUN_ORDER.length > 1) {
      const gv = this.guns.view;
      gv.gun = GUN_ORDER[(GUN_ORDER.indexOf(gv.gun) + 1) % GUN_ORDER.length]!;
      this.guns.reset();
      ctx.emit({ type: "gunSwap", gun: gv.gun });
    }
    // dodge roll: a Rush press on the ground (tap = roll; held past rushHold while moving = roll into Quick Run).
    // Quick Run (Shift, decision 2a) never rolls; held during a roll it ends the roll after the dash, like a held Rush.
    this.rushHeld = input.held.rush ? this.rushHeld + 1 : 0;
    const runHeld = input.held.quickRun || (input.held.rush && this.rushHeld >= MOBILITY.rushHold);
    this.advanceDodge(wishLen, runHeld);
    if (input.pressed.rush && this.canDodge()) {
      this.startDodge(wishX, wishZ, wishLen, lock, ctx);
      this.noteRollPress(input.pressed.attack, heavyPressed); // pressed on the very step the roll starts
    }
    const rolling = this.dodge.active;
    // the roll is over (or there was none): the press it kept goes out below, or is spent by the guard coming up
    const kept = rolling ? null : this.rollPress;
    if (!rolling) this.rollPress = null;
    if (!rolling) this.useSlot(ctx);

    // human shield (round 9): guard while holding a grabbed enemy lifts it up in front (a guard never drops a hold)
    if (input.pressed.guard && !rolling && f.move?.id === HOLD) {
      const shield = f.moveSet.moves.get(SHIELD_MOVE);
      if (shield) this.forceMove(shield, ctx.emit);
    }

    let jumped = false;
    if (rolling) {
      if (landed) f.floatLeft = f.set.timing.floatBudget;
    } else if (this.updateGuard(input.held.guard)) {
      if (landed) f.floatLeft = f.set.timing.floatBudget;
    } else {
      f.step({ attackPressed: input.pressed.attack || kept === "attack", attackHeld: input.held.attack, grounded: this.grounded, landed, dir, far, grab, heavyPressed: heavyPressed || kept === "heavy", heavyHeld: input.held.heavy });
      for (const e of f.events) {
        switch (e.type) {
          case "moveStart":
            ctx.emit({ type: "moveStart", actor: PLAYER_ID, move: e.move.id });
            if (f.moveSet.magnet.has(e.move.id)) this.startMagnet(e.move, lock ?? ctx.auto);
            else this.endMagnet();
            break;
          case "swing":
            ctx.emit({ type: "swing", actor: PLAYER_ID, move: e.move.id, weapon: e.move.weapon, heavy: e.heavy });
            break;
          case "charge":
            ctx.emit({ type: "charge", actor: PLAYER_ID, level: e.level });
            break;
          case "follow":
            this.vel.y = e.up;
            jumped = true;
            ctx.emit({ type: "jump", actor: PLAYER_ID, pos: this.xyz() });
            break;
          case "spawn":
            ctx.spawn(e.kind, e.move, f.useId);
            break;
          case "effect":
            ctx.effect(e.id, e.move);
            break;
          case "release":
            ctx.release(e.move);
            break;
          case "heldHit":
            ctx.heldHit?.(e.move, e.index);
            break;
          case "landHit":
            break;
        }
      }
    }
    this.stepGuns(input, ctx, !rolling && !this.guard.up && !f.move?.holds && (!f.move || (f.landFrame < 0 && f.frame >= f.move.cancelFrom)));

    // Wall kick-jump (field scene): tried before the double jump, only in the air, only on a fresh Jump
    // press. Restores nothing else (no air jump spent), so it stacks with the double jump / glide.
    if (!jumped && this.jumpBuffer > 0 && this.coyote <= 0 && this.wallKickCd <= 0 && (this.guard.up || f.canInterrupt()) && !(rolling && this.dodge.frame < DODGE.dashFrames)) {
      const hit = this.tryWallKick(wishX, wishZ, wishLen);
      if (hit) {
        if (rolling) this.endDodge();
        if (this.guard.up) this.dropGuard();
        else if (f.move || f.charging) f.interrupt();
        this.endMagnet();
        this.jumpBuffer = 0;
        jumped = true;
        this.vel.x = hit.x * WALL_KICK.away;
        this.vel.z = hit.z * WALL_KICK.away;
        this.vel.y = WALL_KICK.up;
        this.yaw = Math.atan2(hit.x, hit.z);
        this.wallKickCd = WALL_KICK.cooldown;
        this.wallKickPose = WALL_KICK.poseFrames;
        this.grounded = false;
        this.coyote = 0;
        ctx.emit({ type: "wallKick", actor: PLAYER_ID, pos: this.xyz(), dir: { x: hit.x, y: 0, z: hit.z } });
      }
    }

    // jump: from neutral, the charge stance, the guard, or cancelling a move past its interrupt frame.
    // On the ground (or coyote time) the high jump; in the air the one air jump (DMC air hike after air attacks).
    if (!jumped && this.jumpBuffer > 0 && (this.guard.up || f.canInterrupt()) && !(rolling && this.dodge.frame < DODGE.dashFrames)) {
      if (rolling) this.endDodge();
      const ground = this.coyote > 0;
      if (ground || this.airJumps < MOBILITY.airJumps) {
        if (this.guard.up) this.dropGuard();
        else if (f.move || f.charging) f.interrupt();
        this.jumpBuffer = 0;
        jumped = true;
        if (ground) {
          this.vel.y = MOVE.jumpSpeed;
          this.rushAir = this.rushing;
          ctx.emit({ type: "jump", actor: PLAYER_ID, pos: this.xyz() });
        } else {
          this.vel.y = MOBILITY.airJumpSpeed;
          this.airJumps++;
          this.airJumpRising = true;
          ctx.emit({ type: "airJump", actor: PLAYER_ID, pos: this.xyz() });
        }
      }
    }
    if (jumped) {
      this.grounded = false;
      this.coyote = 0;
      this.endMagnet();
    }
    const guarding = this.guard.up;
    const mo = guarding ? GUARD_MOTION : f.motion(!this.grounded);
    this.stepGlideRush(input, wishLen, runHeld, jumped, guarding, ctx);

    // round 11 grapple facing: the lock the hero holds on to while a holding move runs (see grappleLock)
    if (!f.move?.holds) this.grappleLock = undefined;
    else if (this.grappleLock === undefined || input.pressed.lock || input.pressed.lockNext || input.pressed.lockPrev) this.grappleLock = lock?.id ?? null;
    // facing: attacks snap to the lock / auto target (or the stick) on their first frame, then track
    const aim = lock ?? ctx.auto;
    const sliding = this.dodgeVelocity(lock, dt) || this.magnetVelocity(dt) || this.reelVelocity(dt);
    if (sliding) {
      // dodge roll / KH magnetism: velocity and facing set by the slide
    } else if (guarding) {
      const want = lock ? yawTo(this.pos, lock.pos) : wishLen > 0.1 ? Math.atan2(wishX, wishZ) : null;
      if (want !== null) this.yaw += clampAngle(angleDiff(this.yaw, want), HERO.guardTurnRate * dt);
    } else if (mo.rooted) {
      if (mo.turn) {
        this.yaw += (mo.turn * Math.PI * dt) / 180; // a spinning hold (giant swing) turns the whole hero
      } else if (mo.trackLock) {
        // round 11: a holding move turns with the lock target (never toward the victim in hand, never a lock that hopped)
        if (lock && lock.alive && lock.id === this.grappleLock && lock.id !== ctx.heldId) this.yaw += clampAngle(angleDiff(this.yaw, yawTo(this.pos, lock.pos)), HERO.grappleTurnRate * dt);
      } else if (mo.snap) {
        if (aim) this.yaw = yawTo(this.pos, aim.pos);
        else if (wishLen > 0.1) this.yaw = Math.atan2(wishX, wishZ);
      } else if (mo.track && aim) {
        this.yaw += clampAngle(angleDiff(this.yaw, yawTo(this.pos, aim.pos)), MOVE.trackRate * dt);
      }
    } else {
      let wantYaw: number | null = null;
      // Quick Run faces the run direction even when locked (round 9, KH2); the next attack snaps back to the lock
      const running = (this.rushing || this.rushAir) && wishLen > 0.1;
      if (lock && !running) wantYaw = yawTo(this.pos, lock.pos);
      else if (wishLen > 0.1) wantYaw = Math.atan2(wishX, wishZ);
      if (wantYaw !== null) this.yaw += clampAngle(angleDiff(this.yaw, wantYaw), MOVE.turnRate * dt);
    }

    // horizontal: guard slide, root motion inside a move, otherwise the wish velocity (Quick Run / glide faster)
    if (sliding) {
      // set by the slide
    } else if (guarding) {
      this.brakeKnock(HERO.guardBrake * dt);
      this.vel.x = this.knock.x;
      this.vel.z = this.knock.z;
    } else if (mo.rooted) {
      if (mo.forward !== null) {
        const fw = forwardOf(this.yaw);
        this.vel.x = fw.x * mo.forward;
        this.vel.z = fw.z * mo.forward;
      } else {
        brake(this.vel, (this.grounded ? MOVE.moveBrake : MOVE.airBrake) * dt);
      }
    } else {
      let accel = this.grounded ? (wishLen > 0.01 ? MOVE.groundAccel : MOVE.groundDecel) : MOVE.airAccel;
      let speed = MOVE.runSpeed * mo.moveScale;
      if (this.rushing) {
        speed = MOVE.runSpeed * MOBILITY.rushRun;
        accel = MOBILITY.rushAccel;
      } else if (this.gliding) {
        speed = MOVE.runSpeed * MOBILITY.glideSpeed;
        accel = MOBILITY.glideAccel;
      } else if (!this.grounded && this.rushAir) {
        speed = MOVE.runSpeed * MOBILITY.rushRun;
      }
      // round 12: a run up a walkable slope is slower, more so the steeper the climb along it (sim/slope.ts)
      this.driveSpeed = speed * Math.min(1, wishLen);
      if (this.grounded && this.onTerrain && wishLen > 0.01) speed *= uphillScale(slopeOf(this.ground.normalAt(this.pos.x, this.pos.z, SLOPE_N), SLOPE_HERE), wishX / wishLen, wishZ / wishLen);
      const dx = wishX * speed - this.vel.x;
      const dz = wishZ * speed - this.vel.z;
      const dl = Math.hypot(dx, dz);
      const maxDelta = accel * dt;
      if (dl <= maxDelta) { this.vel.x += dx; this.vel.z += dz; }
      else { this.vel.x += (dx / dl) * maxDelta; this.vel.z += (dz / dl) * maxDelta; }
    }

    // vertical
    if (jumped || sliding) {
      // velocity already set by the jump / launcher follow / magnetism slide
    } else if (guarding && !this.grounded) {
      // air guard: a brief hang when raised, then a slow drift down
      if (this.airHang > 0) {
        this.airHang--;
        this.vel.y = 0;
      } else {
        this.vel.y = Math.max(this.vel.y - MOVE.gravity * dt, -MOBILITY.airGuardDrift);
      }
    } else if (mo.up !== null) {
      this.vel.y = mo.up;
    } else if (this.grounded) {
      this.vel.y = 0;
    } else {
      this.vel.y -= MOVE.gravity * mo.gravity * dt;
      if (this.gliding) this.vel.y = Math.max(this.vel.y, -MOBILITY.glideFall);
    }

    const want = sliding ? Math.hypot(this.vel.x, this.vel.z) : 0;
    this.slopeRules(dt, jumped);
    const land = this.integrate(dt, support, jumped, ctx.targets);
    if (sliding && Math.hypot(this.vel.x, this.vel.z) < want * 0.3) {
      this.endMagnet(); // blocked on the way: swing from here
      this.endReel();
    }
    if (guarding) {
      this.knock.x = this.vel.x;
      this.knock.z = this.vel.z;
      this.combat.state = "guard";
    }
    if (land.landed) {
      this.justLanded = true;
      ctx.emit({ type: "land", actor: PLAYER_ID, pos: this.xyz(), hard: f.move?.landHit !== undefined || land.fall > MOVE.hardLand });
    }
    this.afterMove();
    writeDeckView(this.deck, this.decks.open, this.mp, this.items, this.spellLoadout);
  }

  /** Landing resets and the motion label (airJump / glide / rush on top of idle / run / jump / fall). */
  private afterMove(): void {
    if (this.grounded) {
      this.airJumps = 0;
      this.airHang = 0;
      this.airHangUsed = false;
      this.airJumpRising = false;
      this.gliding = false;
      this.rushAir = false;
    } else if (this.airJumpRising && this.vel.y <= 0) {
      this.airJumpRising = false;
    }
    this.guard.air = this.guard.up && !this.grounded;
    if (this.dodge.active) this.motion = "dodge";
    else if (this.wallKickPose > 0) this.motion = "wallKick";
    else if (!this.grounded) {
      if (this.gliding) this.motion = "glide";
      else if (this.airJumpRising) this.motion = "airJump";
    } else if (this.rushing && !this.slipping) {
      this.motion = "rush";
    }
    this.combat.magnet = this.magnet !== null;
  }

  /** Dodge from neutral / charge / guard / a run, or an attack's recovery once it connected; on the ground, not reeling. */
  private canDodge(): boolean {
    const f = this.fighter;
    if (!this.grounded || this.hurtActive || this.ko || this.dodge.active || this.freeze > 0) return false;
    const m = f.move;
    if (!m) return true;
    if (m.invuln || m.holds) return false;
    return f.connected && (f.landFrame >= 0 || f.frame >= hitsEnd(m));
  }

  private startDodge(wishX: number, wishZ: number, wishLen: number, lock: Target | null, ctx: PlayerStepCtx): void {
    const f = this.fighter;
    if (this.guard.up) this.dropGuard();
    if (f.move || f.charging) f.interrupt();
    f.dropBuffer();
    this.endMagnet();
    this.rushing = false;
    const back = forwardOf(this.yaw);
    const x = wishLen > 0.1 ? wishX / wishLen : -back.x;
    const z = wishLen > 0.1 ? wishZ / wishLen : -back.z;
    this.dodgeDir.x = x;
    this.dodgeDir.z = z;
    const d = this.dodge;
    d.active = true;
    d.frame = 0;
    d.invuln = DODGE.invuln;
    this.dodgePerfected = false;
    this.rollPress = null;
    this.dodgeFrom.copyFrom(this.pos);
    if (!lock && wishLen > 0.1) this.yaw = Math.atan2(x, z);
    ctx.emit({ type: "dodge", actor: PLAYER_ID, pos: this.xyz(), dir: { x, y: 0, z } });
  }

  /** One frame of the roll: invulnerability runs out, the roll ends, or it flows into Quick Run (`runHeld` while moving). */
  private advanceDodge(wishLen: number, runHeld: boolean): void {
    const d = this.dodge;
    if (!d.active) return;
    d.frame++;
    d.invuln = Math.max(0, DODGE.invuln - d.frame);
    if (d.frame >= DODGE.frames || (d.frame >= DODGE.dashFrames && runHeld && wishLen > 0.1)) {
      const press = this.rollPress;
      this.endDodge();
      this.rollPress = press; // the roll ran its course: step() lets the press out now
    }
  }

  /** The roll is over, or cut off (a hit, a jump, a reaction, a teleport: whatever cut it also drops the press it kept). */
  private endDodge(): void {
    const d = this.dodge;
    d.active = false;
    d.invuln = 0;
    d.frame = 0;
    this.rollPress = null;
  }

  /** An attack / heavy press during a roll: the latest is the one that comes out (both at once: the attack, as standing). */
  private noteRollPress(attack: boolean, heavy: boolean): void {
    if (attack) this.rollPress = "attack";
    else if (heavy) this.rollPress = "heavy";
  }

  /** Roll velocity (dash, then a short recovery); a locked hero keeps facing the target. */
  private dodgeVelocity(lock: Target | null, dt: number): boolean {
    const d = this.dodge;
    if (!d.active) return false;
    const speed = d.frame < DODGE.dashFrames ? DODGE.dash : DODGE.recoverSpeed;
    this.vel.x = this.dodgeDir.x * speed;
    this.vel.z = this.dodgeDir.z * speed;
    this.vel.y = this.grounded ? 0 : this.vel.y - MOVE.gravity * dt;
    if (lock) this.yaw += clampAngle(angleDiff(this.yaw, yawTo(this.pos, lock.pos)), MOVE.turnRate * dt);
    return true;
  }

  /**
   * Glide (hold Jump after the air jump while falling, free) and Quick Run while moving on the ground, free:
   * `runHeld` = Shift (Quick Run at once, decision 2a) or Rush held at least rushHold frames (the dodge roll
   * it starts with is its burst). Shift while standing still does nothing.
   */
  private stepGlideRush(input: InputFrame, wishLen: number, runHeld: boolean, jumped: boolean, guarding: boolean, ctx: PlayerStepCtx): void {
    const f = this.fighter;
    const free = !f.move && !f.charging && !guarding && !this.dodge.active;
    this.gliding = free && !jumped && !this.grounded && this.airJumps >= MOBILITY.airJumps && input.held.jump && this.vel.y <= 0;
    const run = free && !jumped && this.grounded && runHeld && wishLen > 0.1;
    if (run && !this.rushing) ctx.emit({ type: "rush", actor: PLAYER_ID, pos: this.xyz() });
    this.rushing = run;
  }

  /**
   * KH magnetism: a combo attack starting within MOBILITY.magnetRange of the target but out of the move's
   * reach holds its first frame while the hero slides in (air attacks also home vertically).
   */
  private startMagnet(m: MoveDef, t: Target | null): void {
    this.endMagnet();
    if (!t || !t.alive) return;
    if (!this.grounded && !t.hurt.airborne && t.pos.y - this.ground.floorAt(t.pos.x, t.pos.z, t.pos.y) < 0.5) return; // air attacks home on airborne / hovering targets only
    if (this.grounded) {
      // a ground attack only slides at a target its hit band can reach (not a wisp hovering overhead)
      const band = moveBand(m);
      if (band.hi < t.pos.y - this.pos.y || band.lo > t.pos.y - this.pos.y + t.height) return;
    }
    const d = flatDist(this.pos, t.pos);
    const stop = Math.max(t.radius + RADIUS + 0.15, moveReach(m) * 0.8 + t.radius * 0.5);
    if (d > MOBILITY.magnetRange || d <= stop + 0.25) return;
    this.magnet = { target: t, stop };
    this.fighter.stall = MOBILITY.magnetFrames;
  }

  /** Sets the slide velocity and facing; false when not sliding (or the slide just ended). */
  private magnetVelocity(dt: number): boolean {
    const mg = this.magnet;
    const f = this.fighter;
    if (!mg) return false;
    const t = mg.target;
    if (!f.move || f.frame > 0 || f.stall <= 0 || !t.alive) {
      this.endMagnet();
      return false;
    }
    const dx = t.pos.x - this.pos.x;
    const dz = t.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const remaining = d - mg.stop;
    if (remaining <= 0.02) {
      this.endMagnet();
      return false;
    }
    const speed = Math.min(MOBILITY.magnetSpeed, remaining / dt);
    this.vel.x = (dx / d) * speed;
    this.vel.z = (dz / d) * speed;
    this.yaw = Math.atan2(dx, dz);
    if (this.grounded) {
      this.vel.y = 0;
    } else {
      const dy = t.pos.y + t.height * 0.5 - (this.pos.y + HEIGHT * 0.5);
      this.vel.y = Math.max(-MOBILITY.magnetRise, Math.min(MOBILITY.magnetRise, dy * 6));
    }
    return true;
  }

  private endMagnet(): void {
    if (!this.magnet) return;
    this.magnet = null;
    this.fighter.stall = 0;
  }

  /** Whip reel target id while the hero flies to it on the lash (the view keeps the whip taut to it), else null. */
  get reelTarget(): number | null {
    return this.reel?.target.id ?? null;
  }

  /**
   * Whip reel (round 9, HitDef.reel): the latch connected, so the hero flies to `t` (at most `frames`
   * frames, stopping `gap` m from its body, in 3D so an airborne target pulls him up) while the move
   * holds its frame; the move's arrival strike plays once he gets there.
   */
  startReel(t: Target, frames: number, gap: number): void {
    if (this.reel) return;
    this.endMagnet();
    this.reel = { target: t, gap, dist: Math.max(0.5, flatDist(this.pos, t.pos) - gap - t.radius - RADIUS) };
    this.fighter.stall = frames;
  }

  /** Sets the reel velocity and facing; false when not reeling (or the reel just ended: arrived, timed out, target gone). */
  private reelVelocity(dt: number): boolean {
    const r = this.reel;
    const f = this.fighter;
    if (!r) return false;
    const t = r.target;
    if (!f.move || f.stall <= 0 || !t.alive) {
      this.endReel();
      return false;
    }
    const dx = t.pos.x - this.pos.x;
    const dz = t.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const remaining = d - (r.gap + t.radius + RADIUS);
    // feet to feet, never below the floor, on a low arc (REEL_HOP at mid-flight): the hero leaps along the line
    const k = Math.max(0, Math.min(1, 1 - remaining / r.dist));
    const floor = this.ground.floorAt(t.pos.x, t.pos.z, t.pos.y);
    const dy = Math.max(floor, t.pos.y) + REEL_HOP * 4 * k * (1 - k) - this.pos.y;
    if (remaining <= 0.05 && Math.abs(dy) < 0.6) {
      this.endReel();
      this.vel.x = this.vel.z = 0;
      this.vel.y = 0;
      return false;
    }
    const flat = Math.max(0, remaining);
    const len = Math.hypot(flat, dy) || 1;
    const speed = Math.min(REEL_SPEED, len / dt);
    this.vel.x = d > 1e-4 ? (dx / d) * (flat / len) * speed : 0;
    this.vel.z = d > 1e-4 ? (dz / d) * (flat / len) * speed : 0;
    this.vel.y = (dy / len) * speed;
    if (d > 1e-4) this.yaw = Math.atan2(dx, dz);
    return true;
  }

  private endReel(): void {
    if (!this.reel) return;
    this.reel = null;
    this.fighter.stall = 0;
  }

  /** Deck modifiers (open / close events) and slot presses (kept a few frames if the hero is busy). */
  private stepDecks(input: InputFrame, ctx: PlayerStepCtx): void {
    const p = input.pressed;
    const picked = this.decks.step(input.held.magicDeck, input.held.itemDeck, [p.slot1, p.slot2, p.slot3, p.slot4]);
    for (const e of this.decks.events) ctx.emit({ type: "deck", deck: e.deck, open: e.open });
    if (picked) this.pendingSlot = { ...picked, left: HERO.slotBuffer };
    else if (this.pendingSlot && --this.pendingSlot.left <= 0) this.pendingSlot = null;
  }

  /** Casts the pending spell / uses the pending item once the hero can act (MP / count checked at use). */
  private useSlot(ctx: PlayerStepCtx): void {
    const s = this.pendingSlot;
    const f = this.fighter;
    if (!s || !(this.guard.up || f.canInterrupt())) return;
    this.pendingSlot = null;
    const pos = this.xyz();
    let move: MoveDef;
    if (s.deck === "magic") {
      const id = this.spellLoadout[s.slot];
      if (!id) {
        // empty slot (round 9 picker's "None"): no MP, no move; round 11: the slot flashes with the deny sound
        ctx.emit({ type: "castFail", reason: "empty", slot: "", deck: "magic", index: s.slot });
        return;
      }
      const spell = SPELLS[id];
      if (!this.mp.spend(spell.cost)) {
        ctx.emit({ type: "castFail", reason: "mp", slot: spell.id });
        return;
      }
      ctx.emit({ type: "spell", actor: PLAYER_ID, spell: spell.id, pos });
      move = spell.move;
    } else {
      const item = ITEMS[ITEM_SLOTS[s.slot]!];
      if (!this.items.use(item.id)) {
        ctx.emit({ type: "castFail", reason: "empty", slot: item.id });
        return;
      }
      ctx.emit({ type: "item", actor: PLAYER_ID, item: item.id });
      move = item.move;
    }
    this.forceMove(move, ctx.emit);
  }

  /**
   * Burst escape (round 9, decision round 9 crowd control): guard held + a heavy press. Costs one
   * Trigger Surge bar (ctx.burst()); refused with a "meter" castFail event (HUD / deny sound) if short.
   * It cuts through any of the hero's own moves, and a press during hitstop is kept (burstBuffer) until
   * the freeze ends. Round 11 (decision "Burst escape"): it only works while the hero is free to act: it no
   * longer breaks a flinch or a guard-break stagger (the caller refuses it there with a "stunned" castFail).
   * Not while knocked down / getting up / KO, rolling, holding a grab or in an invulnerable move. Works in
   * the air too (the move hangs the hero briefly). Its invulnerability is Player.invuln for the first
   * BURST.invuln frames, not the whole move.
   */
  private tryBurst(ctx: PlayerStepCtx): boolean {
    const m = this.fighter.move;
    if (this.hurtActive || this.ko || this.knocked || this.hurt.down || this.getUpLeft > 0 || this.dodge.active || m?.holds || m?.invuln) return false;
    this.burstBuffer = 0;
    if (!ctx.burst()) {
      ctx.emit({ type: "castFail", reason: "meter", slot: "burst" });
      return false;
    }
    this.endMagnet();
    this.forceMove(BURST_MOVE, ctx.emit);
    this.invuln = BURST.invuln;
    ctx.emit({ type: "burst", actor: PLAYER_ID, pos: this.xyz() });
    return true;
  }

  /** Pistols: rapid shots, charge, charged release. `canFire` = neutral, air, or past the move's cancel frame. */
  private stepGuns(input: InputFrame, ctx: PlayerStepCtx, canFire: boolean): void {
    const g = this.guns;
    g.step(input.pressed.shoot, input.held.shoot, canFire, ctx.frame, GUN_DEFS[g.view.gun]);
    for (const e of g.events) {
      if (e.type === "charge") ctx.emit({ type: "charge", actor: PLAYER_ID, level: 1, gun: true });
      else ctx.shoot(e.charged, e.hand);
    }
  }

  // ---------------------------------------------------------------- wall kick-jump / ledge grab

  /** Direction to probe walls in: the current horizontal travel direction, else where the hero faces. */
  private approachDir(): { x: number; z: number } {
    const a = this.approach;
    const s = Math.hypot(this.vel.x, this.vel.z);
    if (s > 0.3) {
      a.x = this.vel.x / s;
      a.z = this.vel.z / s;
    } else {
      a.x = Math.sin(this.yaw);
      a.z = Math.cos(this.yaw);
    }
    return a;
  }

  /**
   * Horizontal probe of the static world (castRay never sees dummies, enemies or the hero) from the hero's axis,
   * `height` m above the feet. A roughly vertical face (|normal.y| <= maxNy) fills `wallHit`.
   */
  private probeWall(dir: { x: number; z: number }, height: number, range: number, maxNy: number): boolean {
    PROBE_FROM.set(this.pos.x, this.pos.y + height, this.pos.z);
    PROBE_DIR.set(dir.x, 0, dir.z);
    const hit = castRay(this.scene, PROBE_FROM, PROBE_DIR, range);
    if (!hit || Math.abs(hit.normal.y) > maxNy) return false;
    const l = Math.hypot(hit.normal.x, hit.normal.z);
    if (l < 1e-3) return false;
    const w = this.wallHit;
    w.x = hit.point.x;
    w.y = hit.point.y;
    w.z = hit.point.z;
    w.nx = hit.normal.x / l;
    w.nz = hit.normal.z / l;
    w.dist = hit.distance;
    return true;
  }

  /** Straight down from (x, top + 0.3, z): the surface hit within `range`, or null. */
  private probeDown(x: number, fromY: number, z: number, range: number): RayHit | null {
    PROBE_FROM.set(x, fromY, z);
    PROBE_DIR.set(0, -1, 0);
    return castRay(this.scene, PROBE_FROM, PROBE_DIR, range);
  }

  /**
   * A wall within kick range at chest height: in the direction of travel, else the one the stick pushes
   * toward, else the one the hero faces (a kick off the wall you steer into works even after the kick off
   * the other wall is still carrying you away from it). Its unit normal, else null.
   */
  private tryWallKick(wishX: number, wishZ: number, wishLen: number): { x: number; z: number } | null {
    const h = HEIGHT * 0.55;
    const found =
      this.probeWall(this.approachDir(), h, WALL_KICK.range, 0.5) ||
      (wishLen > 0.1 && this.probeWall({ x: wishX / wishLen, z: wishZ / wishLen }, h, WALL_KICK.range, 0.5)) ||
      this.probeWall({ x: Math.sin(this.yaw), z: Math.cos(this.yaw) }, h, WALL_KICK.range, 0.5);
    return found ? { x: this.wallHit.nx, z: this.wallHit.nz } : null;
  }

  /**
   * Ledge detection: horizontal probes at several hand heights look for a wall face ahead; a downward
   * probe just past the face finds its top, which must be within reach of the feet; a probe just above
   * that top must find open air (else the "top" is a floor further back inside a taller wall: Havok rays
   * that start inside a box pass straight through it). Grabs and enters the hang state on success.
   */
  private tryLedgeGrab(ctx: PlayerStepCtx): boolean {
    const dir = this.approachDir();
    const w = this.wallHit;
    for (const h of LEDGE.probeHeights) {
      if (!this.probeWall(dir, h, LEDGE.forwardRange, 0.4)) continue;
      const fx = w.x, fz = w.z, nx = w.nx, nz = w.nz, faceDist = w.dist;
      const fromY = this.pos.y + LEDGE.reachHi + 0.3;
      const down = this.probeDown(fx - nx * 0.25, fromY, fz - nz * 0.25, LEDGE.reachHi + 0.3 - LEDGE.reachLo + 0.3);
      if (!down || down.normal.y < 0.7) continue;
      const top = down.point.y;
      const rel = top - this.pos.y;
      if (rel < LEDGE.reachLo || rel > LEDGE.reachHi) continue;
      if (this.ground.noPerchAt(fx - nx * 0.25, fz - nz * 0.25, top)) continue; // a jamb pilaster, keystone or trunk top: no edge to hold
      if (this.probeWall(dir, rel + 0.3, faceDist + 0.4, 1)) continue; // the face goes on above: no edge here
      // how far onto the top the climb can end: the deepest probe (up to climbIn) still on the same top
      let depth = 0.2;
      for (const d of [LEDGE.climbIn, 0.6, 0.4]) {
        const on = this.probeDown(fx - nx * d, top + 0.3, fz - nz * d, 0.45);
        if (on && on.normal.y > 0.7 && Math.abs(on.point.y - top) < 0.08) {
          depth = d;
          break;
        }
      }
      // the climb ends standing clear of every solid (a merlon beside the gap he grabbed): else no grab here
      if (!this.fitClimb(fx, fz, nx, nz, top, depth)) continue;
      // ...and the hang itself is clear of every solid (a lower piece's merlon right beside a taller piece's top)
      if (!this.hangClear(fx, fz, nx, nz, top)) continue;
      depth = this.climbFit.depth;
      this.hangNormal.x = nx;
      this.hangNormal.z = nz;
      this.hangTop = top;
      this.hangDepth = depth;
      this.shimmy.dir = 0;
      this.shimmy.dist = 0;
      this.climbTo.set(this.climbFit.x, top + 0.02, this.climbFit.z);
      this.pos.set(fx + nx * (RADIUS + 0.05), this.hangY(fx + nx * (RADIUS + 0.05), top, fz + nz * (RADIUS + 0.05)), fz + nz * (RADIUS + 0.05));
      this.prevPos.copyFrom(this.pos);
      this.yaw = Math.atan2(-nx, -nz);
      this.vel.setAll(0);
      this.grounded = false;
      this.hanging = true;
      // a Jump pressed just before the grab is spent on it: buffered through the hang and the climb (whose steps
      // never count it down) it fired on landing, a jump nobody asked for (round 12)
      this.jumpBuffer = 0;
      this.motion = "hang";
      this.cc.setPosition(CENTER.set(this.pos.x, this.pos.y + HEIGHT / 2, this.pos.z));
      ctx.emit({ type: "ledgeGrab", actor: PLAYER_ID, pos: this.xyz() });
      return true;
    }
    return false;
  }

  /**
   * Holding the ledge: Jump climbs up, moving away from the wall or guarding drops, the stick along the
   * ledge shimmies (round 11), otherwise it just hangs.
   */
  private stepHang(input: InputFrame, dt: number, ctx: PlayerStepCtx): void {
    this.motion = "hang";
    this.shimmy.dir = 0;
    this.vel.setAll(0);
    if (input.pressed.jump) {
      this.hanging = false;
      this.climbing = LEDGE.climbFrames;
      this.climbFrom.copyFrom(this.pos);
      ctx.emit({ type: "ledgeClimb", actor: PLAYER_ID, pos: this.xyz() });
      return;
    }
    const cy = input.cameraYaw;
    const wx = Math.cos(cy) * input.moveX + Math.sin(cy) * input.moveY;
    const wz = -Math.sin(cy) * input.moveX + Math.cos(cy) * input.moveY;
    const n = this.hangNormal;
    const away = wx * n.x + wz * n.z;
    if (input.held.guard || away > 0.5) {
      this.letGo();
      this.vel.x = n.x * 1.2;
      this.vel.z = n.z * 1.2;
      ctx.emit({ type: "ledgeDrop", actor: PLAYER_ID, pos: this.xyz() });
      return;
    }
    // shimmy: the stick's share along the ledge (the hero faces the wall, -n; his right is (-n.z, n.x))
    const rx = -n.z, rz = n.x;
    const side = wx * rx + wz * rz;
    if (Math.abs(side) < LEDGE.shimmyStick) return;
    const dir = side > 0 ? 1 : -1;
    const step = LEDGE.shimmySpeed * Math.min(1, Math.abs(side)) * dt;
    if (!this.shimmyTo(rx * dir, rz * dir, step)) return;
    this.shimmy.dir = dir;
    this.shimmy.dist += step;
    this.motion = "shimmy";
  }

  /**
   * One shimmy step of `step` m along (tx, tz): refused (the hang stays put) when a wall stands across the
   * way, the face ends or turns a corner, the top there is at another height, or the face goes on up past
   * the top (no ledge there). On success the hang, its wall normal and the climb target follow the ledge.
   */
  private shimmyTo(tx: number, tz: number, step: number): boolean {
    const n = this.hangNormal;
    // a wall across the ledge (an inner corner, a pillar on the wall): body and hands stop at it
    PROBE_DIR.set(tx, 0, tz);
    for (const h of [0.9, LEDGE.hangDrop - 0.15]) {
      PROBE_FROM.set(this.pos.x, this.pos.y + h, this.pos.z);
      if (castRay(this.scene, PROBE_FROM, PROBE_DIR, step + RADIUS + 0.05)) return false;
    }
    const px = this.pos.x + tx * step, pz = this.pos.z + tz * step;
    // the face is still there under the hands, facing the same way
    PROBE_FROM.set(px, this.hangTop - 0.2, pz);
    PROBE_DIR.set(-n.x, 0, -n.z);
    const face = castRay(this.scene, PROBE_FROM, PROBE_DIR, RADIUS + 0.45);
    if (!face || Math.abs(face.normal.y) > 0.4) return false;
    const l = Math.hypot(face.normal.x, face.normal.z);
    const nx = face.normal.x / l, nz = face.normal.z / l;
    if (nx * n.x + nz * n.z < 0.9) return false;
    const fx = face.point.x, fz = face.point.z;
    // the same top just past the edge there
    const down = this.probeDown(fx - nx * 0.25, this.hangTop + 0.3, fz - nz * 0.25, 0.6);
    if (!down || down.normal.y < 0.7 || Math.abs(down.point.y - this.hangTop) > 0.12) return false;
    // open air above it (else the face goes on up: no edge to hold there)
    PROBE_FROM.set(px, this.hangTop + 0.3, pz);
    PROBE_DIR.set(-nx, 0, -nz); // probeDown reused the scratch direction
    if (castRay(this.scene, PROBE_FROM, PROBE_DIR, RADIUS + 0.85)) return false;
    // and a climb from there still ends clear of every solid
    if (!this.fitClimb(fx, fz, nx, nz, this.hangTop, this.hangDepth) || !this.hangClear(fx, fz, nx, nz, this.hangTop)) return false;
    n.x = nx;
    n.z = nz;
    this.pos.set(fx + nx * (RADIUS + 0.05), this.hangY(fx + nx * (RADIUS + 0.05), this.hangTop, fz + nz * (RADIUS + 0.05)), fz + nz * (RADIUS + 0.05));
    this.yaw = Math.atan2(-nx, -nz);
    this.climbTo.set(this.climbFit.x, this.hangTop + 0.02, this.climbFit.z);
    this.cc.setPosition(CENTER.set(this.pos.x, this.pos.y + HEIGHT / 2, this.pos.z));
    return true;
  }

  /** Hanging from the ledge face point (fx, fz) (face normal n) under a top at `top` leaves him clear of every solid. */
  private hangClear(fx: number, fz: number, nx: number, nz: number, top: number): boolean {
    const x = fx + nx * (RADIUS + 0.05), z = fz + nz * (RADIUS + 0.05);
    return this.ground.capsuleClear(x, this.hangY(x, top, z), z, RADIUS - 0.02, HEIGHT);
  }

  /**
   * Where a climb from the ledge's face point (fx, fz) (face normal n) onto its top at `top` ends: `depth` m in, or
   * less, slid along the ledge by up to LEDGE.fitSlide, the nearest spot on the same top where he stands clear of
   * every solid (Ground.capsuleClear). Fills climbFit; false when there is none.
   */
  private fitClimb(fx: number, fz: number, nx: number, nz: number, top: number, depth: number): boolean {
    const g = this.ground, tx = -nz, tz = nx, f = this.climbFit;
    const slides = Math.round(LEDGE.fitSlide / FIT_STEP);
    for (let j = -1; j < FIT_DEPTHS.length; j++) {
      const d = j < 0 ? depth : FIT_DEPTHS[j]!;
      if (j >= 0 && d >= depth) continue;
      // 0, +step, -step, +2 steps, ...: the nearest clear spot along the ledge
      for (let k = 0; k <= 2 * slides; k++) {
        const s = (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2) * FIT_STEP;
        const x = fx - nx * d + tx * s, z = fz - nz * d + tz * s;
        if (Math.abs(g.floorAt(x, z, top + 0.05) - top) > 0.08) continue;
        if (!g.capsuleClear(x, top + 0.02, z, RADIUS, HEIGHT)) continue;
        f.x = x;
        f.z = z;
        f.depth = d;
        return true;
      }
    }
    return false;
  }

  /** Off the ledge (dropped, or knocked off by a hit): falling, and no re-grab for LEDGE.regrab frames. */
  /**
   * Feet height while hanging from a ledge top at `top`: LEDGE.hangDrop under it (arms up, hands on the top),
   * but never into the floor under a low ledge.
   */
  private hangY(x: number, top: number, z: number): number {
    return Math.max(top - LEDGE.hangDrop, this.ground.floorAt(x, z, top - LEDGE.hangDrop) + 0.1);
  }

  private letGo(): void {
    this.shimmy.dir = 0;
    this.hanging = false;
    this.climbing = 0;
    this.grounded = false;
    this.ledgeCd = LEDGE.regrab;
  }

  /**
   * Root-motion climb from the hang up onto the ledge (no input read: Jump already committed it). Up
   * first, then over the edge, so the body arcs round the corner instead of cutting through it.
   */
  private stepClimb(ctx: PlayerStepCtx): void {
    this.climbing--;
    const t = 1 - this.climbing / LEDGE.climbFrames;
    const up = Math.min(1, t / 0.65);
    const ky = 1 - (1 - up) * (1 - up);
    const over = Math.max(0, (t - 0.35) / 0.65);
    const kh = over * over * (3 - 2 * over);
    const a = this.climbFrom, b = this.climbTo;
    this.pos.set(a.x + (b.x - a.x) * kh, a.y + (b.y - a.y) * ky, a.z + (b.z - a.z) * kh);
    this.vel.setAll(0);
    this.motion = "climb";
    if (this.climbing <= 0) {
      this.pos.copyFrom(b);
      this.grounded = true;
      this.onTerrain = this.ground.floorAt(b.x, b.z, b.y) <= this.ground.terrainAt(b.x, b.z);
      this.motion = "idle";
      this.airJumps = 0;
      ctx.emit({ type: "land", actor: PLAYER_ID, pos: this.xyz(), hard: false });
    }
    this.cc.setPosition(CENTER.set(this.pos.x, this.pos.y + HEIGHT / 2, this.pos.z));
  }

  /**
   * An enemy hit landed (not guarded). Interrupts whatever the hero was doing; knockback / launch / slam
   * knock him down, anything else flinches him for the hit's stun (clamped).
   */
  takeHit(r: HitResult, frame: number, armor = false): void {
    const h = this.hurt;
    if (armor) {
      // Trigger Surge: a light hit only flashes; the hero keeps acting
      h.lastHitFrame = frame;
      h.dir = { ...r.dir };
      return;
    }
    this.interruptAll();
    h.lastHitFrame = frame;
    h.dir = { ...r.dir };
    this.knock.x = r.push.x;
    this.knock.z = r.push.z;
    if (r.reaction === "knockback" || r.reaction === "launch" || r.reaction === "slam") {
      this.knockDown(r.push.y);
    } else {
      h.reaction = "flinch";
      h.stun = Math.max(HERO.flinchMin, Math.min(HERO.flinchMax, r.stun));
    }
    this.combat.state = "hurt";
  }

  /** A plain block: pushed back along the hit, guard stays up. */
  blockPush(push: Vec3): void {
    this.knock.x += push.x * GUARD.blockPush;
    this.knock.z += push.z * GUARD.blockPush;
  }

  /** Perfect guard: flash frame for the view (the world staggers the attacker). */
  perfectGuard(frame: number): void {
    this.guard.lastPerfect = frame;
  }

  /** A guard breaker smashed the plain guard: guard down, stunned (no damage). */
  guardBroken(frame: number, dir: Vec3): void {
    const h = this.hurt;
    this.interruptAll();
    h.lastHitFrame = frame;
    h.dir = { ...dir };
    h.reaction = "stagger";
    h.stun = GUARD.breakStun;
    this.knock.x = dir.x * 3;
    this.knock.z = dir.z * 3;
    this.combat.state = "hurt";
  }

  /** 0 HP: knocked down for ~2 s, then up with full HP (provisional sandbox rule). */
  knockOut(): void {
    if (this.ko) return;
    this.ko = true;
    this.interruptAll();
    if (this.hurt.down) this.downLeft = Math.max(this.downLeft, HERO.koFrames);
    else if (!this.knocked) this.knockDown(HERO.knockUp);
    this.combat.state = "hurt";
  }

  /** Teleport (spawn, debug). Clears guard and hit reactions. */
  place(pos: Vector3, yaw: number): void {
    this.pos.copyFrom(pos);
    this.prevPos.copyFrom(pos);
    this.yaw = yaw;
    this.vel.setAll(0);
    const floor = this.ground.floorAt(pos.x, pos.z, pos.y);
    this.grounded = pos.y <= floor + FLOOR_SNAP;
    this.onTerrain = floor <= this.ground.terrainAt(pos.x, pos.z);
    this.climbRef = 0;
    this.justLanded = false;
    this.seat(pos.x, pos.y, pos.z);
    this.clearHurt();
    if (this.guard.up) this.dropGuard();
    this.endMagnet();
    this.airJumps = this.airHang = this.rushHeld = 0;
    this.endDodge();
    this.airHangUsed = this.airJumpRising = this.gliding = this.rushing = this.rushAir = false;
    this.guard.air = false;
    this.hanging = false;
    this.climbing = 0;
    this.wallKickCd = this.wallKickPose = this.ledgeCd = 0;
  }

  /** Raises / holds / drops the guard; returns whether it is up this step. Ground only, never mid-move before its interrupt frame. */
  private updateGuard(held: boolean): boolean {
    const g = this.guard;
    const f = this.fighter;
    if (g.up) {
      if (held && !f.move) {
        g.held++;
        return true;
      }
      this.dropGuard();
      return false;
    }
    this.guardDownFor = Math.min(this.guardDownFor + 1, 1e6);
    if (!held || !f.canInterrupt() || f.move?.holds) return false;
    if (f.move || f.charging) f.interrupt();
    f.dropBuffer(); // a press buffered before the guard rose must not fire when it drops, seconds later
    this.endMagnet();
    if (!this.grounded && !this.airHangUsed) {
      // air guard (round 8): the fall pauses briefly once per airtime
      this.airHang = MOBILITY.airGuardHang;
      this.airHangUsed = true;
    }
    g.up = true;
    g.held = 0;
    this.guardPerfectOk = this.guardDownFor >= GUARD.rearm;
    this.knock.x = this.knock.z = 0;
    this.combat.state = "guard";
    return true;
  }

  private dropGuard(): void {
    this.guard.up = false;
    this.guard.held = 0;
    this.guardDownFor = 0;
    if (this.combat.state === "guard") this.combat.state = "free";
  }

  private interruptAll(): void {
    // a hit (or a knockout) knocks the hero off a ledge he hangs from / is climbing onto: the reaction
    // runs from where he is (before, a hit left him frozen in the hang with the reaction never stepped)
    if (this.hanging || this.climbing > 0) this.letGo();
    if (this.guard.up) this.dropGuard();
    this.endMagnet();
    this.endReel();
    this.gliding = this.rushing = false;
    this.endDodge();
    this.fighter.interrupt();
    this.fighter.dropBuffer();
    this.jumpBuffer = 0;
  }

  private knockDown(up: number): void {
    const h = this.hurt;
    h.reaction = "knockback";
    h.stun = 0;
    h.down = false;
    h.airborne = true;
    this.getUpLeft = 0;
    this.vel.y = Math.max(up, HERO.knockUp);
    this.grounded = false;
    this.knocked = true;
  }

  /** Hit reaction step: no control; slide, fall, lie down, get up. */
  private stepHurt(dt: number, ctx: PlayerStepCtx): void {
    const h = this.hurt;
    const f = this.fighter;
    const support = this.cc.checkSupport(dt, DOWN);
    this.justLanded = false;
    if (h.stun > 0) h.stun--;
    if (h.down) {
      if (--this.downLeft <= 0) {
        h.down = false;
        this.getUpLeft = HERO.getUpFrames;
        if (this.ko) {
          this.ko = false;
          this.hp = this.hpMax;
        }
      }
    } else if (this.getUpLeft > 0 && --this.getUpLeft === 0) {
      this.invuln = HERO.wakeInvuln;
    }
    this.brakeKnock(HERO.slideBrake * dt);
    this.vel.x = this.knock.x;
    this.vel.z = this.knock.z;
    this.vel.y = this.grounded ? 0 : this.vel.y - MOVE.gravity * dt;
    this.slopeRules(dt, false);
    const land = this.integrate(dt, support, false, ctx.targets);
    this.knock.x = this.vel.x;
    this.knock.z = this.vel.z;
    if (land.landed) {
      f.floatLeft = f.set.timing.floatBudget;
      if (this.knocked) {
        this.knocked = false;
        h.down = true;
        this.downLeft = this.ko ? HERO.koFrames : HERO.downFrames;
      }
      ctx.emit({ type: "land", actor: PLAYER_ID, pos: this.xyz(), hard: h.down || land.fall > MOVE.hardLand });
    }
    h.airborne = !this.grounded;
    h.getUp = this.getUpLeft;
    if (!h.airborne && !h.down && !this.knocked && this.getUpLeft === 0 && h.stun === 0) h.reaction = null;
    this.combat.state = h.reaction ? "hurt" : "free";
    this.afterMove();
  }

  private clearHurt(): void {
    const h = this.hurt;
    h.reaction = null;
    h.stun = 0;
    h.airborne = false;
    h.down = false;
    h.getUp = 0;
    this.knocked = false;
    this.ko = false;
    this.downLeft = this.getUpLeft = this.invuln = 0;
    this.knock.x = this.knock.z = 0;
    if (this.combat.state === "hurt") this.combat.state = "free";
  }

  private brakeKnock(amount: number): void {
    const s = Math.hypot(this.knock.x, this.knock.z);
    if (s <= amount) {
      this.knock.x = this.knock.z = 0;
      return;
    }
    const k = (s - amount) / s;
    this.knock.x *= k;
    this.knock.z *= k;
  }

  /**
   * Slope rules on the terrain (round 12, sim/slope.ts), on this step's horizontal velocity: above SLOPE.walkMax
   * nothing adds uphill speed and gravity pulls it back (momentum, then a slide down); a bank steeper than the speed
   * brought onto it allows stops the uphill part like a wall. On box tops and in the air only the momentum
   * reference follows the speed.
   */
  private slopeRules(dt: number, jumped: boolean): void {
    this.slipping = false;
    if (jumped || !this.grounded || !this.onTerrain) {
      this.climbRef = Math.hypot(this.vel.x, this.vel.z);
      return;
    }
    const here = slopeOf(this.ground.normalAt(this.pos.x, this.pos.z, SLOPE_N), SLOPE_HERE);
    if (here.deg > SLOPE.walkMax) {
      steepClamp(this.vel, this.prevVx, this.prevVz, here, MOVE.gravity, dt);
      climbGate(this.vel, here, this.climbRef);
      this.slipping = this.vel.x * here.ux + this.vel.z * here.uz < -0.5 && this.wish.x * here.ux + this.wish.z * here.uz >= 0;
    } else {
      // the run's own speed, before the hill slowed it (uphillScale): a run reaching a bank up a walkable slope
      // brings the same momentum as one coming off the flat (never more than the run it is)
      const sp = Math.hypot(this.vel.x, this.vel.z);
      this.climbRef = sp > 1e-6 ? Math.min(sp / uphillScale(here, this.vel.x / sp, this.vel.z / sp), Math.max(sp, this.driveSpeed)) : 0;
    }
    const ahead = slopeOf(this.ground.normalAt(this.pos.x + this.vel.x * dt, this.pos.z + this.vel.z * dt, SLOPE_N), SLOPE_AHEAD);
    climbGate(this.vel, ahead, this.climbRef);
  }

  /**
   * Steps up onto a box ahead (round 12): a solid top within STEP.up over the feet, STEP.reach (plus this step's
   * move) ahead along the travel, that goes on STEP.depth past its edge and STEP.side either side of the line (a
   * stair tread, the bridge deck; never a 0.3 m rail, at whatever angle he runs at it). Lifts the capsule to ride
   * over its top (STEP.edgeGap up); the controller walks him on from there and the top holds him up
   * (Ground.supportAt from the point ahead) while his axis is still short of its edge. Returns whether it did.
   */
  private stepUp(dt: number): boolean {
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 0.3) return false;
    const dx = this.vel.x / sp, dz = this.vel.z / sp;
    const c = this.cc.getPosition();
    const cx = c.x, cz = c.z;
    const feet = this.pos.y;
    const g = this.ground;
    // this step's own move counts: at 15+ m/s the face stopped him within the step before the probe reached the edge
    const reach = STEP.reach + sp * dt;
    const top = g.floorAt(cx + dx * reach, cz + dz * reach, feet);
    if (top - feet < 0.05 || top - feet > STEP.up || top <= g.terrainAt(cx + dx * reach, cz + dz * reach)) return false;
    // the step's edge: how far ahead its top begins (bisection), then the top must go on STEP.depth past it
    let lo = 0, hi = reach;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      if (g.floorAt(cx + dx * mid, cz + dz * mid, feet) >= top - 0.01) hi = mid;
      else lo = mid;
    }
    // a top to stand on: it goes on STEP.depth past the edge and STEP.side either side (any 0.3 m rail fails one)
    const ex = cx + dx * hi, ez = cz + dz * hi;
    const s = STEP.side;
    if (Math.abs(g.floorAt(ex + dx * STEP.depth, ez + dz * STEP.depth, feet) - top) > 0.05) return false;
    if (Math.abs(g.floorAt(ex + (dx - dz) * s, ez + (dz + dx) * s, feet) - top) > 0.05) return false;
    if (Math.abs(g.floorAt(ex + (dx + dz) * s, ez + (dz - dx) * s, feet) - top) > 0.05) return false;
    this.cc.setPosition(CENTER.set(cx, top + STEP.edgeGap + HEIGHT / 2, cz));
    this.onTerrain = false;
    return true;
  }

  /**
   * Moves the controller by `vel` and settles on the floor. Returns whether it touched down this step and
   * how fast it was falling.
   */
  private integrate(dt: number, support: Support, jumped: boolean, targets: readonly Target[]): { landed: boolean; fall: number } {
    const prevY = this.pos.y;
    // Round 12: a standing hero rides the floor. He steps up onto a box step ahead, and on the terrain the
    // controller gets his velocity along the ground (aimed at the capsule's resting height a step ahead): handed a
    // level velocity it clipped it against every slope (the horizontal speed x cos^2 a, every step), and the floor
    // snap below then pushed the capsule into the slope, so 30 degrees stopped him dead.
    const follow = this.grounded && !jumped && this.vel.y <= 0;
    const wasTerrain = this.onTerrain;
    CC_VEL.copyFrom(this.vel);
    let before = this.cc.getPosition().y - HEIGHT / 2;
    let riding = false;
    if (follow) {
      if (this.stepUp(dt)) {
        before = this.cc.getPosition().y - HEIGHT / 2;
      } else if (this.onTerrain) {
        const c = this.cc.getPosition();
        const nx = c.x + this.vel.x * dt, nz = c.z + this.vel.z * dt;
        const rest = this.ground.terrainAt(nx, nz) + this.ground.restLift(nx, nz, RADIUS + STEP.gap);
        CC_VEL.y = Math.max(-STEP.up, Math.min(STEP.up, rest - before)) / dt;
        // uneven ground (the field's terrain, not the flat arena floor, where a dummy is the only thing to ride on)
        riding = this.ground !== FLAT_GROUND;
      }
    }
    const c0 = this.cc.getPosition();
    PREV_XZ.x = c0.x;
    PREV_XZ.z = c0.z;
    this.cc.setVelocity(CC_VEL);
    this.cc.integrate(dt, support, GRAVITY_VEC);
    // the controller may have blocked us (wall, dummy): keep velocity consistent with what happened
    const actual = this.cc.getVelocity();
    OUT_VEL.set(actual.x, actual.y, actual.z);
    // Out of any solid the step ended in (playtest 2 review), sideways, the way enemies are (Ground.pushOut as a capsule:
    // fences at their real height, nothing over his round head): a dodge at 21 m/s carried the capsule up to 0.42 m into a tree trunk or a column before the
    // controller turned it, and its round bottom could rest on the edge of a no-perch top (a jamb pilaster, a keystone,
    // a trunk: Solid.noPerch), which pushes him off it instead.
    const c1 = this.cc.getPosition();
    OUT_POS.set(c1.x, c1.y - HEIGHT / 2, c1.z);
    if (this.ground.pushOut(OUT_POS, RADIUS, HEIGHT, OUT_VEL, PREV_XZ, true)) this.cc.setPosition(CENTER.set(OUT_POS.x, c1.y, OUT_POS.z));
    const p = this.cc.getPosition();
    const px = p.x, pz = p.z;
    const bottom = p.y - HEIGHT / 2;
    this.vel.x = OUT_VEL.x;
    this.vel.z = OUT_VEL.z;
    // ...but where it bent the run up a face of the terrain it treats as touching (any surface within 0.15 m: a
    // ramp's foot a step before the capsule reaches it, the steep 1 m triangles along a rim cliff's foot), the
    // capsule goes back to its resting height (`bent` below; a Quick Run along the cliffs popped 0.2-0.45 m up for a
    // frame and restarted) and the run keeps the speed the bend took: all of it when the bend kept its direction,
    // the part that went upward when a wall turned it (he slides along the wall)
    let bent = 0;
    if (riding && actual.y > CC_VEL.y + 0.01) {
      bent = Math.max(0, bottom - before - CC_VEL.y * dt);
      const inH = Math.hypot(CC_VEL.x, CC_VEL.z), outH = Math.hypot(actual.x, actual.z);
      if (inH > 0.5 && outH > 1e-3 && outH < inH) {
        const kept = (CC_VEL.x * actual.x + CC_VEL.z * actual.z) / (inH * outH) > 0.995;
        const k = (kept ? inH : Math.min(inH, Math.hypot(outH, actual.y - CC_VEL.y))) / outH;
        this.vel.x = actual.x * k;
        this.vel.z = actual.z * k;
      }
    }

    // Floor contact is ours, not the controller's: its casts stop a fall up to one step (and its
    // support check up to 0.15 m) above the floor, which left the hero hovering after landings.
    // The arena floor is flat at y = 0; on the field, `ground.supportAt` (sim/ground.ts: the terrain the
    // collider mesh was built from, plus the tops of the ruin / tower boxes the capsule rests on) is the
    // local floor instead. On the terrain the capsule rests `restLift` over it (its round bottom on the
    // slope) while the feet stay on the ground under its axis. A fall that would reach it this step lands
    // exactly on it. A slow descent (air-guard drift, glide) can be held that ~0.15 m up forever, so anything
    // descending within CC_REST of the floor lands too. A standing hero stays on it where it dropped away
    // under him (a step down, a deck's end, the ride down a slope), never past STEP.up (a ledge is a fall);
    // anything else that lifted him (a dummy he walked into) is not floor. Standing on an edge with the
    // centre past it (no floor under the centre) falls back to Havok's own support check (`support`).
    const g = this.ground;
    let floor = g.supportAt(px, pz, bottom, follow ? STEP.support : STEP.land);
    /** Where the feet (pos.y) stand: the floor, but on a step he walks onto still the tread below for a moment. */
    let feet = floor;
    let edge = false;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (follow && sp > 0.3) {
      // walking onto a step he just stepped up on: its top, reached from the point ahead, holds him already, his
      // axis still short of its edge (he rides higher over it then, clear of the corner). Ahead only: walking off a
      // box's edge (the box behind him) is not stepping onto it.
      const dx = this.vel.x / sp, dz = this.vel.z / sp;
      const onto = g.supportAt(px + dx * STEP.supportAhead, pz + dz * STEP.supportAhead, bottom, STEP.support);
      const under = g.supportAt(px, pz, bottom, 0);
      const toe = g.supportAt(px + dx * STEP.toe, pz + dz * STEP.toe, bottom, 0);
      if (onto >= floor - 0.01 && onto > under + 0.01 && onto > g.terrainAt(px + dx * STEP.supportAhead, pz + dz * STEP.supportAhead) && onto > g.supportAt(px - dx * 0.3, pz - dz * 0.3, bottom, 0) + 0.01) {
        floor = onto;
        edge = true;
        // the feet stay on the tread below until his boot reaches the step's edge (stair feet at the next step's
        // height over the tread below, 3 frames in 4, read as floating)
        feet = toe >= onto - 0.01 ? onto : under;
      } else if (floor > under + 0.01 && floor - under <= STEP.up && toe <= under + 0.01) {
        // walking down off a step: the edge behind still holds the capsule, his leading foot is already below
        feet = under;
      }
    }
    const terrain = !edge && floor <= g.terrainAt(px, pz);
    const rest = edge ? floor + STEP.edgeGap : terrain ? floor + g.restLift(px, pz, RADIUS + STEP.gap) : floor + STEP.boxGap;
    const rel = bottom - rest;
    const nearTerrain = rel < 1.2;
    const onFloor = follow
      ? rel <= Math.min(STEP.up, FLOOR_SNAP + Math.max(0, before - rest) + Math.max(0, CC_VEL.y * dt) + bent)
      : nearTerrain && this.vel.y <= 0 && rel <= Math.max(FLOOR_SNAP, -this.vel.y * dt, this.vel.y < 0 ? CC_REST : 0);
    let y = bottom;
    if (onFloor) {
      if (rel !== 0) this.cc.setPosition(CENTER.set(px, rest + HEIGHT / 2, pz));
      y = feet;
      // a stair step's height is taken in two frames, not one (terrain under both feet: the ride follows it as is)
      if (follow && !(terrain && wasTerrain)) y = prevY + Math.max(-STEP.feetStep, Math.min(STEP.feetStep, y - prevY));
    } else if (follow && bottom > prevY) {
      // walking off an edge: the fall starts from his feet, not from the capsule's gap over the box top (a hop up)
      this.cc.setPosition(CENTER.set(px, prevY + HEIGHT / 2, pz));
      y = prevY;
    }
    this.pos.set(px, y, pz);
    this.onTerrain = onFloor && terrain;
    // Havok's own support also counts a surface within its contact tolerance (0.15 m): only over a floor the level
    // data has under him (STEP.land), or it held him in mid-air off a gate's top edge
    const backed = g.supportAt(px, pz, bottom + 0.05, STEP.land) >= bottom - 0.3;
    const supported = !nearTerrain && this.vel.y <= 0 && backed && support.supportedState === CharacterSupportedState.SUPPORTED;
    const grounded = onFloor || supported;
    const landed = grounded && !this.grounded && !jumped;
    const fall = -this.vel.y;
    if (onFloor) this.vel.y = 0;
    else if (this.vel.y < -1 && prevY - y < -this.vel.y * dt * 0.5) this.slideOff(targets);
    this.grounded = grounded;

    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.motion = !this.grounded ? (this.vel.y > 0 ? "jump" : "fall") : speed > 0.5 && !this.slipping ? "run" : "idle";
    return { landed, fall };
  }

  /** Falling but held up by something that is not the floor (a standing dummy's head): slip off it. */
  private slideOff(targets: readonly Target[]): void {
    for (const t of targets) {
      if (!t.alive) continue;
      const dx = this.pos.x - t.pos.x;
      const dz = this.pos.z - t.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > t.radius + this.radius + 0.3) continue;
      const nx = d > 1e-3 ? dx / d : Math.sin(this.yaw + Math.PI);
      const nz = d > 1e-3 ? dz / d : Math.cos(this.yaw + Math.PI);
      this.vel.x = nx * MOVE.slideOff;
      this.vel.z = nz * MOVE.slideOff;
      return;
    }
  }

  private xyz(): { x: number; y: number; z: number } {
    return { x: this.pos.x, y: this.pos.y, z: this.pos.z };
  }
}

/** First frame after a move's last hit window (its recovery starts there). */
function hitsEnd(m: MoveDef): number {
  let end = 0;
  for (const h of m.hits) end = Math.max(end, h.to);
  return end;
}

/** Vertical band a move's hits cover, relative to the attacker's feet. */
function moveBand(m: MoveDef): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of m.hits) {
    const s = h.shape;
    lo = Math.min(lo, s.kind === "arc" ? s.y0 : s.at.y - s.r);
    hi = Math.max(hi, s.kind === "arc" ? s.y1 : s.at.y + s.r);
  }
  return { lo, hi };
}

/** How far a move reaches from the attacker's centre (arc radius, or sphere offset + radius). */
function moveReach(m: MoveDef): number {
  let r = 0;
  for (const h of m.hits) r = Math.max(r, h.shape.kind === "arc" ? h.shape.rMax : h.shape.at.z + h.shape.r);
  return r;
}

function brake(v: Vector3, amount: number): void {
  const s = Math.hypot(v.x, v.z);
  if (s <= amount) {
    v.x = v.z = 0;
    return;
  }
  const k = (s - amount) / s;
  v.x *= k;
  v.z *= k;
}

function clampAngle(d: number, max: number): number {
  return Math.max(-max, Math.min(max, d));
}
