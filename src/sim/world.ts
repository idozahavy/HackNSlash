import { HavokPlugin, Vector3, type PhysicsEngineV2, type Scene } from "@babylonjs/core";
import { AI, ENGAGE, type Sense } from "../combat/ai";
import { DAMAGE_TAKEN, isDifficulty, type Difficulty } from "../combat/difficulty";
import { AttackDirector, DIRECTOR, SurroundRing, type RingArc } from "../combat/director";
import type { EquipResult } from "../combat/abilities";
import {
  AERO, AERO_KNOCKBACK_HIT, AERO_LAUNCH_HIT, AERO_PULSE_HIT, GRAVITY, GRAVITY_HIT, ITEMS, MAGNET, MAGNET_CRUSH_HIT, MAGNET_TICK_HIT,
  SPELL_PROJECTILES, SPELL_TUNING, SPELLS, validateLoadout, writeDeckView, type ItemId, type LoadoutSlot,
} from "../combat/decks";
import { MIND } from "../combat/enemy";
import type { GameEvent } from "../combat/events";
import { activeShape, arcScratch, contactPoint, shapeHits, shapeSource } from "../combat/geometry";
import { chipDamage, GUARD, isFrontal, resolveGuard } from "../combat/guard";
import { BURST } from "../combat/burst";
import { aimFrom, GUN_MOVES, GUN_PROJECTILES, gunBarrel, gunMuzzle, GUNS, pelletDamage, randomSpreadDirs, ROCKET, SHOTGUN, SPREAD, spreadDirs, type GunHand, type GunId } from "../combat/guns";
import { resolveHit, type HitResult, type HitTracker } from "../combat/hits";
import { findFrameData, movePhase } from "../combat/framedata";
import { ENEMIES, ENEMY_KINDS, ENEMY_PROJECTILES, isEnemyKind, isRangedKind } from "../combat/moves/enemies";
import { HOLD_MOVE, THROWN_HIT } from "../combat/moves/gauntlets";
import { PULL_ANCHORED } from "../combat/moves/whip";
import { BOWL_HIT, THROW_AIM } from "../combat/moves/grapple";
import { HOOK, hookGoal } from "../combat/moves/scythe";
import type { Moveset } from "../combat/combo";
import { BLADE, GAUNTLETS } from "../combat/movesets";
import { Projectile, PROJ } from "../combat/projectiles";
import type { FloorFn } from "../combat/reaction";
import { freshReactionView, pickReaction, REACTIONS, SHIELD_CRASH_FRAMES, type ReactionCandidate, type ReactionCommand } from "../combat/reactions";
import { Readout } from "../combat/readout";
import { StyleMeter } from "../combat/style";
import { SURGE_MAX, SurgeMeter } from "../combat/surge";
import {
  PLAYER_ID, type EnemyKind, type HitDef, type MoveDef, type ProjectileDef, type ProjectileKind, type ProjectileView, type ReactionView,
  type SpellFieldsView, type Team, type Vec3, type WellView, type Weapon,
} from "../combat/types";
import { clumpDir, clumpShell, clumpSize, WELL_TURN } from "../combat/wells";
import { angleDiff, flatDist, localToWorld, yawTo } from "../combat/vec";
import type { InputFrame } from "../input/actions";
import { Rng } from "../core/rng";
import { Dummy, type Target } from "./actors";
import { ARENA_RADIUS, buildArenaColliders } from "./arenaColliders";
import { DebugShapesBuffer, setVec, type DebugShapes } from "./debugShapes";
import { AIM_CHEST, CORPSE_FRAMES, Enemy } from "./enemies";
import { buildFieldColliders, type FieldColliders } from "./fieldColliders";
import { Gait, surfaceAt } from "./gait";
import { FieldGround, FLAT_GROUND, type Ground, type SealSolid } from "./ground";
import { LockOn } from "./lockon";
import { DODGE, Player } from "./player";
import { FIELD_BOUNDS, FIELD_SPAWN_X, FIELD_SPAWN_Z, heightAt, ZONES } from "./terrain";
import { ZoneSystem, type ZoneHost } from "./zones";

/** Which scene the world runs: the round training arena, or the field's free-roam terrain (round 9). */
export type SceneKind = "arena" | "field";

type HavokInstance = ConstructorParameters<typeof HavokPlugin>[1];

export const PLAYER_SPAWN = new Vector3(0, 0, -6);
/** Broken training dummies come back after ~2 s. */
export const RESPAWN_FRAMES = 120;
/** Upper bound for hitstop (settings allow 0..120 ms = 0..7 frames). */
export const MAX_HITSTOP = 10;
/**
 * Sandbox spawn limits: per call, and enemies alive at once. The alive cap was 60 until the 100+ enemy
 * performance work (perf/baseline.md, scenarios crowd100 / crowd150): 150 is the largest measured crowd.
 */
export const MAX_SPAWN = 30;
export const MAX_ENEMIES = 150;
/** A thrown enemy stays a missile at most this many frames (or until it lands and slows down). */
export const THROW_FRAMES = 60;

/** Scratch for well clump math (Gravity / Magnet): written and read within one step, never held across steps. */
const WELL_SCRATCH: Vec3 = { x: 0, y: 0, z: 0 };
/** Scratch for the scythe hook's drag goal (written and read within one call). */
const HOOK_SCRATCH = { x: 0, z: 0 };
/** Scratch for a sweeping arc's live band (activeShape), used within one call. */
const SWEEP_SCRATCH = arcScratch();

/** Scratch result for splash staggers (VictimBody.applyHit copies what it keeps). */
const SPLASH_HIT: HitResult = { damage: 0, reaction: "stagger", push: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 }, stun: 0, style: 0, heavy: false, blocked: false };
/** Round 11: a splash on a juggled enemy lifts it this much (m/s) instead of staggering it, so it stays in the air. */
const SPLASH_AIR_LIFT = 3;
/** A splash is as light as a flinch against armor (an armored brute attack shrugs it off). */
const SPLASH_ARMOR_PROBE = { reaction: "flinch" } as HitDef;
/** Human shield (round 9): blows from within this half angle of the hero's front land on the held enemy; its style per catch. */
const SHIELD_FRONT = 75;
const SHIELD_STYLE = 8;
/** Scratch for the held victim's attacker-local carry position (written and read inside pin()). */
const PIN_LOCAL: Vec3 = { x: 0, y: 0, z: 0 };
/** Scratch point for floor / solid queries (spawn spots, warp targets). */
const SPOT: Vec3 = { x: 0, y: 0, z: 0 };
/** carryFrom's step (m): about one body radius, less than any solid it must not skip is thick with a body round it. */
const CARRY_STEP = 0.35;
/** Scratch: where carryFrom's last step left the body. */
const CARRY_AT = { x: 0, z: 0 };
/** A knocked or thrown body hitting a wall / seal at least this fast (m/s) is a wall slam (event: dust, thud). */
const SLAM_SPEED = 6;
const ZONE_IDS = ZONES.map((z) => z.id);

const ENEMY_SHOTS = new Map<ProjectileKind, ProjectileDef>(ENEMY_PROJECTILES.map((p) => [p.kind, p]));
/** Hit-tracker keys for projectiles batted by a swing (kept apart from target ids). */
const SHOT_KEY = 1_000_000;
const HERO_SHOTS = new Map<ProjectileKind, ProjectileDef>([...SPELL_PROJECTILES, ...GUN_PROJECTILES].map((p) => [p.kind, p]));

export interface WorldOptions {
  /** Frames attacker and victim freeze on a melee hit (decision: 0 ms). */
  hitstopFrames?: number;
  /** arena (default): the round training plaza. field: the free-roam terrain + ruins (round 9). */
  scene?: SceneKind;
  /** Enemy AI difficulty (the attack director's preset) and Damage difficulty (damage the hero takes); default normal. */
  aiDifficulty?: Difficulty;
  damageDifficulty?: Difficulty;
}

/**
 * What the hero takes along into another scene (decision "Scene switch"): his loadout, the melee weapon and gun in
 * hand, and the sandbox's Enemy AI toggle. HP, MP, Surge, style and everything else start fresh in the new World.
 */
export interface CarryOver {
  spells: LoadoutSlot[];
  abilities: readonly string[];
  items: Record<ItemId, number>;
  melee: Moveset;
  gun: GunId;
  ai: boolean;
}

/** Frees every body and shape left in a scene's physics world, and the world (a disposed body lets go of its shape without freeing it). */
export function freePhysics(scene: Scene): void {
  const physics = scene.getPhysicsEngine() as PhysicsEngineV2 | null;
  if (!physics) return;
  for (const body of [...physics.getBodies()]) {
    body.shape?.dispose();
    body.dispose();
  }
  scene.disablePhysicsEngine();
}

/** Settings store hitstop in ms; the sim counts whole frames. */
export function hitstopFramesFromMs(ms: number): number {
  return Math.max(0, Math.min(MAX_HITSTOP, Math.round((ms * 60) / 1000)));
}

interface Shot {
  p: Projectile;
  view: ProjectileView;
  /** Move that fired it (readout, style, hit event). */
  move: MoveDef;
  /** Player shots hit targets (enemies, dummies); enemy shots hit the hero. */
  team: Team;
  /** Sent back by the hero: its hit (double damage + stagger for a perfect guard) and style use. */
  reflected?: { hit: HitDef; use: number };
  /** Where the hero stood when he fired it or sent it back: a sealed courtyard's walls between there and a target spare it (World.sealedOff). */
  heroAt: Vec3;
  /**
   * A gun shot's barrel (playtest 2 #14), walked in its first stepProjectiles before it flies (World.walkBarrel);
   * `credit` = the range it counts as flown at the muzzle (Projectile credit).
   */
  barrel?: BarrelSpec & { credit: number };
}

/**
 * A gun shot's barrel: from `start` (on the shooter's axis, inside its body) out to the `muzzle` it spawned at; hit checks
 * start `skin` m out (past the shooter's own body); `rangeFrom` is the point its range counts from (Projectile credit).
 */
interface BarrelSpec {
  start: Vec3;
  muzzle: Vec3;
  rangeFrom: Vec3;
  skin: number;
}

/** Barrel walk spacing (m): finer than any shot radius plus the thinnest body or wall. */
const BARREL_STEP = 0.1;
/** Range a gun shot has covered at `at`: how far past its range point `from` it is along its flight `dir` (unit). */
function rangeAlong(at: Vec3, from: Vec3, dir: Vec3): number {
  return (at.x - from.x) * dir.x + (at.y - from.y) * dir.y + (at.z - from.z) * dir.z;
}

/**
 * Projectile parry (round 8): a perfect guard sends an enemy shot back homing at its shooter with double
 * damage and a stagger; a hero hit shape overlapping one bats it back with its normal damage.
 */
export const REFLECT = { speed: 22, life: 120, guardMul: 2, stun: 60, style: 16, killStyle: 25 } as const;
const reflectMove = (id: string, name: string): MoveDef => ({ id, name, weapon: "guns", anim: id, air: false, frames: 1, cancelFrom: 0, hits: [] });
const REFLECT_MOVES = { guard: reflectMove("reflect.guard", "Reflect"), attack: reflectMove("reflect.attack", "Batted Shot") } as const;

/** One hit the hero lands (melee, projectile, throw, reaction). */
interface HeroHit {
  move: MoveDef;
  /** Move use (style variety). */
  use: number;
  def: HitDef;
  /** Push / hit direction comes from here (see pushFrom for projectiles). */
  from: Vec3;
  fromYaw: number;
  /** Where the hit comes from, for the contact point. */
  source: Vec3;
  /** Melee: hitstop for the hero, MP refill. */
  melee: boolean;
  /** Where it comes from for a shield's front check. */
  guardFrom: Vec3;
  /** Hit event weapon when the move's own does not say (reaction commands: the weapon in hand). */
  weapon?: Weapon;
}

/** One victim pulled into a well (Gravity / Magnet): where on the clump's shell its centre sits, and where it started. */
interface WellSlot {
  id: number;
  /** Unit direction on the shell (zero for a lone victim: it sits at the centre). */
  dir: Vec3;
  /** Height of its centre over its feet (centerOf), so the body, not the feet, sits on the shell. */
  lift: number;
  /** Feet position when the pull began. */
  start: Vec3;
}

/**
 * Gravity / Magnet well (round 9): the victims are positioned directly on a spinning shell round
 * `center` (like the gauntlets' held victim), easing in over the pull, then held. Gravity crushes at
 * the end of the hold; Magnet ticks small damage while it holds and then lets go. `view` is what the
 * view reads (World.fields).
 */
interface Well {
  center: Vec3;
  ids: Set<number>;
  slots: WellSlot[];
  /** Shell radius the victims' centres settle on (m). */
  shell: number;
  phase: "pull" | "hold";
  t: number;
  /** Clump spin about the vertical, radians. */
  spin: number;
  move: MoveDef;
  use: number;
  /** Magnet: frame (into the hold) of the next damage tick. */
  nextTick: number;
  readonly view: WellView;
}

/** Whip (round 9): one victim being dragged along the lash (HitDef.pull), eased from `from` to `to` over `frames`. The view reads it. */
export interface WhipPull {
  readonly id: number;
  readonly from: { x: number; z: number };
  readonly to: { x: number; z: number };
  /** Frames dragged so far. */
  t: number;
  readonly frames: number;
}
const freshWellView = (): WellView => ({ active: false, phase: "pull", t: 0, center: { x: 0, y: 0, z: 0 }, shell: 0, ids: [] });

/**
 * The simulation. Advances in fixed steps from one InputFrame; owns the player, targets (training
 * dummies and enemies), lock-on, projectiles, the combat meters and the Havok world. Knows nothing
 * about rendering.
 */
export class World {
  frame = 0;
  readonly rng: Rng;
  readonly player: Player;
  /** Everything the hero can hit and lock on to: training dummies and live enemies (and corpses for a moment). */
  readonly targets: Target[] = [];
  /** Enemies, in spawn (id) order; dead ones stay CORPSE_FRAMES with state "dead", then leave both lists. */
  readonly enemies: Enemy[] = [];
  /**
   * The attack director (combat/director.ts; the field keeps its round 7 name): every enemy attack needs one of
   * its slots, handed out per the Enemy AI difficulty.
   */
  readonly tokens = new AttackDirector();
  /** Damage difficulty: enemy hits on the hero are scaled by DAMAGE_TAKEN[damageLevel] (combat/difficulty.ts). */
  damageLevel: Difficulty = "normal";
  /** The camera's yaw this step (InputFrame.cameraYaw): the director gives no slot to enemies behind it. */
  private camYaw = 0;
  /** The imps' waiting ring (turns slowly) and this step's spot per imp. */
  private readonly ring = new SurroundRing(AI.imp.circle);
  private readonly ringSlots = new Map<number, { x: number; z: number }>();
  private readonly ringMembers: Enemy[] = [];
  private readonly ringFree: boolean[] = [];
  private readonly ringArc: RingArc = { center: 0, half: 0, focus: -1 };
  readonly lock = new LockOn(BLADE.timing.farMax);
  /** Live projectiles for the view (same objects every step until they end). */
  readonly projectiles: ProjectileView[] = [];
  readonly style = new StyleMeter();
  readonly surge = new SurgeMeter();
  readonly readout = new Readout();
  /** Reaction command prompt on E (HUD). */
  readonly reaction: ReactionView = freshReactionView();
  hitstopFrames: number;
  /** arena or field (round 9); set once at construction (a scene switch builds a new World: src/session.ts). */
  readonly sceneKind: SceneKind;
  /** Soft movement / spawn / projectile bound (m from the origin): ARENA_RADIUS on the arena, FIELD_BOUNDS on the field. */
  readonly bounds: number;
  /** Encounter zones (field only; empty zones list is harmless on the arena, but nothing reaches them there). */
  readonly zones: ZoneSystem;
  /**
   * The floor API (sim/ground.ts): flat y = 0 on the arena; the field's terrain plus the ruins' solids.
   * Every body that is not the hero's character controller (enemies, dummies, wells, holds, projectiles)
   * and the view's shadows / rings ask it instead of assuming y = 0.
   */
  readonly ground: Ground;
  /** ground.floorAt bound once, for VictimBody.step (asked after each body's horizontal move). */
  private readonly floorFn: FloorFn;
  /** What the zone system may do to the world (built once: stepZones runs every field step). */
  private readonly zoneHost: ZoneHost;
  /** Field only: the static Havok world's handle for the zone seals' colliders. */
  private readonly fieldCol: FieldColliders | null = null;
  /** Field only: the floor API with its per-world seal state (the same object as `ground`). */
  private readonly fieldGround: FieldGround | null = null;
  /** The hero's run cycle (sim/gait.ts): footstep events, and the clock the rig's legs swing to. */
  readonly gait: Gait;
  /** emit() bound once (the gait is stepped every frame). */
  private readonly emitFn = (e: GameEvent): void => this.emit(e);
  /** Enemy AI on (sandbox toggle). Off: enemies stand still but still react to hits. */
  ai = true;
  /** Perfect-guard stagger window: the Counter reaction is offered on `target` while `left` > 0. */
  counter: { target: number; left: number } | null = null;
  /** Perfect dodge slow-mo: frames left (the loop reads it to slow time; the sim itself runs normally). */
  slowMo = 0;
  private dodgeUse = 0;
  private reflectUse = 0;
  /** Aero (round 9): move-use counter for its knockback ticks (style variety). */
  private aeroUse = 0;
  /** Gauntlets: the target held by a grab (pinned in front of the hero), or null. */
  held: { id: number } | null = null;
  /** Splash bookkeeping (round 9): the move use it belongs to and the targets it already hit or splashed. */
  private splashMove: MoveDef | null = null;
  private splashUse = -1;
  private readonly splashSeen = new Set<number>();
  /** Thrown enemies still flying as missiles. */
  private readonly thrown: {
    id: number; left: number; hits: Set<number>; move: MoveDef; use: number;
    /** Round 9 aimed throws: the target it homes on (-1 = none), a steady ground slide speed (bowling, 0 = none), what it does on contact. */
    aim: number; roll: number; hit: HitDef;
  }[] = [];
  /** Round-9 spell fields for the view: the Gravity / Magnet wells and the Aero barrier (same objects every step). */
  readonly fields: SpellFieldsView = { gravity: freshWellView(), magnet: freshWellView(), aeroLeft: 0 };
  /** Gravity (round 9): the ball above the hero pulling / holding its victims, or null. */
  private gravityWell: Well | null = null;
  /** Magnet (round 9): the orb over the target pulling / holding its victims, or null. */
  private magnetWell: Well | null = null;
  /** Whip (round 9): victims being dragged by the lash (the view keeps the whip taut to them). */
  readonly pulls: WhipPull[] = [];
  /** Aero (round 9): frames left on the wind barrier (0 = off). */
  private aeroLeft = 0;
  /** Aero: sim frame a target was last hit by the barrier (cooldown so steady contact still ticks). */
  private readonly aeroHitAt = new Map<number, number>();
  /** The reaction command being performed (its strike lands at the move's effect frame). */
  private reacting: { command: ReactionCommand; target: number } | null = null;
  private readonly shots: Shot[] = [];
  private nextId = 1;
  private nextShotId = 1;
  private gunUse = 0;
  /** Round 11 spread burst angles: their own seeded stream, so firing it never shifts the AI's rolls. */
  private readonly gunRng: Rng;
  private regenAcc = 0;
  private lastLock: number | null = null;
  private lastArmed = false;
  private events: GameEvent[] = [];
  /** Hitbox view: collect DebugShapes at the end of each step. */
  private debugOn = false;
  private readonly dbg = new DebugShapesBuffer();
  /** Hit slots that connected this step (attacker * 256 + slot), for the hitbox view. */
  private readonly dbgConnected = new Set<number>();

  constructor(readonly scene: Scene, havok: HavokInstance, readonly seed: number, opts: WorldOptions = {}) {
    this.rng = new Rng(seed);
    this.gunRng = new Rng((seed ^ 0x5eed5) >>> 0);
    const hs = opts.hitstopFrames ?? 0;
    this.hitstopFrames = Number.isInteger(hs) ? Math.max(0, Math.min(MAX_HITSTOP, hs)) : 0;
    this.setDifficulty({ ai: opts.aiDifficulty, damage: opts.damageDifficulty });
    this.sceneKind = opts.scene === "field" ? "field" : "arena";
    this.bounds = this.sceneKind === "field" ? FIELD_BOUNDS : ARENA_RADIUS;
    if (this.sceneKind === "field") this.fieldGround = new FieldGround();
    this.ground = this.fieldGround ?? FLAT_GROUND;
    const ground = this.ground;
    this.floorFn = (x, z, y) => ground.floorAt(x, z, y);
    this.gait = new Gait(seed, (x, z, y) => surfaceAt(ground, x, z, y), this.floorFn);
    this.zoneHost = {
      rng: this.rng,
      spawn: (kind, count, near) => this.spawn(kind, count, near),
      isAlive: (id) => this.targetById(id)?.alive ?? false,
      sealBlocked: (seal) => this.sealBlocked(seal),
      despawn: (ids) => this.despawnEnemies(ids),
      sealClear: (seal) => this.sealClear(seal),
      setSeal: (i, solid) => {
        this.fieldGround?.setSeal(i, solid);
        this.fieldCol?.setSeal(i, solid);
      },
    };
    this.zones = new ZoneSystem(this.zoneHost);
    scene.enablePhysics(new Vector3(0, -30, 0), new HavokPlugin(false, havok));
    if (this.sceneKind === "field") {
      this.fieldCol = buildFieldColliders(scene);
      const spawn = new Vector3(FIELD_SPAWN_X, this.groundY(FIELD_SPAWN_X, FIELD_SPAWN_Z), FIELD_SPAWN_Z);
      this.player = new Player(scene, spawn, Math.PI, this.ground);
      // no fixed training dummies in the field: it is free-roam, not the sandbox arena
    } else {
      buildArenaColliders(scene);
      this.player = new Player(scene, PLAYER_SPAWN, 0);
      for (const [x, z] of [[0, 2], [-4, 5], [4, 5]] as const) this.targets.push(new Dummy(this.nextId++, new Vector3(x, 0, z), scene));
    }
  }

  /** What the hero takes along into another scene, as it is now (copies: this World may go). */
  carry(): CarryOver {
    const p = this.player;
    return {
      spells: [...p.spellLoadout], abilities: [...p.abilities.equipped], items: { ...p.items.counts },
      melee: p.fighter.set, gun: p.guns.view.gun, ai: this.ai,
    };
  }

  /** A fresh World takes over what `carry()` gave in the scene the hero came from; nothing else of his changes. */
  adopt(c: CarryOver): void {
    const p = this.player;
    p.abilitySet.clear();
    for (const id of c.abilities) p.abilitySet.equip(id);
    Object.assign(p.items.counts, c.items);
    p.fighter.swap(c.melee);
    p.guns.view.gun = c.gun;
    this.setSpellLoadout(c.spells); // last: it rewrites the deck view, item counts included
    this.ai = c.ai;
  }

  /**
   * Frees everything this World holds in Havok (the wasm heap is not garbage collected): the characters' bodies, the
   * level's colliders and their shapes, and the physics world itself. Call it before its Scene is disposed; the World
   * is dead afterwards.
   */
  dispose(): void {
    for (const e of this.enemies) e.dispose();
    for (const t of this.targets) if (t instanceof Dummy) t.dispose();
    this.enemies.length = this.targets.length = 0;
    if (!this.scene.getPhysicsEngine()) return; // disposed already
    this.player.dispose();
    freePhysics(this.scene);
  }

  /** Base terrain height at (x, z): 0 on the flat arena, the field's rolling terrain otherwise (no ruin tops). */
  groundY(x: number, z: number): number {
    return this.sceneKind === "field" ? heightAt(x, z) : 0;
  }

  /** The floor under (x, z) for something at height `y` (terrain, or a ruin / tower top it is on); see Ground.floorAt. */
  floorAt(x: number, z: number, y?: number): number {
    return this.ground.floorAt(x, z, y);
  }

  step(input: InputFrame, dt: number): void {
    const p = this.player;
    this.camYaw = Number.isFinite(input.cameraYaw) ? input.cameraYaw : 0;
    if (this.debugOn) this.dbgConnected.clear();
    if (this.slowMo > 0) this.slowMo--;
    for (const t of this.targets) t.prevPos.copyFrom(t.pos);
    // no automatic pick while knocked out or on a ledge (hang / shimmy / climb): the lock would turn the camera
    // and the camera-relative stick would read as "push away" and drop him
    const ledge = p.ledge.on || p.motion === "hang" || p.motion === "shimmy" || p.motion === "climb";
    this.lock.step(input, p.pos, p.yaw, this.lockable(), !p.ko && !ledge);
    if (this.lock.switched) this.emit({ type: "lockSwitch", from: this.lock.switched.from, to: this.lock.switched.to });
    const lockId = this.lock.target?.id ?? null;
    if (lockId !== this.lastLock || this.lock.armed !== this.lastArmed) {
      this.lastLock = lockId;
      this.lastArmed = this.lock.armed;
      this.emit({ type: "lock", target: lockId, armed: this.lock.armed, press: input.pressed.lock });
    }
    this.stepSurge(input.pressed.surge, dt);
    if (input.pressed.reaction) this.useReaction();
    p.step(input, dt, {
      lock: this.lock.target,
      targets: this.targets,
      auto: this.lock.auto,
      frame: this.frame,
      emit: (e) => this.emit(e),
      spawn: (kind, move, use) => this.spawnProjectile(kind, move, use),
      shoot: (charged, hand) => this.shoot(charged, hand),
      effect: (id, move) => this.effect(id, move),
      release: (move) => this.release(move),
      heldHit: (move, index) => this.heldHit(move, index),
      heldId: this.held?.id ?? null,
      burst: () => this.surge.spend(BURST.cost),
    });
    this.gait.step(p, this.frame, dt, this.emitFn);
    if (this.sceneKind === "field") this.stepZones();
    this.playerHits();
    this.stepPulls();
    this.stepHeld();
    this.stepGravityWell();
    this.stepMagnetWell();
    this.stepAero();
    this.syncFields();
    this.stepEnemies(dt);
    this.stepProjectiles(dt);
    this.stepTargets(dt);
    this.stepCounter();
    this.updatePrompt();
    this.scene.getPhysicsEngine()?._step(dt); // teleports kinematic dummy colliders; dynamic bodies (debris later) advance
    const rank = this.style.rank;
    this.style.step(dt);
    this.rankChanged(rank);
    this.readout.step(this.frame);
    if (this.debugOn) this.collectDebug();
    this.frame++;
  }

  /**
   * Who the lock-on and the auto-aim may pick: everyone, less those a sealed courtyard's walls keep from the hero (he
   * climbed out and its wave runs on, or one got out while he is inside): nearest through the wall, they drew every
   * swing into it. A lock on one lets go as he drops off the wall (it stays armed); on the wall top he aims at both sides.
   */
  private lockable(): readonly Target[] {
    const zs = this.zones, at = this.player.pos;
    if (!zs.anySealed) return this.targets;
    const cur = this.lock.target;
    if (cur && cur.alive && zs.walledOff(at, cur.pos, false)) this.lock.target = null;
    return this.targets.filter((t) => !zs.walledOff(at, t.pos, false));
  }

  // ---------------------------------------------------------------- sandbox tools (phase 5)

  /** Hitbox / frame-data view on or off. While on, every step fills `debugShapes()`. */
  setDebugShapes(on: boolean): void {
    this.debugOn = on;
    if (on) this.collectDebug();
  }

  /** The collision world as of the last step (reused objects: copy what you keep), or null while the view is off. */
  debugShapes(): DebugShapes | null {
    return this.debugOn ? this.dbg.data : null;
  }

  /** Settings menu: hitstop in whole frames (0..MAX_HITSTOP), from the next hit on. */
  setHitstop(frames: number): void {
    if (!Number.isInteger(frames) || frames < 0 || frames > MAX_HITSTOP) throw new Error(`hitstop must be an integer 0..${MAX_HITSTOP} frames`);
    this.hitstopFrames = frames;
  }

  /**
   * Settings menu / URL / console: the Enemy AI difficulty (the attack director's preset: slots, breather,
   * camera cone, cooldowns, windups) and the Damage difficulty (damage the hero takes). Either may be left out;
   * a value that is not easy / normal / hard throws. Attacks already running finish as they started.
   */
  setDifficulty(d: { ai?: unknown; damage?: unknown }): void {
    if (d.ai !== undefined && !isDifficulty(d.ai)) throw new Error("ai difficulty must be easy, normal or hard");
    if (d.damage !== undefined && !isDifficulty(d.damage)) throw new Error("damage difficulty must be easy, normal or hard");
    if (d.ai !== undefined) this.tokens.setLevel(d.ai);
    if (d.damage !== undefined) this.damageLevel = d.damage;
  }

  /** Both difficulties as set now. */
  get difficulty(): { ai: Difficulty; damage: Difficulty } {
    return { ai: this.tokens.level, damage: this.damageLevel };
  }

  /** Pause menu: the 4 spells on the magic deck (unique, known: fire / ice / thunder / heal / gravity). Throws on a bad list. */
  setSpellLoadout(ids: unknown): void {
    const v = validateLoadout(ids);
    if (!v.ok) throw new Error(v.error);
    this.player.spellLoadout = v.loadout;
    writeDeckView(this.player.deck, this.player.deck.open, this.player.mp, this.player.items, v.loadout);
  }

  /** Pause menu: equip an ability if it is known, not equipped yet and fits the AP budget. */
  equipAbility(id: unknown): EquipResult {
    return this.player.abilitySet.equip(id);
  }

  unequipAbility(id: unknown): EquipResult {
    return this.player.abilitySet.unequip(id);
  }

  /** Spawn menu: live enemies per kind. */
  enemyCounts(): Record<EnemyKind, number> {
    const out = Object.fromEntries(ENEMY_KINDS.map((k) => [k, 0])) as Record<EnemyKind, number>;
    for (const e of this.enemies) if (e.alive) out[e.kind]++;
    return out;
  }

  emit(e: GameEvent): void {
    // Bounded so a paused render loop (headless tools) cannot grow the queue forever.
    if (this.events.length < 2000) this.events.push(e);
  }

  /** Events since the last drain. Called once per render; the list goes to view, audio and HUD. */
  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /**
   * Damage to the hero: event, style drops two ranks (not for a blocked hit's chip: `costsStyle` false), and 0 HP
   * knocks him out (up again with full HP after ~2 s).
   */
  hurtPlayer(damage: number, costsStyle = true): void {
    const p = this.player;
    const dmg = Number.isFinite(damage) ? Math.max(0, damage) : 0;
    p.hp = Math.max(0, p.hp - dmg);
    this.emit({ type: "playerHurt", damage: dmg, hp: p.hp, pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z } });
    if (costsStyle) {
      const rank = this.style.rank;
      this.style.hurt();
      this.rankChanged(rank);
    }
    if (p.hp <= 0) p.knockOut();
  }

  /** Debug / sandbox: every dummy back at its spawn point with full health. */
  resetDummies(): void {
    for (const t of this.targets) {
      if (t.enemy) continue;
      if (this.held?.id === t.id) this.held = null;
      const wasDead = !t.alive;
      t.respawn();
      if (wasDead) this.emit({ type: "spawn", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
    }
  }

  /**
   * Sandbox reset (spawn menu): enemies and every projectile gone, dummies back, the hero out of any move /
   * guard / reaction with full HP and MP and refilled items, Surge off and empty, style and readout zeroed.
   * The hero keeps his position and weapon; the AI toggle is kept.
   */
  resetSandbox(): void {
    this.clearEnemies();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      this.emit({ type: "projectileEnd", id: s.p.id, kind: s.p.def.kind, pos: xyz(s.p.pos) });
      this.removeShot(i);
    }
    this.held = null;
    this.thrown.length = 0;
    this.reacting = null;
    this.reaction.active = null;
    this.counter = null;
    this.slowMo = 0;
    this.gravityWell = this.magnetWell = null;
    this.aeroLeft = 0;
    this.aeroHitAt.clear();
    this.pulls.length = 0;
    this.syncFields();
    this.resetDummies();
    this.zones.reset(this.player.pos.x, this.player.pos.z);
    this.lock.clear(); // a reset disarms the lock-on (it stays armed across fights otherwise)
    this.player.resetCombat();
    if (this.surge.active) this.emit({ type: "surge", on: false });
    this.surge.reset();
    this.player.surgeActive = false;
    this.player.combat.surge = false;
    this.regenAcc = 0;
    const rank = this.style.rank;
    this.style.reset();
    this.rankChanged(rank);
    this.readout.reset();
    this.updatePrompt();
  }

  /** Debug: add Trigger Surge meter (1 bar = 10). */
  giveMeter(bars: number): void {
    this.surge.value = Math.max(0, Math.min(SURGE_MAX, this.surge.value + bars * (SURGE_MAX / 10)));
  }

  /**
   * Sandbox: spawn `count` enemies of `kind` in a loose ring around `near` (default: 7 m in front of the
   * hero). Returns the new ids. Clipped to MAX_SPAWN per call and MAX_ENEMIES alive.
   */
  spawn(kind: EnemyKind, count: number, near?: { x: number; z: number }): number[] {
    if (!isEnemyKind(kind)) throw new Error(`unknown enemy kind "${String(kind)}"`);
    if (!Number.isInteger(count) || count < 1) throw new Error("count must be a positive integer");
    if (near && !(Number.isFinite(near.x) && Number.isFinite(near.z))) throw new Error("near must be finite");
    const st = ENEMIES[kind];
    const alive = this.enemies.filter((e) => e.alive).length;
    const n = Math.min(count, MAX_SPAWN, MAX_ENEMIES - alive);
    const p = this.player;
    const c = near ? { x: near.x, z: near.z } : { x: p.pos.x + Math.sin(p.yaw) * 7, z: p.pos.z + Math.cos(p.yaw) * 7 };
    clampInto(c, this.bounds - 2);
    this.ground.clampIn(c, 2); // field: inside the rim cliffs
    const ring =n === 1 ? 0 : Math.max(st.radius * 2.6, (n * st.radius * 2.8) / (2 * Math.PI)) + 0.4;
    const a0 = this.rng.next() * Math.PI * 2;
    const ids: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      const at = { x: c.x + Math.sin(a) * ring, z: c.z + Math.cos(a) * ring };
      clampInto(at, this.bounds - st.radius - 0.5);
      this.ground.clampIn(at, st.radius + 0.5);
      // never inside a ruin wall / pillar / the tower (field): pushed out to open ground beside it
      SPOT.x = at.x;
      SPOT.y = this.groundY(at.x, at.z);
      SPOT.z = at.z;
      this.ground.pushOut(SPOT, st.radius + 0.1, st.height);
      const pos = new Vector3(SPOT.x, this.groundY(SPOT.x, SPOT.z) + st.hover, SPOT.z);
      const cooldown = MIND.spawnCooldown + Math.floor(this.rng.next() * MIND.spawnJitter);
      const e = new Enemy(this.nextId++, st, pos, yawTo(pos, p.pos), this.scene, cooldown);
      this.enemies.push(e);
      this.targets.push(e);
      ids.push(e.id);
      this.emit({ type: "spawn", actor: e.id, kind, pos: xyz(pos) });
    }
    return ids;
  }

  /** Sandbox: remove every enemy and enemy projectile at once (no death events). */
  clearEnemies(): void {
    this.zones.abort(); // a running wave whose enemies vanish goes back to idle (not "cleared")
    for (const e of this.enemies) {
      if (this.held?.id === e.id) this.held = null;
      e.dispose();
      this.targets.splice(this.targets.indexOf(e), 1);
    }
    this.enemies.length = 0;
    this.tokens.clear();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      if (s.team !== "enemy") continue;
      this.emit({ type: "projectileEnd", id: s.p.id, kind: s.p.def.kind, pos: xyz(s.p.pos) });
      this.removeShot(i);
    }
    this.counter = null;
  }

  /**
   * Removes the living enemies among `ids` without a death (no kill, style or drop): a courtyard's wave reset because
   * the hero slipped out before its doorways had closed. Each leaves a `despawn` event for the view's effect.
   */
  private despawnEnemies(ids: readonly number[]): void {
    for (const id of ids) {
      const e = this.enemyById(id);
      if (!e || !e.alive) continue;
      if (this.held?.id === id) this.held = null;
      if (this.counter?.target === id) this.counter = null;
      this.tokens.forget(id);
      this.emit({ type: "despawn", actor: id, kind: e.kind, pos: xyz(e.pos) });
      e.dispose();
      this.enemies.splice(this.enemies.indexOf(e), 1);
      this.targets.splice(this.targets.indexOf(e), 1);
    }
  }

  /** Sandbox AI toggle. Off: enemies drop their attacks and stand idle (they still react to hits). */
  setAi(on: boolean): void {
    this.ai = on;
  }

  /**
   * Encounter zones (field scene, decision round 11): entering an idle courtyard spawns part 1 of a mixed
   * wave and seals its doorways (real colliders: see zoneHost); part 2 comes when part 1 is mostly down;
   * clearing the wave opens the seals. The spawn menu still works anywhere.
   */
  private stepZones(): void {
    const p = this.player;
    this.zones.step(this.zoneHost, p.pos.x, p.pos.z);
    this.emitZoneChanges();
  }

  /** Zone lifecycle events for the view / audio (active, cleared, part 2, seals; an aborted wave says nothing). */
  private emitZoneChanges(): void {
    const zs = this.zones;
    for (const z of zs.changed) {
      // aborted by a sandbox clear / reset: nothing to announce; the hero slipped out before it was sealed: "reset"
      const state = z.state !== "idle" ? z.state : zs.slipped.includes(z) ? "reset" : null;
      if (state) this.emit({ type: "zone", id: z.def.id, state, pos: { x: z.def.x, y: this.groundY(z.def.x, z.def.z), z: z.def.z } });
    }
    for (const z of zs.reinforced) this.emit({ type: "reinforce", zone: z.def.id, pos: { x: z.def.x, y: this.groundY(z.def.x, z.def.z), z: z.def.z } });
    for (const c of zs.sealChanges) {
      const sd = c.seal.def;
      this.emit({ type: "seal", zone: ZONE_IDS[sd.zone]!, phase: c.phase, kind: sd.sealKind, pos: { x: sd.x, y: sd.y0, z: sd.z } });
    }
    zs.changed.length = 0;
    zs.reinforced.length = 0;
    zs.sealChanges.length = 0;
    zs.slipped.length = 0;
  }

  /** A body stands in a seal's doorway (the hero or any live target, their capsule against the seal's box). */
  private sealBlocked(seal: SealSolid): boolean {
    const g = this.fieldGround;
    if (!g) return false;
    const p = this.player;
    if (g.overlaps(seal, p.pos.x, p.pos.y, p.pos.z, p.radius + 0.1, p.height)) return true;
    for (const t of this.targets) if (t.alive && g.overlaps(seal, t.pos.x, t.pos.y, t.pos.z, t.radius + 0.1, t.height)) return true;
    return false;
  }

  /**
   * Clears a seal's doorway before it closes: the hero goes into the courtyard (he started the wave), any
   * other body to the side of the doorway it stands on (into the courtyard when dead centre).
   */
  private sealClear(seal: SealSolid): void {
    const g = this.fieldGround;
    if (!g) return;
    // distance past the seal's inner / outer face along its inward normal for a body of radius r
    const out = (x: number, z: number, r: number, inward: boolean): { x: number; z: number } => {
      const v = (x - seal.x) * seal.inX + (z - seal.z) * seal.inZ;
      const want = (inward ? 1 : -1) * (seal.hz + r + 0.15);
      return { x: x + seal.inX * (want - v), z: z + seal.inZ * (want - v) };
    };
    const p = this.player;
    if (g.overlaps(seal, p.pos.x, p.pos.y, p.pos.z, p.radius + 0.1, p.height)) {
      const to = out(p.pos.x, p.pos.z, p.radius, true);
      p.nudgeXZ(to.x, to.z);
    }
    for (const t of this.targets) {
      if (!t.alive || !g.overlaps(seal, t.pos.x, t.pos.y, t.pos.z, t.radius + 0.1, t.height)) continue;
      const v = (t.pos.x - seal.x) * seal.inX + (t.pos.z - seal.z) * seal.inZ;
      const to = out(t.pos.x, t.pos.z, t.radius, v >= 0);
      t.pos.x = to.x;
      t.pos.z = to.z;
      t.syncCollider();
    }
  }


  enemyById(id: number): Enemy | null {
    return this.enemies.find((e) => e.id === id) ?? null;
  }

  targetById(id: number): Target | null {
    return this.targets.find((t) => t.id === id) ?? null;
  }

  // ---------------------------------------------------------------- hero offence

  private playerHits(): void {
    const p = this.player;
    const f = p.fighter;
    const m = f.move;
    if (!m || p.freeze > 0) return;
    for (const { def, slot } of f.activeHits()) {
      if (def.reel && p.reelTarget !== null) continue; // a whip latch holds its frame while reeling: it hooks one target only
      for (const t of this.targets) {
        if (!t.alive || t.id === this.held?.id || !f.tracker.canHit(def, slot, t.id, f.tick)) continue;
        if (!shapeHits(activeShape(def, f.frame, SWEEP_SCRATCH), p.pos, p.yaw, t) || this.sealedOff(t)) continue;
        f.tracker.record(slot, t.id, f.tick);
        f.connected = true;
        if (this.debugOn) this.dbgConnected.add(PLAYER_ID * 256 + slot);
        this.applyHit({ move: m, use: f.useId, def, from: p.pos, fromYaw: p.yaw, source: shapeSource(def.shape, p.pos, p.yaw), melee: true, guardFrom: p.pos }, t);
      }
      this.batShots(def, slot);
    }
  }

  /**
   * A sealed courtyard's walls stand between the hero (or `from`) and `t`: nothing he does hurts or moves it. The enemies
   * he left in there get no attack slot (offerSlots), so without this he beat the wave through the wall for free. Up on
   * the wall top he reaches both sides, and the ranged ones reach him.
   */
  private sealedOff(t: Target, from: { x: number; y?: number; z: number } = this.player.pos): boolean {
    return this.zones.walledOff(from, t.pos, false);
  }

  /** Damage, reaction, meters, readout, events and hitstop for one hit the hero landed. */
  private applyHit(h: HeroHit, t: Target): void {
    const { move } = h;
    this.noteSplashUse(move, h.use, t.id);
    const e = t instanceof Enemy ? t : null;
    const gravity = h.def.hpPercent !== undefined || h.def.drag === true;
    const def = gravity ? gravityHit(h.def, t, e, this.ground.floorAt(t.pos.x, t.pos.z, t.pos.y)) : h.def;
    // Gravity's damage is a share of the victim's HP: the Surge multiplier does not apply to it
    const damageMul = this.surge.active && !gravity ? this.surge.def.damageMul : 1;
    if (e?.guarding && !h.def.drag) {
      const outcome = resolveGuard({ up: true, held: Infinity, canPerfect: false }, def, t.pos, t.yaw, h.guardFrom);
      if (outcome === "block") {
        const r = resolveHit(def, h.from, h.fromYaw, t.pos, { guarding: true });
        t.body.vel.x += r.push.x;
        t.body.vel.z += r.push.z;
        this.emit({ type: "guard", defender: t.id, attacker: PLAYER_ID, perfect: false, pos: contactPoint(h.source, t) });
        if (h.melee && (def.reel || (def.pull && PULL_ANCHORED.has(t.kind)))) this.lash(def, t, true); // a blocked lash still hooks the shield: the hero is reeled in
        return;
      }
      if (outcome === "break") {
        e.mind.shieldDown = Math.max(e.mind.shieldDown, GUARD.shieldDown);
        this.emit({ type: "guardBreak", defender: t.id, pos: contactPoint(h.source, t) });
      }
    }
    const r = resolveHit(def, h.from, h.fromYaw, t.pos, { damageMul });
    t.hp = Math.max(0, t.hp - r.damage);
    const killed = t.hp <= 0;
    const armored = e?.mind.armored(def) === true && !killed;
    if (!killed && def.reaction === "grab" && !this.held && !this.inWell(t.id)) {
      this.attach(t);
    } else if (armored) {
      t.hurt.lastHitFrame = this.frame; // armor: damage and flash, no reaction
    } else {
      if (e && !killed) r.stun = e.stunFor(r.stun, this.frame); // low-HP stagger decay (brute)
      t.body.applyHit(def.reaction === "grab" ? { ...r, reaction: "flinch" } : r, this.frame);
      // A training dummy turns to face each hit (it is there to show hit reactions). An enemy keeps its facing
      // and turns back toward the hero at its own turn rate once it is free again (Enemy.act): a slow brute hit
      // in the back stays open from behind (playtest 2 #9; decision "flanking" breaks the brute's guard).
      if (!e) t.yaw = Math.atan2(-r.dir.x, -r.dir.z);
      if (def.hook && !killed) this.hookDrag(def.hook, h.from, h.fromYaw, t);
    }
    if (def.freeze && e && !killed) e.freeze(def.freeze);
    if (h.melee) this.player.mp.onMeleeHit();
    const rank = this.style.rank;
    const pts = this.style.addHit(move.id, h.use, r.style, t.id, killed); // per target (crowd share) + kill bonus
    this.surge.onHit(r.damage, this.style.rank);
    this.readout.onHit(this.frame, r.damage, move.name, pts);
    this.emit({
      type: "hit", attacker: PLAYER_ID, target: t.id, move: move.id, weapon: h.weapon ?? move.weapon, damage: r.damage,
      reaction: t.hurt.reaction ?? r.reaction, pos: contactPoint(h.source, t), dir: r.dir, heavy: r.heavy, killed,
    });
    this.rankChanged(rank);
    if (def.splash) {
      const own = h.melee && move === this.player.fighter.move;
      this.applySplash(def, t.pos, own ? this.player.fighter.tracker : null, own && def.sweep ? this.player : null, { move: move.id, use: h.use });
    }
    if ((def.pull || def.reel) && h.melee && !killed) this.lash(def, t, armored);
    // hitstop comes only from the player's setting (default 0 ms); heavy hits have no extra freeze (user, round 9)
    const stop = this.hitstopFrames;
    if (stop > 0 && !killed) {
      // The attacker already moved this step; the victim has not. +1 keeps it still on the impact step
      // too, so both resume on the same step.
      t.body.freeze = Math.max(t.body.freeze, stop + 1);
      if (h.melee) this.player.freeze = Math.max(this.player.freeze, stop);
    }
    if (killed) this.killTarget(t);
  }

  /** A target reached 0 HP: out of the grip, an enemy dies (corpse), a dummy breaks (respawn timer); death event. */
  private killTarget(t: Target): void {
    if (this.held?.id === t.id) this.held = null;
    if (t instanceof Enemy) {
      t.mind.cancel(this.tokens, 0);
      t.kill();
    } else {
      t.kill(RESPAWN_FRAMES);
    }
    this.emit({ type: "death", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
  }

  /**
   * Crowd control (round 9, decision round 9): a landed hit with `splash` staggers every OTHER live
   * enemy within `radius` of `origin` (the primary victim) - stagger reaction, the given stun, pushed
   * away from `origin`, no style - and (round 11) deals it `splash.damage`. Round 11 also reaches juggled
   * enemies (a small juggle keeps them up instead of a stagger) and knocked-down ones (they stay down, nudged).
   * A shielded brute facing `origin` blocks it unless the HitDef also breaks guards (mirrors the frontal
   * guard rule in combat/guard.ts).
   */
  private applySplash(def: HitDef, origin: Vec3, spare: HitTracker | null = null, sweeper: { pos: Vec3; yaw: number } | null = null, by: { move: string; use: number } | null = null): void {
    const s = def.splash!;
    const r = SPLASH_HIT;
    for (const t of this.targets) {
      // free enemies only: never the ones this move use already hit or splashed (a direct knockback must not
      // turn into a stagger), nor held / thrown / well-pinned ones, nor an armored attack
      if (!(t instanceof Enemy) || !t.alive || t.id === this.held?.id || this.splashSeen.has(t.id)) continue;
      // a direct hit this step wins (any source), and so does any hit of this swing on any of its hit slots:
      // one wide swing hitting a whole group must not re-stagger the victims it already knocked back
      if (t.hurt.lastHitFrame === this.frame || spare?.hasHit(t.id)) continue;
      // round 11: a sweeping swing reaches the rest of its arc a frame or two later: whoever stands in it is left
      // to the direct hit (no stagger and splash damage just before the blade gets there)
      if (sweeper && shapeHits(def.shape, sweeper.pos, sweeper.yaw, t)) continue;
      if (this.inWell(t.id) || this.isThrown(t.id)) continue;
      if (!def.breaksGuard && t.mind.armored(SPLASH_ARMOR_PROBE)) continue;
      const dx = t.pos.x - origin.x;
      const dz = t.pos.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > s.radius || this.sealedOff(t, { x: origin.x, z: origin.z })) continue;
      if (t.guarding && !def.breaksGuard && isFrontal(t.pos, t.yaw, origin)) continue;
      this.splashSeen.add(t.id);
      const l = d || 1;
      // a juggled victim stays juggled (a small lift, the push halved so the combo can follow it); a downed one
      // stays down (VictimBody keeps a non-knockdown reaction on the floor); a standing one staggers
      const air = t.hurt.airborne;
      const push = air ? s.push * 0.5 : s.push;
      r.reaction = air ? "juggle" : "stagger";
      r.push.y = air ? SPLASH_AIR_LIFT : 0;
      r.dir.x = dx / l;
      r.dir.z = dz / l;
      r.push.x = r.dir.x * push;
      r.push.z = r.dir.z * push;
      r.damage = s.damage;
      t.hp = Math.max(0, t.hp - s.damage);
      if (t.hp <= 0) {
        if (by) {
          const rank = this.style.rank;
          this.style.addKill(by.move, by.use, t.id); // a splash kill: the kill bonus at the swing's freshness
          this.rankChanged(rank);
        }
        this.killTarget(t);
        continue;
      }
      r.stun = t.stunFor(s.stun, this.frame); // low-HP stagger decay (brute)
      t.body.applyHit(r, this.frame); // keeps its facing, like a direct hit on an enemy (applyHit)
      t.mind.cancel(this.tokens, MIND.interruptCooldown);
    }
  }

  // ---------------------------------------------------------------- whip: pulls and reels

  /**
   * Whip (round 9): a landed `pull` drags the victim to a point in front of the hero (a group pile when it
   * has `spread`); a `reel`, or a pull on a heavy kind (PULL_ANCHORED), reels the hero to the victim instead.
   * An armored victim (brute mid-attack) shrugs a pull off; a held or well-caught one stays where it is.
   */
  private lash(def: HitDef, t: Target, armored: boolean): void {
    const p = this.player;
    if (t.id === this.held?.id || this.inWell(t.id)) return;
    if (def.reel || (def.pull && PULL_ANCHORED.has(t.kind))) {
      if (p.reelTarget !== null) return;
      const r = def.reel ?? { frames: def.pull!.frames + 10, gap: 0.5 };
      p.startReel(t, r.frames, r.gap);
      this.emit({ type: "lash", kind: "reel", actor: PLAYER_ID, target: t.id, pos: xyz(t.pos) });
      return;
    }
    const pull = def.pull;
    if (!pull || armored) return;
    const fw = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    const point = { x: p.pos.x + fw.x * pull.to, z: p.pos.z + fw.z * pull.to };
    clampInto(point, this.bounds - 1);
    const to = { x: point.x, z: point.z };
    const spread = pull.spread ?? 0;
    if (spread > 0) {
      // a pile: each victim stops `spread` m short of the point, on the side it came from
      const dx = t.pos.x - point.x;
      const dz = t.pos.z - point.z;
      const l = Math.hypot(dx, dz);
      if (l <= spread) { to.x = t.pos.x; to.z = t.pos.z; } // already in the pile
      else { to.x = point.x + (dx / l) * spread; to.z = point.z + (dz / l) * spread; }
    }
    const i = this.pulls.findIndex((q) => q.id === t.id);
    if (i >= 0) this.pulls.splice(i, 1);
    this.pulls.push({ id: t.id, from: { x: t.pos.x, z: t.pos.z }, to, t: 0, frames: Math.max(1, pull.frames) });
    this.emit({ type: "lash", kind: "pull", actor: PLAYER_ID, target: t.id, pos: xyz(t.pos) });
  }

  /** Drags every pulled victim along its eased path (fast start, settling at the end); the body keeps its own height. */
  private stepPulls(): void {
    for (let i = this.pulls.length - 1; i >= 0; i--) {
      const q = this.pulls[i]!;
      const t = this.targetById(q.id);
      if (!t || !t.alive || t.id === this.held?.id || this.inWell(t.id)) {
        this.pulls.splice(i, 1);
        continue;
      }
      if (t.body.freeze > 0) continue; // hitstop: the drag waits with the body
      q.t++;
      const k = Math.min(1, q.t / q.frames);
      const e = 1 - (1 - k) * (1 - k);
      t.pos.x = q.from.x + (q.to.x - q.from.x) * e;
      t.pos.z = q.from.z + (q.to.z - q.from.z) * e;
      t.body.vel.x = t.body.vel.z = 0;
      if (q.t >= q.frames) this.pulls.splice(i, 1);
    }
  }

  /** Starts a fresh splash bookkeeping set for each move use, and marks `id` as hit directly by it. */
  private noteSplashUse(move: MoveDef, use: number, id: number): void {
    if (this.splashMove !== move || this.splashUse !== use) {
      this.splashMove = move;
      this.splashUse = use;
      this.splashSeen.clear();
    }
    this.splashSeen.add(id);
  }

  private isThrown(id: number): boolean {
    for (const th of this.thrown) if (th.id === id) return true;
    return false;
  }

  /**
   * Scythe hook-and-drag (round 9): the victim is dragged along the floor to `hook.to` m in front of the
   * attacker at `from` (bearing bunched toward its facing, see hookGoal), over `hook.frames` steps. Blocked
   * hits (shield), armored hits and kills never get here.
   */
  private hookDrag(hook: NonNullable<HitDef["hook"]>, from: Vec3, fromYaw: number, t: Target): void {
    if (this.inWell(t.id)) return; // a well-caught victim stays in its clump (as with a whip pull)
    if (!hookGoal(from, fromYaw, t.pos, hook.to, HOOK.bunch, HOOK_SCRATCH)) return;
    // the hook takes over from a whip pull still dragging this victim (a Q swap mid-drag): one drag at a time
    const i = this.pulls.findIndex((q) => q.id === t.id);
    if (i >= 0) this.pulls.splice(i, 1);
    t.body.dragTo(HOOK_SCRATCH.x, HOOK_SCRATCH.z, hook.frames);
    // the drag's end on the floor there (uphill / downhill on the field), not at the victim's current height
    const toY = this.ground.floorAt(HOOK_SCRATCH.x, HOOK_SCRATCH.z, t.pos.y);
    this.emit({ type: "hook", actor: PLAYER_ID, target: t.id, pos: xyz(t.pos), to: { x: HOOK_SCRATCH.x, y: toY, z: HOOK_SCRATCH.z } });
  }

  // ---------------------------------------------------------------- grab, hold, throw

  /** A grab connected: pin the victim in front of the hero; a ground grab goes into the Hold. */
  private attach(t: Target): void {
    const p = this.player;
    this.held = { id: t.id };
    t.body.reset();
    t.hurt.lastHitFrame = this.frame;
    if (t instanceof Enemy) t.mind.cancel(this.tokens, MIND.interruptCooldown);
    if (!p.fighter.move?.holds) p.forceMove(GAUNTLETS.move(HOLD_MOVE), (ev) => this.emit(ev));
    this.pin(t);
  }

  private pin(t: Target): void {
    const p = this.player;
    const l = PIN_LOCAL;
    l.x = 0;
    l.y = p.grounded ? 0.35 : -0.4;
    l.z = p.radius + t.radius + 0.35;
    // round 9 grapple: a holding move may carry the victim along a path (overhead, swung out, under the hero)
    const m = p.fighter.move;
    if (m?.holds && m.carry && m.carry.length > 0) carryAt(m.carry, p.fighter.frame, l);
    const at = localToWorld(p.pos, p.yaw, l);
    t.pos.set(at.x, Math.max(this.ground.floorAt(at.x, at.z, at.y), at.y), at.z);
    this.carryFrom(p.pos, t);
    t.body.vel.x = t.body.vel.y = t.body.vel.z = 0;
    const hv = t.hurt;
    hv.reaction = "grab";
    hv.stun = Math.max(hv.stun, 30);
    hv.airborne = true; // lifted: collider parked, no ground friction
    hv.down = false;
  }

  /**
   * A body the sim places instead of moving (a grip, a well's clump), just set at `t.pos`: brought there from `from` in
   * short steps and pushed out of every solid on the way (sliding along it), so it stays on the side of a wall it came
   * from. A clump or a swing reaches further than a courtyard wall is thick: placed as is, a victim ended up behind the
   * wall, separate() let it out on that side, and a sealed wave could never be cleared. Where the body has no room at
   * `from` (the hero on a wall top: walls are fences to it, solid however high), it starts from its own last position:
   * from the top's outer half it was put down outside.
   */
  private carryFrom(from: { x: number; z: number }, t: Target): void {
    if (!this.fieldGround) return; // the arena has no solids
    const pos = t.pos, wantX = pos.x, wantZ = pos.z;
    const at = CARRY_AT;
    pos.x = from.x;
    pos.z = from.z;
    const start = this.fieldGround.pushOut(pos, t.radius, t.height) ? t.prevPos : from;
    at.x = pos.x = start.x;
    at.z = pos.z = start.z;
    let blocked = false;
    const n = Math.ceil(Math.hypot(wantX - at.x, wantZ - at.z) / CARRY_STEP);
    for (let i = 0; i < n; i++) {
      const dx = wantX - at.x, dz = wantZ - at.z, left = Math.hypot(dx, dz);
      const k = left > CARRY_STEP ? CARRY_STEP / left : 1;
      pos.x = at.x + dx * k;
      pos.z = at.z + dz * k;
      // twice: out of one wall may be into the next (a corner)
      if (this.fieldGround.pushOut(pos, t.radius, t.height, undefined, at)) {
        blocked = true;
        this.fieldGround.pushOut(pos, t.radius, t.height, undefined, at);
      }
      at.x = pos.x;
      at.z = pos.z;
    }
    if (blocked) pos.y = Math.max(pos.y, this.fieldGround.floorAt(pos.x, pos.z, pos.y));
    else {
      pos.x = wantX;
      pos.z = wantZ;
    }
  }

  /** Keeps the held victim pinned while a holding move runs; drops it otherwise (hero hit, move over). */
  private stepHeld(): void {
    const h = this.held;
    if (!h) return;
    const t = this.targetById(h.id);
    const p = this.player;
    if (!t || !t.alive) {
      this.held = null;
      return;
    }
    if (!p.fighter.move?.holds || p.hurtActive) {
      this.drop(t);
      return;
    }
    this.pin(t);
  }

  /** Lets a held victim fall where it is (no damage). */
  private drop(t: Target): void {
    this.held = null;
    this.freeFromHold(t);
    const dir = { x: Math.sin(this.player.yaw), y: 0, z: Math.cos(this.player.yaw) };
    t.body.applyHit({ damage: 0, reaction: "flinch", push: { x: 0, y: 0, z: 0 }, dir, stun: 20, style: 0, heavy: false, blocked: false }, this.frame);
  }

  private freeFromHold(t: Target): void {
    t.body.reset();
    if (t.pos.y > this.ground.floorAt(t.pos.x, t.pos.z, t.pos.y) + 0.05) t.hurt.airborne = true;
  }

  /** A holding move's release frame: throw / suplex / air slam the held victim. */
  private release(move: MoveDef): void {
    const h = this.held;
    const rel = move.release;
    if (!h || !rel) return;
    const t = this.targetById(h.id);
    this.held = null;
    if (!t || !t.alive) return;
    const p = this.player;
    const f = p.fighter;
    // aimed throws (round 9): the stick (giant swing) or the facing gives the direction, the nearest target in a
    // cone that way (the lock target first) becomes the mark; the hero turns to it and the body homes on it
    let mark: Target | null = null;
    if (rel.thrown) {
      const stick = rel.stick === true && Math.hypot(p.wish.x, p.wish.z) > 0.3;
      const yaw = stick ? Math.atan2(p.wish.x, p.wish.z) : p.yaw;
      mark = this.throwMark(yaw, t.id, !rel.stick);
      p.yaw = mark ? yawTo(p.pos, mark.pos) : yaw;
    }
    if (rel.to) {
      const at = localToWorld(p.pos, p.yaw, rel.to);
      t.pos.set(at.x, Math.max(this.ground.floorAt(at.x, at.z, at.y), at.y), at.z);
    } else if (rel.thrown) {
      // no set release point: keep its height and reach, swung round to the (maybe new) facing
      const at = localToWorld(p.pos, p.yaw, { x: 0, y: t.pos.y - p.pos.y, z: Math.max(0.8, flatDist(p.pos, t.pos)) });
      t.pos.set(at.x, Math.max(this.ground.floorAt(at.x, at.z, at.y), at.y), at.z);
    }
    this.carryFrom(p.pos, t);
    this.freeFromHold(t);
    move.hits.forEach((_, slot) => f.tracker.record(slot, t.id, f.tick)); // its shockwave spares the victim
    if (move.landHit) f.tracker.record(move.hits.length, t.id, f.tick); // and so does a landing shockwave (piledriver)
    this.applyHit({ move, use: f.useId, def: rel.hit, from: p.pos, fromYaw: p.yaw, source: centerOf(t), melee: true, guardFrom: p.pos }, t);
    const thrown = rel.thrown === true && t.alive;
    if (thrown) {
      const roll = rel.roll;
      this.thrown.push({ id: t.id, left: roll ? roll.frames : THROW_FRAMES, hits: new Set([t.id]), move, use: f.useId, aim: mark?.id ?? -1, roll: roll?.speed ?? 0, hit: roll ? BOWL_HIT : THROWN_HIT });
    }
    this.emit({ type: "throw", actor: PLAYER_ID, target: t.id, thrown, pos: xyz(t.pos), move: move.id });
  }

  /** Thrown enemies crash into others: each target once per throw. Bowled ones keep sliding; aimed ones home in. */
  private stepThrown(dt: number): void {
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const th = this.thrown[i]!;
      const t = this.targetById(th.id);
      const v = t?.body.vel;
      const flying = t && t.alive && v && --th.left > 0 && (t.hurt.airborne || Math.hypot(v.x, v.z) > 3);
      if (!flying) {
        this.thrown.splice(i, 1);
        continue;
      }
      const speed = Math.hypot(v.x, v.z);
      if (th.roll > 0) {
        // bowling: a steady slide along the ground (friction undone every step) until a wall stops it
        if (speed < th.roll * 0.8) th.roll = 0;
        else {
          v.x *= th.roll / speed;
          v.z *= th.roll / speed;
        }
      }
      const mark = th.aim >= 0 ? this.targetById(th.aim) : null;
      if (mark && mark.alive && !th.hits.has(mark.id) && speed > 1) {
        // aimed throw (round 11: almost always connects): bend the flight hard toward the mark and keep the body
        // moving at THROW_AIM.minSpeed so friction cannot stop it short (a steered missile, not a seeker: the
        // turn is still rate-limited, a mark that dodges far aside can be missed)
        const cur = Math.atan2(v.x, v.z);
        const turn = Math.max(-THROW_AIM.homing * dt, Math.min(THROW_AIM.homing * dt, angleDiff(cur, yawTo(t.pos, mark.pos))));
        const s = Math.max(Math.hypot(v.x, v.z), THROW_AIM.minSpeed);
        v.x = Math.sin(cur + turn) * s;
        v.z = Math.cos(cur + turn) * s;
      }
      for (const o of this.targets) {
        if (o === t || !o.alive || th.hits.has(o.id) || o.id === this.held?.id || !touching(t, o)) continue;
        th.hits.add(o.id);
        this.applyHit({ move: th.move, use: th.use, def: th.hit, from: pushFrom(o.pos, v, t.pos), fromYaw: Math.atan2(v.x, v.z), source: centerOf(t), melee: false, guardFrom: t.pos }, o);
      }
    }
  }

  /**
   * Aimed throws: the target a throw toward `yaw` is aimed at: the lock target when `anyLock` (a plain throw goes
   * at the lock target wherever it is, as it did before round 9) or when it is that way, else the nearest one in the cone.
   */
  private throwMark(yaw: number, exclude: number, anyLock: boolean): Target | null {
    const p = this.player.pos;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const cos = Math.cos((THROW_AIM.cone * Math.PI) / 180);
    const inCone = (o: Target, wide: number): number => {
      if (!o.alive || o.id === exclude || this.sealedOff(o)) return -1;
      const dx = o.pos.x - p.x, dz = o.pos.z - p.z, d = Math.hypot(dx, dz);
      return d > 0.5 && d <= THROW_AIM.range && (dx * fx + dz * fz) / d >= wide ? d : -1;
    };
    // round 11: only the lock the hero grappled with (or switched to on purpose); a lock that hopped by itself to a
    // bystander (its target died) is not a mark, the cone search ahead decides instead
    const lock = this.lock.target && this.lock.target.id === this.player.grappleLock ? this.lock.target : null;
    if (lock && inCone(lock, anyLock ? -1.01 : Math.cos((THROW_AIM.cone * 1.5 * Math.PI) / 180)) >= 0) return lock;
    let best: Target | null = null;
    let bestD = Infinity;
    for (const o of this.targets) {
      const d = inCone(o, cos);
      if (d >= 0 && d < bestD) {
        best = o;
        bestD = d;
      }
    }
    return best;
  }

  /** A holding move strikes its victim without letting go (round 9 ground slam); it stays in the grip. */
  private heldHit(move: MoveDef, index: number): void {
    const h = this.held;
    const hit = move.heldHits?.[index]?.hit;
    if (!h || !hit) return;
    const t = this.targetById(h.id);
    if (!t || !t.alive) return;
    const p = this.player;
    this.applyHit({ move, use: p.fighter.useId, def: hit, from: p.pos, fromYaw: p.yaw, source: centerOf(t), melee: true, guardFrom: p.pos }, t);
    if (t.alive && this.held?.id === t.id) this.pin(t);
  }

  /** The held enemy, while the hero's move holds it up as a human shield (round 9); else null. */
  private shieldVictim(): Target | null {
    const h = this.held;
    if (!h || !this.player.fighter.move?.shield) return null;
    const t = this.targetById(h.id);
    return t && t.alive ? t : null;
  }

  /** A shot flying this way comes at the hero's front (within SHIELD_FRONT of his facing). */
  private shieldFacing(vel: Vec3): boolean {
    const l = Math.hypot(vel.x, vel.z);
    if (l < 1e-3) return false;
    const yaw = this.player.yaw;
    return -(vel.x * Math.sin(yaw) + vel.z * Math.cos(yaw)) / l >= Math.cos((SHIELD_FRONT * Math.PI) / 180);
  }

  /** An enemy blow or shot from the front lands on the human shield instead of the hero: its damage, no reaction. */
  private shieldHit(def: HitDef, t: Target, from: Vec3): void {
    const p = this.player;
    const f = p.fighter;
    const caught: HitDef = { ...def, reaction: "flinch", push: { back: 0, up: 0 }, style: SHIELD_STYLE, splash: undefined, breaksGuard: true };
    this.applyHit({ move: f.move!, use: f.useId, def: caught, from, fromYaw: yawTo(from, t.pos), source: centerOf(t), melee: false, guardFrom: from }, t);
    if (t.alive && this.held?.id === t.id) this.pin(t);
  }

  // ---------------------------------------------------------------- surge, effects, reactions

  /** F toggles the Trigger Surge (needs 3 of 10 bars); it drains, regenerates HP and speeds moves up. */
  private stepSurge(pressed: boolean, dt: number): void {
    const s = this.surge;
    const p = this.player;
    if (pressed) {
      if (s.active) {
        s.deactivate();
        this.emit({ type: "surge", on: false });
      } else if (!p.ko && s.activate()) {
        this.emit({ type: "surge", on: true });
      }
    }
    if (s.drain(dt)) this.emit({ type: "surge", on: false });
    if (s.active) {
      this.regenAcc += s.def.regenPerSec * dt;
      const whole = Math.floor(this.regenAcc);
      if (whole > 0) {
        this.regenAcc -= whole;
        p.heal(whole);
      }
    }
    p.surgeActive = s.active;
    p.surgeSpeed = s.def.attackSpeed;
  }

  /** A move's effect frame: heals, items, reaction strikes. */
  private effect(id: string, move: MoveDef): void {
    const p = this.player;
    if (id === "heal") {
      p.heal((SPELLS.heal.heal ?? 0) * p.hpMax);
    } else if (id.startsWith("item.")) {
      const item = ITEMS[id.slice(5) as ItemId];
      if (!item) return;
      p.heal(item.hp * p.hpMax);
      p.mp.add(item.mp * p.mp.max);
    } else if (id.startsWith("react.")) {
      this.reactionStrike(move);
    }
  }

  /** E: perform the prompted reaction command (warps next to the target for melee ones). */
  private useReaction(): void {
    const cmd = this.reaction.command as ReactionCommand | null;
    const id = this.reaction.target;
    const p = this.player;
    if (!cmd || id === null || !p.canAct) return;
    const t = this.targetById(id);
    if (!t || !t.alive) return;
    const R = REACTIONS[cmd];
    if (R.warp) {
      this.warpSpot(t);
      p.warp(SPOT.x, SPOT.z, Math.atan2(t.pos.x - SPOT.x, t.pos.z - SPOT.z));
    } else {
      p.yaw = yawTo(p.pos, t.pos);
    }
    p.forceMove(R.move, (ev) => this.emit(ev));
    this.reacting = { command: cmd, target: id };
    this.reaction.active = { command: cmd, target: id };
    if (cmd === "counter") this.counter = null;
    this.emit({ type: "reactionUsed", command: cmd });
  }

  /** Where a warp command puts the hero for `t` (into SPOT, at his own height): beside it on his side, not into a wall there (field). */
  private warpSpot(t: Target): void {
    const p = this.player;
    const dx = p.pos.x - t.pos.x;
    const dz = p.pos.z - t.pos.z;
    const l = Math.hypot(dx, dz);
    const k = (t.radius + p.radius + 0.6) / (l > 1e-4 ? l : 1);
    const at = l > 1e-4 ? { x: t.pos.x + dx * k, z: t.pos.z + dz * k } : { x: t.pos.x - Math.sin(t.yaw) * k, z: t.pos.z - Math.cos(t.yaw) * k };
    clampInto(at, this.bounds - 1);
    this.ground.clampIn(at, p.radius + 0.5);
    SPOT.x = at.x;
    SPOT.y = p.pos.y;
    SPOT.z = at.z;
    this.ground.pushOut(SPOT, p.radius, p.height);
  }

  /**
   * How far up or down (m) a reaction command would reach for target `id` (combat/reactions.ts COMMAND_HEIGHT): from his
   * feet to where it stands, or to the air column it was launched up (one juggled over his head is in reach), and for one
   * that warps, on the ground, also the drop or rise onto the floor the warp would stand him on.
   */
  private readonly commandRise = (id: number, warp: boolean): number => {
    const t = this.targetById(id);
    if (!t) return Infinity;
    const p = this.player, g = this.ground, y = p.pos.y;
    const column = Math.max(0, g.floorAt(t.pos.x, t.pos.z, t.pos.y) - y, y - t.pos.y);
    if (!warp || !p.grounded) return column;
    this.warpSpot(t);
    return Math.max(column, Math.abs(g.floorAt(SPOT.x, SPOT.z, y) - y));
  };

  /** The reaction move's strike frame: applied straight to the chosen target. */
  private reactionStrike(move: MoveDef): void {
    const r = this.reacting;
    this.reacting = null;
    if (!r) return;
    const t = this.targetById(r.target);
    if (!t || !t.alive) return;
    const p = this.player;
    const R = REACTIONS[r.command];
    const mul = this.surge.active ? this.surge.def.damageMul : 1;
    const def = r.command === "finisher" ? { ...R.hit, damage: Math.ceil(t.hp / mul) } : R.hit;
    this.applyHit({ move, use: p.fighter.useId, def, from: p.pos, fromYaw: p.yaw, source: centerOf(t), melee: true, guardFrom: p.pos, weapon: p.fighter.set.weapon }, t);
    if (r.command === "shieldCrash" && t instanceof Enemy) t.mind.shieldDown = SHIELD_CRASH_FRAMES;
  }

  /** Recomputes the one reaction prompt (priority, then nearest); announces command changes. */
  private updatePrompt(): void {
    const p = this.player;
    const act = this.reaction.active;
    if (act && p.fighter.move?.id !== `react.${act.command}`) this.reaction.active = null; // its move is over
    let pick: { command: ReactionCommand; target: number } | null = null;
    if (!p.hurtActive && !p.ko && !p.onLedge && !p.fighter.move?.invuln) {
      const cands: ReactionCandidate[] = [];
      for (const t of this.targets) {
        if (!t.alive || t.id === this.held?.id || this.inWell(t.id)) continue;
        if (this.zones.walledOff(p.pos, t.pos, false)) continue; // E is no way through a sealed courtyard's walls
        const e = t instanceof Enemy ? t : null;
        cands.push({
          id: t.id, kind: t.kind, enemy: e !== null, dist: Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z), hp: t.hp, hpMax: t.hpMax,
          staggered: t.hurt.reaction === "stagger", airborne: t.hurt.airborne, down: t.hurt.down,
          shieldDown: e?.mind.shieldDown ?? 0, hasShield: e?.mind.hasShield ?? false,
          hovering: e !== null && e.stats.hover > 0 && !t.hurt.down && !t.hurt.airborne && t.pos.y >= e.stats.hover * 0.8,
        });
      }
      pick = pickReaction(cands, this.counter?.target ?? null, this.commandRise);
    }
    const command = pick?.command ?? null;
    const changed = command !== this.reaction.command;
    this.reaction.command = command;
    this.reaction.target = pick?.target ?? null;
    if (changed) this.emit({ type: "reactionAvailable", command });
  }

  // ---------------------------------------------------------------- enemies

  /** Enemy brains, bodies, telegraphs, melee hits on the hero and projectile releases (id order). */
  private stepEnemies(dt: number): void {
    if (this.enemies.length === 0) return;
    const p = this.player;
    const playerDown = p.downed;
    this.offerSlots(playerDown);
    const slots = this.impSlots(dt);
    for (const e of this.enemies) {
      if (!e.alive || e.id === this.held?.id || this.inWell(e.id)) continue;
      const acts = e.tickSlow() || e.stunned; // Ice: the AI thinks every other step; a hit is felt at once
      if (!acts) continue;
      const m = e.mind;
      m.step({
        sense: this.sense(e, playerDown, slots.get(e.id)),
        stunned: e.stunned,
        down: e.down,
        dead: false,
        ai: this.ai,
        slots: this.tokens,
        rng: this.rng,
      });
      e.act(dt, p.pos);
      e.aimAt(p.pos);
      for (const ev of m.events) {
        switch (ev.type) {
          case "moveStart":
            e.stagger?.reset(); // it got its turn back: the low-HP stagger chain starts over
            this.emit({ type: "moveStart", actor: e.id, move: ev.move.id });
            break;
          case "tell":
            this.emit({ type: "enemyTell", actor: e.id, pos: xyz(e.pos), move: ev.move.id });
            break;
          case "swing":
            this.emit({ type: "swing", actor: e.id, move: ev.move.id, weapon: ev.move.weapon, heavy: ev.heavy });
            break;
          case "fire":
            this.fireEnemyShot(e, ev.kind, ev.move);
            break;
        }
      }
      this.enemyMelee(e);
    }
  }

  /** What an enemy's brain sees this step. The roll is drawn only while the AI runs (determinism: id order). */
  private sense(e: Enemy, playerDown: boolean, slot: { x: number; z: number } | undefined): Sense {
    const p = this.player;
    const dx = p.pos.x - e.pos.x;
    const dz = p.pos.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    const toPlayer = dist > 1e-4 ? { x: dx / dist, z: dz / dist } : { x: Math.sin(e.yaw), z: Math.cos(e.yaw) };
    // Easy / Normal: out of the camera's frame (no slot there) -> the nearest spot inside it to walk round to
    const cone = this.tokens.rules.cone;
    let view: { x: number; z: number } | null = null;
    if (cone !== null && dist > 1e-4) {
      const off = angleDiff(this.camYaw, Math.atan2(-toPlayer.x, -toPlayer.z));
      // a slot holder may start anywhere inside the cone; one kept just past it (the slack) still has to come in
      if (Math.abs(off) > cone - (this.tokens.holds(e.id) ? 0 : DIRECTOR.viewMargin)) {
        const a = this.camYaw + (off < 0 ? -1 : 1) * (cone - DIRECTOR.viewInset);
        view = { x: Math.sin(a), z: Math.cos(a) };
      }
    }
    return {
      dist,
      toPlayer,
      facing: Math.abs(angleDiff(e.yaw, Math.atan2(toPlayer.x, toPlayer.z))),
      playerDown,
      cooldown: e.mind.cooldown,
      token: this.tokens.holds(e.id),
      slot: slot ?? { x: -toPlayer.x, z: -toPlayer.z },
      view,
      side: e.id % 2 === 0 ? 1 : -1,
      pos: { x: e.pos.x, z: e.pos.z },
      arena: this.bounds,
      roll: this.ai ? this.rng.next() : 0,
    };
  }

  /**
   * The attack director's turn (combat/director.ts), before any brain runs: every enemy that could fight this
   * step, whether it is ready to attack (free, cooldown done, AI on, the hero up, close enough for its kind, no sealed
   * courtyard's wall between them) and where it stands against the camera; it then drops stale reservations and hands
   * out free slots.
   */
  private offerSlots(playerDown: boolean): void {
    const d = this.tokens;
    const p = this.player.pos;
    d.begin(this.frame);
    for (const e of this.enemies) {
      if (!e.alive || e.id === this.held?.id || this.inWell(e.id)) continue;
      const dx = e.pos.x - p.x;
      const dz = e.pos.z - p.z;
      const dist = Math.hypot(dx, dz);
      const c = d.offer();
      c.id = e.id;
      c.cost = e.stats.slot.cost;
      c.priority = e.stats.slot.priority;
      c.ranged = isRangedKind(e.stats);
      c.ready = this.ai && !playerDown && !e.stunned && e.mind.attack === null && e.mind.cooldown <= 1 && ENGAGE[e.kind](dist) && this.canGetAt(e, c.ranged);
      c.offCamera = dist > 1e-4 ? Math.abs(angleDiff(this.camYaw, Math.atan2(dx, dz))) : 0;
      c.dist = dist;
    }
    d.decide();
  }

  /**
   * An enemy can get at the hero as far as the sealed courtyards go: those shut in while he is out (or up on the walls,
   * or the other way round) hold no attack slot the fight he is in needs; one that shoots still may, with a clear line
   * to him (he stands on the wall top).
   */
  private canGetAt(e: Enemy, ranged: boolean): boolean {
    const p = this.player.pos;
    if (!this.zones.walledOff(p, e.pos, true)) return true;
    return ranged && !this.lineBlocked(e.aimPoint(), { x: p.x, y: p.y + AIM_CHEST, z: p.z });
  }

  /**
   * The imps' waiting ring (combat/director.ts SurroundRing): evenly spaced spots round the hero, handed out in
   * the order they stand, the whole ring turning slowly.
   */
  private impSlots(dt: number): Map<number, { x: number; z: number }> {
    const imps = this.ringMembers;
    const free = this.ringFree;
    imps.length = free.length = 0;
    for (const e of this.enemies) {
      if (!e.alive || e.kind !== "imp" || e.id === this.held?.id) continue;
      if (this.zones.walledOff(this.player.pos, e.pos, false)) continue; // shut in elsewhere: no spot in this fight's ring
      imps.push(e);
      free.push(!e.stunned && e.mind.attack === null && !this.tokens.holds(e.id));
    }
    // Easy / Normal: the spots stay in the camera's frame (the director gives no slot outside its cone); Hard: all round
    const cone = this.tokens.rules.cone;
    const arc = cone === null ? null : this.ringArc;
    if (arc) {
      arc.center = this.camYaw;
      arc.half = cone! - DIRECTOR.viewInset;
      arc.focus = this.lock.target?.id ?? -1; // the camera follows the lock target
    }
    this.ring.step(dt, this.player.pos.x, this.player.pos.z, imps, free, this.ringSlots, arc);
    return this.ringSlots;
  }

  private enemyMelee(e: Enemy): void {
    const m = e.mind;
    const move = m.attack?.move;
    const p = this.player;
    const dodging = p.dodging;
    if (!move || (!p.vulnerable && !dodging)) return;
    const shield = this.shieldVictim();
    for (const { def, slot } of m.activeHits()) {
      if (!m.tracker.canHit(def, slot, PLAYER_ID, m.frame)) continue;
      if (shield && isFrontal(p.pos, p.yaw, e.pos, SHIELD_FRONT) && (shapeHits(def.shape, e.pos, e.yaw, shield) || shapeHits(def.shape, e.pos, e.yaw, p))) {
        // human shield: the blow lands on the held enemy
        m.tracker.record(slot, PLAYER_ID, m.frame);
        m.connected = true;
        this.shieldHit(def, shield, e.pos);
        continue;
      }
      // a rolling hero also dodges it where the 14 m/s roll would be (DODGE.perfectPace: the old windows)
      if (!shapeHits(def.shape, e.pos, e.yaw, p) && !(dodging && shapeHits(def.shape, e.pos, e.yaw, p.dodgeGhost))) continue;
      m.tracker.record(slot, PLAYER_ID, m.frame);
      if (dodging) {
        this.perfectDodge(e.id); // it would have hit: dodged through it
        continue;
      }
      m.connected = true;
      if (this.debugOn) this.dbgConnected.add(e.id * 256 + slot);
      this.hitPlayer(e.id, move, def, e.pos, e.yaw, shapeSource(def.shape, e.pos, e.yaw), e.pos);
      if (!p.vulnerable) return;
    }
  }

  /**
   * An enemy hit (melee or projectile) reaches the hero: guard rule first (perfect / block / break),
   * otherwise damage and a hit reaction (Surge: light hits do not interrupt). `guardFrom` is where it
   * comes from for the front check.
   */
  private hitPlayer(attacker: number, move: MoveDef, def: HitDef, from: Vec3, fromYaw: number, source: Vec3, guardFrom: Vec3): void {
    const p = this.player;
    // Damage difficulty: every enemy hit (and its guard chip) lands scaled, rounded like any hit
    const damageMul = DAMAGE_TAKEN[this.damageLevel];
    const r = resolveHit(def, from, fromYaw, p.pos, { damageMul });
    const at = contactPoint(source, p);
    switch (resolveGuard(p.guardInput(), def, p.pos, p.yaw, guardFrom)) {
      case "perfect": {
        p.perfectGuard(this.frame);
        this.emit({ type: "guard", defender: PLAYER_ID, attacker, perfect: true, pos: at });
        const e = this.enemyById(attacker);
        if (e?.alive) this.stagger(e);
        return;
      }
      case "block": {
        p.blockPush(r.push);
        this.emit({ type: "guard", defender: PLAYER_ID, attacker, perfect: false, pos: at });
        const chip = chipDamage(damageMul === 1 ? def : { ...def, damage: def.damage * damageMul });
        if (chip > 0) this.hurtPlayer(chip, false); // a blocked hit costs no style
        return;
      }
      case "break":
        p.guardBroken(this.frame, r.dir);
        this.emit({ type: "guardBreak", defender: PLAYER_ID, pos: at });
        return;
      case "none":
        p.takeHit(r, this.frame, this.surge.armors(r.reaction));
        this.emit({
          type: "hit", attacker, target: PLAYER_ID, move: move.id, weapon: move.weapon, damage: r.damage,
          reaction: p.hurt.reaction ?? r.reaction, pos: at, dir: r.dir, heavy: r.heavy, killed: false,
        });
        this.hurtPlayer(r.damage);
    }
  }

  /** A hit or shot slipped through during the dodge's invulnerable frames: event, slow-mo signal, style (once per roll). */
  private perfectDodge(attacker: number): void {
    const p = this.player;
    if (p.dodgePerfected) return;
    p.dodgePerfected = true;
    this.slowMo = DODGE.slowMo;
    this.emit({ type: "perfectDodge", actor: PLAYER_ID, pos: xyz(p.pos), attacker });
    const rank = this.style.rank;
    this.style.addHit("dodge.perfect", ++this.dodgeUse, DODGE.style);
    this.rankChanged(rank);
  }

  /** Perfect-guard reward (decision 5b): the attacker reels, open for free hits; the Counter window opens. */
  private stagger(e: Enemy): void {
    const p = this.player.pos;
    const dx = e.pos.x - p.x;
    const dz = e.pos.z - p.z;
    const l = Math.hypot(dx, dz) || 1;
    const dir = { x: dx / l, y: 0, z: dz / l };
    const r: HitResult = { damage: 0, reaction: "stagger", push: { x: dir.x * 2, y: 0, z: dir.z * 2 }, dir, stun: GUARD.stagger, style: 0, heavy: false, blocked: false };
    e.body.applyHit(r, this.frame);
    // squares it up to the hero it just swung at: its blow tracked him and its arc held him, so this is a few
    // degrees at most (shots are reflected instead and never stagger their shooter here)
    e.yaw = Math.atan2(-dir.x, -dir.z);
    e.mind.cancel(this.tokens, MIND.interruptCooldown);
    if (e.stats.guards) e.mind.shieldDown = Math.max(e.mind.shieldDown, GUARD.shieldDown);
    this.counter = { target: e.id, left: GUARD.stagger };
  }

  private stepCounter(): void {
    const c = this.counter;
    if (!c) return;
    const e = this.enemyById(c.target);
    if (--c.left <= 0 || !e || !e.alive) this.counter = null;
  }

  // ---------------------------------------------------------------- projectiles

  /** A move's projectile: blade throw / waves from the weapon, and the spells (Fire, the Blizzard fan, Thunder bolts). */
  private spawnProjectile(kind: ProjectileKind, move: MoveDef, use: number): void {
    const p = this.player;
    // Gravity, Aero and Magnet (round 9) are not classic projectiles: they run their own well / barrier
    // state instead of spawning a Projectile.
    if (kind === "gravity") return this.startGravityWell(move, use);
    if (kind === "magnet") return this.startMagnetWell(move, use);
    if (kind === "aero") return this.startAero();
    // the move's own weapon first: a swap between the move's start and its spawn frame must not lose the shot
    const def = p.fighter.moveSet.projectiles.get(kind) ?? p.fighter.set.projectiles.get(kind) ?? BLADE.projectiles.get(kind) ?? HERO_SHOTS.get(kind);
    if (!def) return;
    if (kind === "ice") {
      const n = SPELL_TUNING.iceShards;
      for (let k = 0; k < n; k++) {
        const yaw = p.yaw + (((k / (n - 1)) * 2 - 1) * SPELL_TUNING.iceSpread * Math.PI) / 180;
        this.addShot(new Projectile(this.nextShotId++, def, PLAYER_ID, move.id, use, p.pos, yaw, null), move, "player");
      }
      return;
    }
    if (kind === "thunder") {
      for (const at of this.thunderPoints()) {
        const from = { x: at.x, y: at.y + SPELL_TUNING.thunderHeight, z: at.z };
        this.addShot(new Projectile(this.nextShotId++, def, PLAYER_ID, move.id, use, p.pos, p.yaw, null, { from, dir: { x: 0, y: -1, z: 0 } }), move, "player");
      }
      return;
    }
    // seekers fly to the lock / auto target; the thrown scythe (round 11) orbits the lock target only (unlocked: the hero)
    const lockT = this.lock.target && this.lock.target.alive && this.lock.target.id !== this.held?.id ? this.lock.target : null;
    const target = def.seek ? (this.lock.target ?? this.lock.auto) : def.orbit ? lockT : null;
    this.addShot(new Projectile(this.nextShotId++, def, PLAYER_ID, move.id, use, p.pos, p.yaw, target?.id ?? null), move, "player");
  }

  /** Thunder: the chests of up to 3 targets nearest the hero within range (fliers too); none = bolts around him. */
  private thunderPoints(): Vec3[] {
    const p = this.player;
    const near = this.targets
      .filter((t) => t.alive && t.id !== this.held?.id && Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z) <= SPELL_TUNING.thunderRange && !this.sealedOff(t))
      .map((t) => ({ t, d: Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z) }))
      .sort((a, b) => a.d - b.d || a.t.id - b.t.id)
      .slice(0, SPELL_TUNING.thunderBolts);
    if (near.length > 0) return near.map(({ t }) => centerOf(t));
    return [0, 1, 2].map((k) => localToWorld(p.pos, p.yaw + (k - 1) * 1.2, { x: 0, y: 1, z: 3 }));
  }

  /**
   * Fires the current gun from `hand` (playtest 2 #14: the twin pistols alternate R / L): aims at the lock / soft / auto
   * target's chest (else at the old flight line at the auto-aim edge) from the gun's aim point (aimFrom), the hero turns
   * to it from neutral. The shot
   * leaves that hand's drawn muzzle (GUN_BARRELS) and flies to the target's chest; its barrel is walked before it flies
   * (walkBarrel: a body against the hero is still hit, a wall across the barrel stops it). Ranges and the shotgun falloff
   * count from GUNS.rangeFrom, so they did not move with the muzzles. Pistols: one bullet. Shotgun: a pellet cone, each
   * pellet's damage by the distance it flew (round 11, pelletDamage). Rocket: one rocket (bigger, slower when `charged`);
   * it splashes on contact or at max range (Projectile.burst, applied in stepProjectiles like the Fire spell), the enemy
   * it touched included (round 11). Spread: a spray at seeded random angles (round 11).
   */
  private shoot(charged: boolean, hand: GunHand): void {
    const p = this.player;
    const gun = p.guns.view.gun;
    const target = this.lock.target ?? this.lock.auto;
    if (target && !p.fighter.move) p.yaw = yawTo(p.pos, target.pos);
    const eyeL = aimFrom(gun);
    const eye = localToWorld(p.pos, p.yaw, eyeL);
    const c = target ? centerOf(target) : null;
    // no target: the shot heads for the line every shot used to fly (GUNS.rangeFrom's height, straight ahead) at the
    // auto-aim's edge, so it still crosses an imp's height where it used to (review of playtest 2 #14); each gun straight
    // ahead of itself (the twin pistols fire two parallel lines)
    const ahead = (x: number) => localToWorld(p.pos, p.yaw, { x, y: GUNS.rangeFrom.y, z: this.lock.autoRange });
    const aimAt = c ?? ahead(eyeL.x);
    let aim: Vec3 = { x: Math.sin(p.yaw), y: 0, z: Math.cos(p.yaw) };
    const al = Math.hypot(aimAt.x - eye.x, aimAt.y - eye.y, aimAt.z - eye.z);
    if (al > 1e-3) aim = { x: (aimAt.x - eye.x) / al, y: (aimAt.y - eye.y) / al, z: (aimAt.z - eye.z) / al };
    const from = gunMuzzle(gun, hand, p.pos, p.yaw, aim);
    // each shot converges on the target from its own muzzle (a target inside the barrel's reach: straight along the aim)
    const goal = c ?? ahead((from.x - p.pos.x) * Math.cos(p.yaw) - (from.z - p.pos.z) * Math.sin(p.yaw));
    let dir = aim;
    {
      const dx = goal.x - from.x, dy = goal.y - from.y, dz = goal.z - from.z;
      const l = Math.hypot(dx, dy, dz);
      if (l > 1e-3 && dx * aim.x + dy * aim.y + dz * aim.z > 0) dir = { x: dx / l, y: dy / l, z: dz / l };
    }
    // the barrel starts on the body's axis at the shoulder (inside the hero's capsule, never inside a wall)
    const start = { x: p.pos.x, y: p.pos.y + gunBarrel(gun, hand).pivot.y, z: p.pos.z };
    const rangeFrom = localToWorld(p.pos, p.yaw, GUNS.rangeFrom);
    const barrel: BarrelSpec = { start, muzzle: from, rangeFrom, skin: p.radius };
    /**
     * A fan (shotgun, spread) used to open at GUNS.rangeFrom along `fanDir` (from there to the target's chest); it now
     * opens at the muzzle, up to 0.6 m on, so it is widened (review of playtest 2 #14): each pellet flies from the muzzle
     * to the very spot it used to reach on the first step of its flight that can touch the target (gun shots fly a fixed
     * grid of steps from the range point, Projectile `credit`), counted as having flown just as far there: the same
     * pellets land, at the same distances from the hero, for the same damage. No target: the spot at the gun's reach. A
     * spot within 1 m of the muzzle keeps the old direction (the barrel walk hits a target that close).
     */
    const toward = c ? { x: c.x - rangeFrom.x, y: c.y - rangeFrom.y, z: c.z - rangeFrom.z } : null;
    const depthToTarget = toward ? Math.hypot(toward.x, toward.y, toward.z) : 0;
    const fanDir: Vec3 = toward && depthToTarget > 1e-3 ? { x: toward.x / depthToTarget, y: toward.y / depthToTarget, z: toward.z / depthToTarget } : { x: Math.sin(p.yaw), y: 0, z: Math.cos(p.yaw) };
    const fan = (dirs: Vec3[], kind: ProjectileKind, halfDeg: number, reach: number, move: MoveDef): void => {
      const def = HERO_SHOTS.get(kind)!;
      const step = def.speed / 60;
      // the first step that can touch any target in the fan's cone (the aim target, or one nearer in the spray): a pellet
      // has flown at least as far as it has crossed the floor, so the target's distance across the floor less its radius
      // and the pellet's is never past the step that first touches it
      let front = Infinity;
      const cosCone = Math.cos(((halfDeg + 15) * Math.PI) / 180);
      for (const t of this.targets) {
        if (!t.alive || t.id === this.held?.id || this.sealedOff(t)) continue;
        const tc = centerOf(t);
        const vx = tc.x - rangeFrom.x, vy = tc.y - rangeFrom.y, vz = tc.z - rangeFrom.z;
        const l = Math.hypot(vx, vy, vz);
        if (t !== target && (l < 1e-3 || (vx * fanDir.x + vy * fanDir.y + vz * fanDir.z) / l < cosCone)) continue;
        front = Math.min(front, Math.hypot(vx, vz) - t.radius - def.radius);
      }
      if (!target) front = Infinity;
      const depth = Number.isFinite(front) ? Math.max(1, Math.ceil(front / step - 1e-6)) * step : reach;
      for (const o of dirs) {
        const x = rangeFrom.x + o.x * depth - from.x, y = rangeFrom.y + o.y * depth - from.y, z = rangeFrom.z + o.z * depth - from.z;
        const l = Math.hypot(x, y, z);
        // there it turns onto the line it used to fly along: from then on it is exactly where it used to be
        if (l > 1 && x * o.x + y * o.y + z * o.z > 0) this.fireGun(kind, move, use, { x: x / l, y: y / l, z: z / l }, barrel, depth - l, { at: depth, dir: o });
        else this.fireGun(kind, move, use, o, barrel);
      }
    };
    const use = ++this.gunUse;
    switch (gun) {
      case "pistols":
        this.fireGun("bullet", GUN_MOVES.shot, use, dir, barrel);
        break;
      case "shotgun":
        fan(spreadDirs(fanDir, SHOTGUN.spreadDeg, SHOTGUN.pellets), "pellet", SHOTGUN.spreadDeg / 2, SHOTGUN.range, GUN_MOVES.shotgun);
        break;
      case "rocket":
        // a fan of one at a target: the rocket's slow steps let a close one land a frame early from the muzzle's line
        if (target) fan([fanDir], charged ? "rocketCharged" : "rocket", 0, ROCKET.range, charged ? GUN_MOVES.rocketCharged : GUN_MOVES.rocket);
        else this.fireGun(charged ? "rocketCharged" : "rocket", charged ? GUN_MOVES.rocketCharged : GUN_MOVES.rocket, use, dir, barrel);
        break;
      case "spread":
        fan(randomSpreadDirs(fanDir, SPREAD.spreadDeg, SPREAD.shots, this.gunRng), "spreadShot", SPREAD.spreadDeg / 2, SPREAD.range, GUN_MOVES.spread);
        break;
    }
    const v = p.guns.view;
    v.aim.x = aim.x;
    v.aim.y = aim.y;
    v.aim.z = aim.z;
    v.shotUse = p.fighter.move ? p.fighter.useId : -1;
    this.emit({ type: "shot", actor: PLAYER_ID, charged, pos: xyz(from), dir, gun, hand });
  }

  /**
   * One hero gun shot from the barrel's muzzle along `dir`, its range counted from the barrel's range point: `credit` =
   * metres it counts as flown at the muzzle (default: how far the muzzle is past the range point along `dir`).
   */
  private fireGun(kind: ProjectileKind, move: MoveDef, use: number, dir: Vec3, b: BarrelSpec, credit = rangeAlong(b.muzzle, b.rangeFrom, dir), bend?: { at: number; dir: Vec3 }): void {
    const p = this.player;
    const shot = new Projectile(this.nextShotId++, HERO_SHOTS.get(kind)!, PLAYER_ID, move.id, use, p.pos, p.yaw, null, { from: b.muzzle, dir, travelled: credit, bend });
    this.addShot(shot, move, "player", { ...b, credit });
  }

  /**
   * Orb / bullet from an enemy's muzzle along its aim. A gun held out along the aim (the gunner's stats.barrel): the shot
   * leaves the drawn muzzle, its barrel walked first from the body's axis, its range counted from stats.muzzle.
   */
  private fireEnemyShot(e: Enemy, kind: ProjectileKind, move: MoveDef): void {
    const def = ENEMY_SHOTS.get(kind);
    if (!def) return;
    const from = e.muzzle();
    const dir = { ...e.enemy.aim };
    const b = e.stats.barrel;
    const rangeFrom = b ? localToWorld(e.pos, e.yaw, e.stats.muzzle) : null;
    const credit = rangeFrom ? rangeAlong(from, rangeFrom, dir) : 0;
    const shot = new Projectile(this.nextShotId++, def, e.id, move.id, e.mind.useId, e.pos, e.yaw, null, { from, dir, travelled: credit });
    this.addShot(shot, move, "enemy", b && rangeFrom ? { start: { x: e.pos.x, y: e.pos.y + b.pivot.y, z: e.pos.z }, muzzle: from, rangeFrom, skin: e.radius, credit } : undefined);
    if (kind === "bullet") this.emit({ type: "shot", actor: e.id, charged: false, pos: xyz(from), dir });
  }

  private addShot(shot: Projectile, move: MoveDef, team: Team, barrel?: Shot["barrel"]): void {
    const view: ProjectileView = { id: shot.id, kind: shot.def.kind, owner: shot.owner, pos: shot.pos, prevPos: shot.prevPos, yaw: shot.yaw, age: 0, phase: shot.phase, from: xyz(shot.pos) };
    this.shots.push({ p: shot, view, move, team, barrel, heroAt: xyz(this.player.pos) });
    this.projectiles.push(view);
    this.emit({ type: "projectile", id: shot.id, kind: shot.def.kind, owner: shot.owner, pos: xyz(shot.pos) });
  }

  /**
   * A new gun shot's barrel (playtest 2 #14): it spawned at its drawn muzzle, up to 1.4 m out from the shooter's axis, so
   * before its first flight step it is walked out along the barrel, from the axis to the muzzle every BARREL_STEP: a wall
   * or seal across the barrel stops it there, on the shooter's side (it never starts beyond one); past the shooter's own
   * body (`skin`) it is checked for hits at every step, so a body pressed against the shooter is still hit point-blank.
   * A shot that gets through is back on its muzzle and flies on.
   */
  private walkBarrel(s: Shot, shield: Target | null): void {
    const b = s.barrel!;
    s.barrel = undefined;
    const shot = s.p, team = s.team;
    const { start, muzzle } = b;
    const dx = muzzle.x - start.x, dy = muzzle.y - start.y, dz = muzzle.z - start.z;
    const len = Math.hypot(dx, dy, dz);
    const n = Math.max(1, Math.ceil(len / BARREL_STEP));
    const at = { x: start.x, y: start.y, z: start.z };
    const free = { x: start.x, y: start.y, z: start.z };
    // the range it counts as flown at a point of the barrel: its muzzle credit less the barrel still ahead (never below 0)
    const flown = (i: number) => b.credit - (len * (n - i)) / n;
    let last = 0;
    for (let i = 0; i <= n; i++) {
      at.x = start.x + (dx * i) / n;
      at.y = start.y + (dy * i) / n;
      at.z = start.z + (dz * i) / n;
      if (this.shotBlocked(at.x, at.y, at.z)) {
        shot.placeAt(free, flown(last));
        shot.stop();
        return;
      }
      free.x = at.x;
      free.y = at.y;
      free.z = at.z;
      last = i;
      if ((len * i) / n < b.skin) continue;
      shot.placeAt(at, flown(i));
      if (team === "player") this.playerShotHits(s);
      else this.enemyShotHits(s, shield);
      if (shot.done || s.team !== team) return; // it hit, or a point-blank perfect guard sent it back from here
    }
    shot.placeAt(muzzle, b.credit);
  }

  /** A flying shot ends here: inside the ground or a solid, or past the arena's round bound (as in Projectile.step). */
  private shotBlocked(x: number, y: number, z: number): boolean {
    return Math.hypot(x, z) > this.bounds || this.ground.blocked(x, y, z);
  }

  private stepProjectiles(dt: number): void {
    if (this.shots.length === 0) return;
    const player = this.player;
    const world = {
      arenaRadius: this.bounds,
      floorAt: (x: number, z: number, y: number) => this.ground.floorAt(x, z, y),
      blocked: (x: number, y: number, z: number) => this.ground.blocked(x, y, z),
      ownerCenter: (owner: number) => (owner === PLAYER_ID ? { x: player.pos.x, y: player.pos.y + 1.1, z: player.pos.z } : null),
      targetCenter: (id: number) => {
        const t = this.targetById(id);
        return t && t.alive ? centerOf(t) : null;
      },
    };
    const shield = this.shieldVictim();
    for (const s of this.shots) {
      const shot = s.p;
      // a new gun shot first walks its barrel (point-blank hits, a wall across it), then flies its first step
      if (s.barrel) this.walkBarrel(s, shield);
      if (!shot.done) shot.step(dt, world);
      if (!shot.done) {
        if (s.team === "player") this.playerShotHits(s);
        else this.enemyShotHits(s, shield);
      }
      s.view.yaw = shot.yaw;
      s.view.age = shot.age;
      s.view.phase = shot.phase;
      if (shot.done) {
        this.emit({ type: "projectileEnd", id: shot.id, kind: shot.def.kind, pos: xyz(shot.pos) });
        if (shot.def.seek?.returns && shot.owner === PLAYER_ID) player.fighter.catchBlade();
        if (shot.def.orbit && shot.owner === PLAYER_ID) player.fighter.catchScythe();
        if (shot.def.burst && s.team === "player") this.burst(s);
      }
    }
    for (let i = this.shots.length - 1; i >= 0; i--) if (this.shots[i]!.p.done) this.removeShot(i);
  }

  /** A hero shot (or one he sent back) hits every target it touches where it is now (non-piercing: the first one ends it). */
  private playerShotHits(s: Shot): void {
    const shot = s.p, player = this.player;
    for (const t of this.targets) {
      if (!t.alive || t.id === this.held?.id || this.sealedOff(t, s.heroAt) || !shot.tryHit(t.id, t)) continue;
      // push along the flight, not from the shot's centre (a fast shot may already be past the victim's)
      const from = pushFrom(t.pos, shot.vel, player.pos);
      const r = s.reflected;
      // round 11: a shotgun pellet hits harder the closer it was fired
      const def = r?.hit ?? (shot.def.kind === "pellet" ? { ...shot.def.hit, damage: pelletDamage(shot.distance) } : shot.def.hit);
      this.applyHit({ move: s.move, use: r?.use ?? shot.use, def, from, fromYaw: shot.yaw, source: shot.hitCenter(), melee: false, guardFrom: r ? shot.pos : player.pos }, t);
      if (r && !t.alive) {
        const rank = this.style.rank;
        this.style.addHit("reflect.kill", r.use, REFLECT.killStyle, t.id); // a kill with the enemy's own shot
        this.rankChanged(rank);
      }
    }
  }

  /** An enemy shot where it is now: the held human shield, a perfect dodge, the hero's guard (a perfect one sends it back) or a hit. */
  private enemyShotHits(s: Shot, shield: Target | null): void {
    const shot = s.p, player = this.player;
    if (shield && this.shieldFacing(shot.vel) && shot.tryHit(shield.id, shot.overlaps(shield) ? shield : player)) {
      // human shield (round 9): a shot coming at the hero's front that would reach him or the held body hits the body
      this.shieldHit(shot.def.hit, shield, pushFrom(shield.pos, shot.vel, shot.pos));
    } else if (player.dodging && (shot.graze(PLAYER_ID, player) || shot.graze(PLAYER_ID, player.dodgeGhost))) {
      this.perfectDodge(shot.owner); // flies on through the rolling hero
    } else if (player.vulnerable && shot.overlaps(player)) {
      // guard check from where the shot came from (a little back along its flight)
      const v = shot.vel;
      const l = Math.hypot(v.x, v.y, v.z) || 1;
      const back = { x: shot.pos.x - (v.x / l) * 2, y: shot.pos.y - (v.y / l) * 2, z: shot.pos.z - (v.z / l) * 2 };
      if (resolveGuard(player.guardInput(), shot.def.hit, player.pos, player.yaw, back) === "perfect") {
        player.perfectGuard(this.frame);
        this.emit({ type: "guard", defender: PLAYER_ID, attacker: shot.owner, perfect: true, pos: xyz(shot.pos) });
        this.reflectShot(s, "guard");
      } else if (shot.tryHit(PLAYER_ID, player)) {
        this.hitPlayer(shot.owner, s.move, shot.def.hit, pushFrom(player.pos, v, back), shot.yaw, shot.hitCenter(), back);
      }
    }
  }

  /** Sends an enemy shot back at its shooter: the hero's now, homing, never hurting him. */
  private reflectShot(s: Shot, by: "guard" | "attack"): void {
    const shooter = s.p.owner;
    const base = s.p.def.hit;
    const hit: HitDef = by === "guard"
      ? { ...base, damage: base.damage * REFLECT.guardMul, reaction: "stagger", push: { back: 2, up: 0 }, stun: REFLECT.stun, style: REFLECT.style, heavy: true }
      : { ...base, style: REFLECT.style };
    s.team = "player";
    s.heroAt = xyz(this.player.pos);
    s.move = REFLECT_MOVES[by];
    s.reflected = { hit, use: ++this.reflectUse };
    s.p.reflect(PLAYER_ID, shooter, REFLECT.speed, REFLECT.life);
    s.barrel = undefined; // sent back mid-barrel (a point-blank perfect guard): it flies back from where it is
    s.view.owner = PLAYER_ID;
    s.view.reflected = true;
    s.view.from = xyz(s.p.pos); // its tracer starts over from here
    this.emit({ type: "reflect", id: s.p.id, kind: s.p.def.kind, by, pos: xyz(s.p.pos), target: shooter });
  }

  /** A hero hit shape bats an enemy shot back (once per shot per swing). */
  private batShots(def: HitDef, slot: number): void {
    const p = this.player;
    const f = p.fighter;
    for (const s of this.shots) {
      if (s.team !== "enemy" || s.p.done) continue;
      const key = SHOT_KEY + s.p.id;
      if (!f.tracker.canHit(def, slot, key, f.tick)) continue;
      const c = s.p.hitCenter();
      const r = s.p.def.radius;
      if (!shapeHits(activeShape(def, f.frame, SWEEP_SCRATCH), p.pos, p.yaw, { pos: { x: c.x, y: c.y - r, z: c.z }, radius: r, height: 2 * r })) continue;
      f.tracker.record(slot, key, f.tick);
      this.reflectShot(s, "attack");
    }
  }

  /**
   * Burst where a shot ended (Fire, rockets): every target near it takes the burst hit, pushed outward. Fire's
   * burst spares the one its orb hit; a rocket's (round 11) hits the enemy it touched too (direct hit + splash). The
   * ground, a wall or a seal between the blast and a target's chest shields it (review of playtest 2 #14: a rocket
   * bursting on a wall hit the imps behind it).
   */
  private burst(s: Shot): void {
    const shot = s.p;
    const b = shot.def.burst!;
    const c = shot.pos;
    const rocket = shot.def.kind === "rocket" || shot.def.kind === "rocketCharged";
    for (const t of this.targets) {
      if (!t.alive || t.id === this.held?.id || (!rocket && !shot.tracker.canHit(shot.def.hit, 0, t.id, shot.age))) continue;
      const d = Math.hypot(t.pos.x - c.x, t.pos.z - c.z);
      if (d > b.radius + t.radius || c.y < t.pos.y - 1 || c.y > t.pos.y + t.height + 1) continue;
      if (this.sealedOff(t, s.heroAt) || this.lineBlocked(c, centerOf(t))) continue;
      this.applyHit({ move: s.move, use: shot.use, def: b.hit, from: { x: c.x, y: t.pos.y, z: c.z }, fromYaw: shot.yaw, source: c, melee: false, guardFrom: c }, t);
    }
  }

  /** The ground or a solid (a wall, a closed seal) lies on the line from `a` to `b`, tested every PROJ.sweep m (ends excluded). */
  private lineBlocked(a: Vec3, b: Vec3): boolean {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const n = Math.ceil(Math.hypot(dx, dy, dz) / PROJ.sweep);
    for (let k = 1; k < n; k++) if (this.ground.blocked(a.x + (dx * k) / n, a.y + (dy * k) / n, a.z + (dz * k) / n)) return true;
    return false;
  }

  private removeShot(i: number): void {
    const view = this.shots[i]!.view;
    this.shots.splice(i, 1);
    this.projectiles.splice(this.projectiles.indexOf(view), 1);
  }

  // ---------------------------------------------------------------- wells (round 9: Gravity, Magnet, Aero)

  /** `id` is pinned in a Gravity or Magnet well right now: its position is set there, not by normal physics. */
  private inWell(id: number): boolean {
    return (this.gravityWell?.ids.has(id) ?? false) || (this.magnetWell?.ids.has(id) ?? false);
  }

  /**
   * Living, ungrabbed targets in the hero's reach (sealedOff) within `radius` m of `at` (flat distance) and not in `skip`, in id order. Round 11
   * (decision "Gravity"): training dummies are pulled too; a well lifts them like any victim, the crush / the
   * Magnet's end crush knocks them down and they get up where they land, like after any other knockdown.
   */
  private nearby(at: Vec3, radius: number, skip: Well | null): Target[] {
    return this.targets.filter((t) => t.alive && t.id !== this.held?.id && !skip?.ids.has(t.id) && Math.hypot(t.pos.x - at.x, t.pos.z - at.z) <= radius && !this.sealedOff(t));
  }

  /**
   * Captures `cand` into a new well round `center`: bodies reset and lifted (pin()'s convention),
   * brains interrupted (they give back their attack token and read as helpless), thrown missiles
   * stopped, and each gets a slot on a shell sized for the crowd (combat/wells.ts).
   */
  private makeWell(center: Vec3, cand: readonly Target[], minShell: number, move: MoveDef, use: number, view: WellView): Well {
    const n = cand.length;
    const slots = cand.map((t, i): WellSlot => {
      t.body.reset();
      t.hurt.airborne = true;
      if (t instanceof Enemy) t.mind.interrupt(this.tokens, MIND.interruptCooldown);
      const th = this.thrown.findIndex((x) => x.id === t.id);
      if (th >= 0) this.thrown.splice(th, 1);
      return { id: t.id, dir: clumpDir(i, n, { x: 0, y: 0, z: 0 }), lift: t.height * 0.55, start: xyz(t.pos) };
    });
    const shell = n <= 1 ? 0 : clumpShell(cand.map((t) => clumpSize(t.radius, t.height)), minShell);
    return { center, ids: new Set(cand.map((t) => t.id)), slots, shell, phase: "pull", t: 0, spin: 0, move, use, nextTick: MAGNET.tickEvery, view };
  }

  /** Feet position of slot `s` on the shell (radius `shell`), turned by the well's spin; never under the floor (a slope on the field). */
  private clumpPos(w: Well, s: WellSlot, shell: number, out: Vec3): void {
    const c = Math.cos(w.spin), sn = Math.sin(w.spin);
    const d = s.dir;
    out.x = w.center.x + (d.x * c + d.z * sn) * shell;
    out.z = w.center.z + (-d.x * sn + d.z * c) * shell;
    const y = w.center.y + d.y * shell - s.lift;
    out.y = Math.max(this.ground.floorAt(out.x, out.z, y) + 0.05, y);
  }

  /** Drops dead / removed victims from a well before it advances this step. */
  private pruneWell(w: Well): void {
    for (const s of w.slots) {
      if (!w.ids.has(s.id)) continue;
      const t = this.targetById(s.id);
      if (!t || !t.alive) w.ids.delete(s.id);
    }
  }

  /**
   * Places every live victim: eased from its start toward its slot by `k` (0..1 over the pull; 1 =
   * on the slot), turning to face the centre (they struggle toward the singularity; WELL_TURN, no snap
   * on capture), on a shell of radius `shell`.
   */
  private placeWell(w: Well, k: number, shell: number): void {
    const e = 1 - (1 - k) * (1 - k); // fast start, settles into the clump
    const turn = WELL_TURN / 60;
    for (const s of w.slots) {
      if (!w.ids.has(s.id)) continue;
      const t = this.targetById(s.id)!;
      this.clumpPos(w, s, shell, WELL_SCRATCH);
      const st = s.start;
      t.pos.set(st.x + (WELL_SCRATCH.x - st.x) * e, st.y + (WELL_SCRATCH.y - st.y) * e, st.z + (WELL_SCRATCH.z - st.z) * e);
      this.carryFrom(t.prevPos, t); // from where the last step left it: a clump beside a wall never pulls through it
      if (Math.hypot(w.center.x - t.pos.x, w.center.z - t.pos.z) > 0.05) t.yaw += Math.max(-turn, Math.min(turn, angleDiff(t.yaw, yawTo(t.pos, w.center))));
      t.hurt.stun = Math.max(t.hurt.stun, 2); // helpless while held (no guard, no reaction commands)
    }
  }

  /** Copies a well's state into its view record (or marks it off). */
  private static writeWellView(v: WellView, w: Well | null, shell: number): void {
    v.active = w !== null;
    v.ids.length = 0;
    if (!w) return;
    v.phase = w.phase;
    v.t = w.t;
    v.center.x = w.center.x;
    v.center.y = w.center.y;
    v.center.z = w.center.z;
    v.shell = shell;
    for (const s of w.slots) if (w.ids.has(s.id)) v.ids.push(s.id);
  }

  /** The Aero barrier and any cleared well, for the view (wells write their own view as they step). */
  private syncFields(): void {
    if (!this.gravityWell) World.writeWellView(this.fields.gravity, null, 0);
    if (!this.magnetWell) World.writeWellView(this.fields.magnet, null, 0);
    this.fields.aeroLeft = this.aeroLeft;
  }

  /**
   * Gravity spawn frame: a ball above the hero captures every target within GRAVITY.radius. A re-cast
   * while the last ball still holds crushes that clump first (the running crush is never lost), and
   * Gravity takes over a Magnet clump (the Magnet orb lets go of whoever it pulls in).
   */
  private startGravityWell(move: MoveDef, use: number): void {
    if (this.gravityWell) this.crushGravityWell(this.gravityWell);
    const p = this.player;
    const center = localToWorld(p.pos, p.yaw, { x: 0, y: GRAVITY.height, z: GRAVITY.ahead });
    const cand = this.nearby(p.pos, GRAVITY.radius, null);
    const mw = this.magnetWell;
    if (mw) for (const t of cand) mw.ids.delete(t.id);
    this.gravityWell = this.makeWell(center, cand, GRAVITY.clumpRadius, move, use, this.fields.gravity);
    World.writeWellView(this.fields.gravity, this.gravityWell, 0);
    this.emit({ type: "gravityWell", phase: "pull", pos: xyz(center) });
  }

  private stepGravityWell(): void {
    const w = this.gravityWell;
    if (!w) return;
    this.pruneWell(w);
    w.spin += GRAVITY.spinRate / 60;
    w.t++;
    if (w.phase === "pull") {
      this.placeWell(w, Math.min(1, w.t / GRAVITY.pullFrames), w.shell);
      if (w.t >= GRAVITY.pullFrames) { w.phase = "hold"; w.t = 0; }
      World.writeWellView(w.view, w, w.shell);
      return;
    }
    // hold: the clump squeezes in toward the ball, then the crush lands
    const k = Math.min(1, w.t / GRAVITY.holdFrames);
    const shell = w.shell * (1 - (1 - GRAVITY.squeeze) * k * k);
    this.placeWell(w, 1, shell);
    World.writeWellView(w.view, w, shell);
    if (w.t >= GRAVITY.holdFrames) this.crushGravityWell(w);
  }

  /** The crush: a share of each victim's current HP (GRAVITY_HIT.hpPercent); they are airborne, so it slams them down. */
  private crushGravityWell(w: Well): void {
    this.gravityWell = null;
    World.writeWellView(w.view, null, 0);
    this.emit({ type: "gravityWell", phase: "crush", pos: xyz(w.center) });
    for (const s of w.slots) {
      if (!w.ids.has(s.id)) continue;
      const t = this.targetById(s.id);
      if (t && t.alive) this.applyHit({ move: w.move, use: w.use, def: GRAVITY_HIT, from: w.center, fromYaw: 0, source: w.center, melee: false, guardFrom: w.center }, t);
    }
  }

  /**
   * Magnet spawn frame: an orb over the lock / auto target (else ahead of the hero) starts pulling its
   * own group in. A re-cast lets the last clump go first; targets held by a Gravity ball stay there.
   */
  private startMagnetWell(move: MoveDef, use: number): void {
    if (this.magnetWell) this.releaseMagnetWell(this.magnetWell);
    const p = this.player;
    const target = this.lock.target ?? this.lock.auto;
    const aim = target && target.alive ? target.pos : localToWorld(p.pos, p.yaw, { x: 0, y: 0, z: MAGNET.ahead });
    // MAGNET.height over the floor under the orb (over world y = 0 it was buried inside a hill on the field)
    const center: Vec3 = { x: aim.x, y: this.ground.floorAt(aim.x, aim.z, aim.y) + MAGNET.height, z: aim.z };
    const cand = this.nearby(center, MAGNET.radius, this.gravityWell);
    this.magnetWell = this.makeWell(center, cand, MAGNET.clumpRadius, move, use, this.fields.magnet);
    World.writeWellView(this.fields.magnet, this.magnetWell, 0);
    this.emit({ type: "magnetWell", phase: "pull", pos: xyz(center) });
  }

  private stepMagnetWell(): void {
    const w = this.magnetWell;
    if (!w) return;
    this.pruneWell(w);
    w.spin += MAGNET.spinRate / 60;
    w.t++;
    if (w.phase === "pull") {
      this.placeWell(w, Math.min(1, w.t / MAGNET.pullFrames), w.shell);
      if (w.t >= MAGNET.pullFrames) { w.phase = "hold"; w.t = 0; }
      World.writeWellView(w.view, w, w.shell);
      return;
    }
    this.placeWell(w, 1, w.shell);
    World.writeWellView(w.view, w, w.shell);
    if (w.t >= w.nextTick) {
      w.nextTick += MAGNET.tickEvery;
      this.emit({ type: "magnetWell", phase: "tick", pos: xyz(w.center) });
      for (const s of w.slots) {
        if (!w.ids.has(s.id)) continue;
        const t = this.targetById(s.id);
        if (t && t.alive) this.applyHit({ move: w.move, use: w.use, def: MAGNET_TICK_HIT, from: w.center, fromYaw: 0, source: w.center, melee: false, guardFrom: w.center }, t);
      }
    }
    if (w.t >= MAGNET.holdFrames) this.crushMagnetWell(w);
  }

  /**
   * Round 11 (decision "Magnet", KH2): the hold ends in a small crush that knocks the whole clump down: every victim
   * takes MAGNET_CRUSH_HIT (a slam, pushed out from the orb) and lands knocked down.
   */
  private crushMagnetWell(w: Well): void {
    this.magnetWell = null;
    World.writeWellView(w.view, null, 0);
    this.emit({ type: "magnetWell", phase: "crush", pos: xyz(w.center) });
    for (const s of w.slots) {
      if (!w.ids.has(s.id)) continue;
      const t = this.targetById(s.id);
      if (t && t.alive) this.applyHit({ move: w.move, use: w.use, def: MAGNET_CRUSH_HIT, from: w.center, fromYaw: 0, source: w.center, melee: false, guardFrom: w.center }, t);
    }
  }

  /** Magnet lets go early (a re-cast, Gravity taking over): the victims fall from wherever they are (fliers catch themselves at their hover height). */
  private releaseMagnetWell(w: Well): void {
    this.magnetWell = null;
    World.writeWellView(w.view, null, 0);
    this.emit({ type: "magnetWell", phase: "release", pos: xyz(w.center) });
  }

  /**
   * Aero spawn frame: round 11 (decision "Aero") a shove pulse first pushes every target within AERO.pulseRadius m
   * away from the hero (AERO_PULSE_HIT, once; the barrier's own contact ticks then wait AERO.tickEvery for them),
   * then the wind barrier starts around the hero.
   */
  private startAero(): void {
    this.aeroLeft = AERO.frames;
    this.aeroHitAt.clear();
    const p = this.player;
    this.emit({ type: "aero", pos: xyz(p.pos), radius: AERO.pulseRadius });
    const use = ++this.aeroUse;
    for (const t of this.targets) {
      if (!t.alive || t.id === this.held?.id || this.inWell(t.id)) continue;
      const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > AERO.pulseRadius + t.radius || this.sealedOff(t)) continue;
      this.aeroHitAt.set(t.id, this.frame);
      const l = d || 1;
      this.applyHit({
        move: SPELLS.aero.move, use, def: AERO_PULSE_HIT,
        from: p.pos, fromYaw: Math.atan2(dx / l, dz / l), source: p.pos, melee: false, guardFrom: p.pos,
      }, t);
    }
  }

  /** Knocks back (or launches an airborne / light one) whoever is touching the barrier, at most once every AERO.tickEvery frames per target. */
  private stepAero(): void {
    if (this.aeroLeft <= 0) return;
    this.aeroLeft--;
    const p = this.player;
    const reach = p.radius + AERO.radius;
    for (const t of this.targets) {
      if (!t.alive || t.id === this.held?.id || this.inWell(t.id)) continue;
      if (Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z) > reach + t.radius || this.sealedOff(t)) continue;
      const last = this.aeroHitAt.get(t.id) ?? -1e9;
      if (this.frame - last < AERO.tickEvery) continue;
      this.aeroHitAt.set(t.id, this.frame);
      const light = t.hurt.airborne || (t instanceof Enemy && t.kind === "imp");
      const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      // every barrier tick is a hit of the cast's one use (like a multi-hit move): one entry in the style memory
      this.applyHit({
        move: SPELLS.aero.move, use: this.aeroUse, def: light ? AERO_LAUNCH_HIT : AERO_KNOCKBACK_HIT,
        from: p.pos, fromYaw: Math.atan2(dx / l, dz / l), source: p.pos, melee: false, guardFrom: p.pos,
      }, t);
    }
  }

  // ---------------------------------------------------------------- bodies

  private stepTargets(dt: number): void {
    for (const t of this.targets) {
      if (t.id === this.held?.id || this.inWell(t.id)) continue; // pinned in the hero's grip, or a well
      if (!t.alive) {
        if (t.enemy) {
          t.body.step(dt, this.bounds, this.floorFn); // a corpse still falls
          continue;
        }
        if (t.respawnIn > 0 && --t.respawnIn === 0) {
          t.respawn();
          this.emit({ type: "spawn", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
        }
        continue;
      }
      const land = t.body.step(dt, this.bounds, this.floorFn);
      if (land) this.emit({ type: "land", actor: t.id, pos: xyz(t.pos), hard: land.hard });
    }
    this.stepThrown(dt);
    this.removeCorpses();
    this.separate();
    for (const t of this.targets) t.syncCollider();
  }

  private removeCorpses(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]!;
      if (e.alive || ++e.deadFor < CORPSE_FRAMES) continue;
      this.tokens.forget(e.id);
      e.dispose();
      this.enemies.splice(i, 1);
      this.targets.splice(this.targets.indexOf(e), 1);
    }
  }

  /**
   * Soft push so bodies never overlap: targets apart from each other, and out of the hero (he is
   * authoritative). Standing dummies already block the hero through Havok; this covers the airborne
   * ones (the hero carries a juggled dummy along with an air spin) and knockback slides. Downed
   * dummies are stepped over, so they are left alone. Heavy bodies (dummies, brutes) give way less:
   * an imp swarm flows round a dummy instead of shoving it. A held victim is left where the grip puts it.
   *
   * Every pair is visited in id order and pushed in place (a push moves bodies the later pairs see), as it
   * always was; the pair loop runs on copies of the positions in flat arrays and writes them back once
   * (same arithmetic, bit-identical results), with an exact early out for pairs further apart than their
   * radii along x or z (Math.hypot(dx, dz) >= |dx|). It was a third of the sim step at 150 enemies.
   */
  private separate(): void {
    const ts = this.targets;
    const n = ts.length;
    if (SEP.cap < n) SEP = sepBuffers(Math.max(n, SEP.cap * 2));
    const { x: X, z: Z, y: Y, h: H, r: R, w: W, on: ON, moved: MV } = SEP;
    const heldId = this.held?.id;
    for (let i = 0; i < n; i++) {
      const t = ts[i]!;
      X[i] = t.pos.x;
      Z[i] = t.pos.z;
      Y[i] = t.pos.y;
      H[i] = t.height;
      R[i] = t.radius;
      W[i] = t.kind === "dummy" || t.kind === "brute" ? 3 : 1;
      ON[i] = t.alive && t.id !== heldId && !this.inWell(t.id) ? 1 : 0;
      MV[i] = 0;
    }
    const p = this.player;
    const px = p.pos.x, py = p.pos.y, pz = p.pos.z, ph = p.height, pr = p.radius;
    for (let i = 0; i < n; i++) {
      if (ON[i] === 0) continue;
      const yi = Y[i]!, hi = H[i]!, ri = R[i]!, wi = W[i]!; // never change here (only x / z do)
      for (let j = i + 1; j < n; j++) {
        // push(a = i, b = j): b gives way by the weight share, a by the rest
        if (ON[j] === 0 || yi > Y[j]! + H[j]! || Y[j]! > yi + hi) continue;
        const minDist = ri + R[j]!;
        const dx = X[j]! - X[i]!;
        if (dx >= minDist || dx <= -minDist) continue;
        const dz = Z[j]! - Z[i]!;
        if (dz >= minDist || dz <= -minDist) continue;
        const d = Math.hypot(dx, dz);
        if (d >= minDist) continue;
        const bShare = wi / (wi + W[j]!);
        const nx = d > 1e-4 ? dx / d : 1;
        const nz = d > 1e-4 ? dz / d : 0;
        const over = minDist - d;
        X[j] = X[j]! + nx * over * bShare;
        Z[j] = Z[j]! + nz * over * bShare;
        MV[j] = 1;
        if (bShare < 1) {
          X[i] = X[i]! - nx * over * (1 - bShare);
          Z[i] = Z[i]! - nz * over * (1 - bShare);
          MV[i] = 1;
        }
      }
      // push(a = the hero, b = i, share 1): the hero is authoritative, only the target moves
      if (ts[i]!.hurt.down || py > yi + hi || yi > py + ph) continue;
      const minDist = ri + pr;
      const dx = X[i]! - px;
      const dz = Z[i]! - pz;
      const d = Math.hypot(dx, dz);
      if (d >= minDist) continue;
      const nx = d > 1e-4 ? dx / d : 1;
      const nz = d > 1e-4 ? dz / d : 0;
      const over = minDist - d;
      X[i] = X[i]! + nx * over * 1;
      Z[i] = Z[i]! + nz * over * 1;
      MV[i] = 1;
    }
    for (let i = 0; i < n; i++) {
      if (MV[i] === 0) continue;
      const pos = ts[i]!.pos;
      pos.x = X[i]!;
      pos.z = Z[i]!;
    }
    const g = this.ground;
    for (let i = 0; i < n; i++) {
      const t = ts[i]!;
      if (ON[i] === 0) continue;
      t.body.keepInside(this.bounds);
      // field: out of the ruins' walls, the landmarks, the rim cliffs and closed zone seals (enemies are not
      // Havok bodies: nothing else stops them); from the side each came from, so a thrown body cannot tunnel
      if (g.pushOut(t.pos, t.radius, t.height, t.body.vel, t.prevPos) && g.impact >= SLAM_SPEED && (t.hurt.airborne || t.hurt.reaction !== null)) {
        this.emit({ type: "wallSlam", actor: t.id, pos: xyz(t.pos), speed: g.impact, seal: g.impactSeal });
      }
    }
  }

  /** Fills the hitbox view's buffers from the current state (end of a step). */
  private collectDebug(): void {
    const b = this.dbg;
    b.begin(this.frame);
    const p = this.player;
    const f = p.fighter;
    if (f.move) {
      const frame = f.landFrame >= 0 ? f.landFrame : f.frame;
      for (const { def, slot } of f.activeHits()) this.debugHit(PLAYER_ID, f.move.id, frame, activeShape(def, frame, SWEEP_SCRATCH), p.pos, p.yaw, this.dbgConnected.has(PLAYER_ID * 256 + slot));
      const fd = findFrameData(f.move.id);
      if (fd) {
        const h = b.hero();
        h.move = fd.id;
        h.frame = f.frame;
        h.total = fd.total;
        h.phase = f.landFrame >= 0 ? "recovery" : movePhase(fd, f.frame);
        h.startup = fd.startup;
        h.cancelFrom = fd.cancelFrom;
        h.cancellable = f.landFrame < 0 && f.frame >= f.move.cancelFrom;
      }
    }
    for (const e of this.enemies) {
      const a = e.mind.attack;
      if (!e.alive || !a) continue;
      for (const { def, slot } of e.mind.activeHits()) this.debugHit(e.id, a.move.id, e.mind.frame, def.shape, e.pos, e.yaw, this.dbgConnected.has(e.id * 256 + slot));
    }
    const hero = b.hurt();
    hero.id = PLAYER_ID;
    hero.kind = "hero";
    hero.team = "player";
    setVec(hero.pos, p.pos);
    hero.radius = p.radius;
    hero.height = p.height;
    hero.invuln = !p.vulnerable;
    for (const t of this.targets) {
      if (!t.alive || t.id === this.held?.id) continue;
      const h = b.hurt();
      h.id = t.id;
      h.kind = t.kind;
      h.team = "enemy";
      setVec(h.pos, t.pos);
      h.radius = t.radius;
      h.height = t.height;
      h.invuln = false;
    }
    for (const s of this.shots) {
      const o = b.shot();
      o.id = s.p.id;
      o.kind = s.p.def.kind;
      o.owner = s.p.owner;
      o.team = s.team;
      setVec(o.pos, s.p.hitCenter());
      o.r = s.p.def.radius;
    }
    if (p.guard.up) {
      const g = b.guard();
      g.owner = PLAYER_ID;
      setVec(g.pos, p.pos);
      g.yaw = p.yaw;
      g.halfAngle = GUARD.frontHalf;
      g.held = p.guard.held;
      g.perfect = p.guardInput().canPerfect && p.guard.held < GUARD.perfectWindow;
      g.perfectLeft = g.perfect ? GUARD.perfectWindow - p.guard.held : 0;
    }
    for (const e of this.enemies) {
      if (!e.guarding) continue;
      const g = b.guard();
      g.owner = e.id;
      setVec(g.pos, e.pos);
      g.yaw = e.yaw;
      g.halfAngle = GUARD.frontHalf;
      g.held = 0;
      g.perfect = false;
      g.perfectLeft = 0;
    }
  }

  private debugHit(attacker: number, move: string, frame: number, shape: HitDef["shape"], origin: Vec3, yaw: number, connected: boolean): void {
    const h = this.dbg.hit();
    h.attacker = attacker;
    h.move = move;
    h.frame = frame;
    h.connected = connected;
    h.yaw = yaw;
    if (shape.kind === "arc") {
      h.kind = "arc";
      setVec(h.center, origin);
      h.r = 0;
      h.rMin = shape.rMin;
      h.rMax = shape.rMax;
      h.a0 = shape.a0;
      h.a1 = shape.a1;
      h.y0 = shape.y0;
      h.y1 = shape.y1;
    } else {
      h.kind = "sphere";
      setVec(h.center, localToWorld(origin, yaw, shape.at));
      h.r = shape.r;
      h.rMin = h.rMax = h.a0 = h.a1 = h.y0 = h.y1 = 0;
    }
  }

  /** Plain-data view of the state for tools and tests. */
  snapshot() {
    const p = this.player;
    const c = p.combat;
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const v3 = (v: Vec3): [number, number, number] => [r(v.x), r(v.y), r(v.z)];
    return {
      frame: this.frame,
      player: {
        pos: v3(p.pos), vel: v3(p.vel), yaw: r(p.yaw), grounded: p.grounded, motion: p.motion,
        state: c.state, move: c.move?.id ?? null, frame: c.frame, land: p.fighter.landFrame, charge: c.charge, chargeLevel: c.chargeLevel,
        bladeOut: c.bladeOut, scytheOut: c.scytheOut ?? true, floatLeft: p.fighter.floatLeft, hp: p.hp, hpMax: p.hpMax,
        guard: { up: p.guard.up, held: p.guard.held, lastPerfect: p.guard.lastPerfect, air: p.guard.air ?? false },
        airJumps: p.airJumps, magnet: c.magnet ?? false, spellLoadout: [...p.spellLoadout], dodge: { ...p.dodge },
        abilities: { ap: p.abilities.ap, apMax: p.abilities.apMax, equipped: [...p.abilities.equipped] },
        hurt: { reaction: p.hurt.reaction, down: p.hurt.down, stun: p.hurt.stun, getUp: p.hurt.getUp ?? 0, ko: p.ko, invuln: p.invuln },
        weapon: c.weapon ?? "blade", mp: r(p.mp.value), mpMax: p.mp.max, items: { ...p.items.counts }, deck: p.deck.open,
        guns: { gun: p.guns.view.gun, charge: p.guns.view.charge, level: p.guns.view.level, lastShot: p.guns.view.lastShot }, surge: c.surge,
      },
      lock: this.lock.target?.id ?? null,
      lockArmed: this.lock.armed,
      soft: this.lock.soft?.id ?? null,
      targets: this.targets.map((t) => ({
        id: t.id, kind: t.kind, pos: v3(t.pos), alive: t.alive, hp: t.hp,
        reaction: t.hurt.reaction, airborne: t.hurt.airborne, down: t.hurt.down, stun: t.hurt.stun,
      })),
      enemies: this.enemies.map((e) => ({
        id: e.id, kind: e.kind, hp: e.hp, alive: e.alive, state: e.enemy.state, move: e.enemy.move?.id ?? null, frame: e.enemy.frame,
        tell: e.enemy.tell, guarding: e.enemy.guarding, pos: v3(e.pos), yaw: r(e.yaw), aim: v3(e.enemy.aim),
        reaction: e.hurt.reaction, airborne: e.hurt.airborne, down: e.hurt.down, cooldown: e.mind.cooldown, slow: e.slow, shield: e.enemy.shield ?? null,
      })),
      ai: this.ai,
      /** Attack slots handed out (attacking or closing in), and how many of those attacks are running. */
      tokens: this.tokens.count,
      attacking: this.tokens.attacking,
      difficulty: this.difficulty,
      counter: this.counter ? { ...this.counter } : null,
      reaction: { command: this.reaction.command, target: this.reaction.target, active: this.reaction.active ? { ...this.reaction.active } : null },
      held: this.held?.id ?? null,
      pulls: this.pulls.map((q) => q.id),
      reel: this.player.reelTarget,
      projectiles: this.shots.map((s) => ({ id: s.p.id, kind: s.p.def.kind, owner: s.p.owner, pos: v3(s.p.pos), phase: s.p.phase, age: s.p.age })),
      style: { rank: this.style.rank, name: this.style.name, points: r(this.style.points) },
      surge: r(this.surge.value),
      surgeActive: this.surge.active,
      slowMo: this.slowMo,
      gait: { cycle: r(this.gait.cycle - Math.floor(this.gait.cycle)), steps: this.gait.steps },
      readout: this.readout.snapshot(),
      zones: this.sceneKind === "field" ? this.zones.snapshot() : [],
    };
  }

  private rankChanged(before: number): void {
    const now = this.style.rank;
    if (now !== before) this.emit({ type: "styleRank", rank: now, up: now > before, regain: now > before && this.style.regain });
  }
}

function xyz(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

function centerOf(t: Target): Vec3 {
  return { x: t.pos.x, y: t.pos.y + t.height * 0.55, z: t.pos.z };
}

/**
 * Gravity (round 8): damage = `hpPercent` of the victim's current HP (at least `damage`); airborne and
 * hovering victims are slammed to the floor, grounded ones pinned where they stand (stagger, no push).
 * Magic from above: shields do not stop it.
 */
function gravityHit(def: HitDef, t: Target, e: Enemy | null, floorY: number): HitDef {
  const damage = Math.max(def.damage, Math.round(t.hp * (def.hpPercent ?? 0)));
  if (!def.drag) return { ...def, damage };
  const inAir = t.hurt.airborne || t.pos.y - floorY > 0.3 || (e !== null && e.stats.hover > 0 && !t.hurt.down);
  return inAir
    ? { ...def, damage, reaction: "slam", push: { back: 0, up: -20 } }
    : { ...def, damage, push: { back: 0, up: 0 } };
}

/**
 * Where a moving hit "comes from" so the push follows its travel direction (projectiles, thrown bodies):
 * one metre back along the horizontal velocity from the victim. Slow or hovering (seeking blade, thunder
 * bolt) = `fallback` (usually the owner, so it pushes owner -> victim).
 */
function pushFrom(victim: Vec3, vel: Vec3, fallback: Vec3): Vec3 {
  const l = Math.hypot(vel.x, vel.z);
  if (l < 0.5) return fallback;
  return { x: victim.x - vel.x / l, y: victim.y, z: victim.z - vel.z / l };
}

/** Round 9 grapple: the carry path position at move frame `f` into `out` (which holds the plain grip on entry). */
function carryAt(keys: readonly { at: number; to: Vec3 }[], f: number, out: Vec3): void {
  let a: Vec3 = out;
  let a0 = 0;
  for (const k of keys) {
    if (f <= k.at) {
      const s = k.at > a0 ? (f - a0) / (k.at - a0) : 1;
      out.x = a.x + (k.to.x - a.x) * s;
      out.y = a.y + (k.to.y - a.y) * s;
      out.z = a.z + (k.to.z - a.z) * s;
      return;
    }
    a = k.to;
    a0 = k.at;
  }
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
}

/** Two targets' capsules touch (thrown bodies). */
function touching(a: Target, b: Target): boolean {
  if (a.pos.y > b.pos.y + b.height || b.pos.y > a.pos.y + a.height) return false;
  return Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) <= a.radius + b.radius + 0.25;
}

/** Pulls a ground point inside a circle around the arena center. */
function clampInto(v: { x: number; z: number }, max: number): void {
  const d = Math.hypot(v.x, v.z);
  if (d <= max) return;
  v.x = (v.x / d) * max;
  v.z = (v.z / d) * max;
}

/**
 * World.separate()'s per-target scratch (feet x / z / y, height, radius, push weight, takes part, was
 * pushed), grown on demand and shared by every World (the sim is single-threaded and separate() never
 * re-enters).
 */
function sepBuffers(cap: number) {
  return {
    cap, x: new Float64Array(cap), z: new Float64Array(cap), y: new Float64Array(cap), h: new Float64Array(cap),
    r: new Float64Array(cap), w: new Float64Array(cap), on: new Uint8Array(cap), moved: new Uint8Array(cap),
  };
}
let SEP = sepBuffers(64);
