import { Color4, MeshBuilder, Quaternion, Vector3, type Color3, type Mesh } from "@babylonjs/core";
import type { GameEvent } from "../combat/events";
import { GRAVITY, ITEMS, MAGNET, SPELLS } from "../combat/decks";
import { GUN_ORDER, GUNS, ROCKET, type GunId } from "../combat/guns";
import { BLADE_MOVES } from "../combat/moves/blade";
import { GAUNTLET_MOVES } from "../combat/moves/gauntlets";
import { WHIP_MOVES } from "../combat/moves/whip";
import { SCYTHE_MOVES } from "../combat/moves/scythe";
import { REACTIONS } from "../combat/reactions";
import { ENEMY_ATTACKS, isEnemyKind } from "../combat/moves/enemies";
import { PLAYER_ID, type MoveDef, type ProjectileView, type Vec3, type Weapon, type WellView } from "../combat/types";
import { STEP } from "../core/loop";
import type { Settings } from "../core/settings";
import { registerDebug } from "../debug/debugApi";
import { centerOf } from "../sim/actors";
import { DODGE, HERO, STEP as BOX_STEP } from "../sim/player";
import { castRay } from "../sim/wallSense";
import type { World } from "../sim/world";
import { buildArena } from "./arena";
import { CameraRig, sceneTrees, usesObstructionRay } from "./cameraRig";
import { buildField } from "./field";
import { layOnGround } from "./groundFx";
import { HeavyFx } from "./heavyFx";
import { Feedback, SHAKE } from "./feedback";
import { Beam } from "./fx/beam";
import { makeBlob, placeBlob } from "./fx/blobShadow";
import { AeroFx, ExplosionFx, GravityFx, GRAVITY_COLOR, MAGNET_COLOR, MagnetFx } from "./fx/spellFx";
import { Vfx, c4 } from "./fx/vfx";
import type { LookName } from "./looks";
import { MobilityFx } from "./mobility";
import { ProjectileViews } from "./projectiles";
import { EnemyRig } from "./rig/enemy/base";
import { CAST_COLORS, castColor } from "./rig/heroGear";
import { HeroRig, type HeroAct } from "./rig/heroRig";
import { stabHit, type HurtPose } from "./rig/moveAnims";
import { TargetRigs } from "./rig/targetRigs";
import { hex, hex4, type Stage } from "./stage";
import { WhipFx } from "./whipFx";

const HURT_POSES: readonly HurtPose[] = ["flinch", "stagger", "blown", "down", "getUp", "ko"];

/** Frames the pistols stay in hand after a shot. */
const GUNS_OUT_FRAMES = 36;
/** Every move the hero can play, for previews (blade, gauntlets, spells, items, reactions). */
const HERO_MOVES: readonly MoveDef[] = [...BLADE_MOVES, ...GAUNTLET_MOVES, ...SCYTHE_MOVES, ...Object.values(SPELLS).map((s) => s.move), ...Object.values(ITEMS).map((i) => i.move), ...Object.values(REACTIONS).map((r) => r.move), ...WHIP_MOVES];

const HEAL_AURA = 0.9; // s of rising sparkles after a heal
const LOCK_SLIDE = 0.12; // s the lock ring takes to jump to a new target
/** View-only motion previews (the round-8 movement states), for captures before / beside the sim. */
const MOTION_PREVIEWS = ["airJump", "glide", "rush", "airGuard", "magnet", "dodge"] as const;
type MotionPreview = (typeof MOTION_PREVIEWS)[number];
/** Moves the combo slides into range with (magnetism) that already dash: they keep their own trail. */
const DASH_MOVES = new Set(["blade.thrust", "blade.lunge"]);
const HEAL_GOLD = hex("#ffd36b");
const PREVIEW_AIR_LIFT = 1.6; // m: air moves previewed on the ground float at jump height
const previewHit = (from: number, to: number): MoveDef["hits"][number] => ({
  from, to, shape: { kind: "sphere", at: { x: 0, y: 1, z: 0 }, r: 3 }, damage: 0, reaction: "launch", push: { back: 6, up: 6 }, stun: 30, style: 0,
});
/** Stand-ins for moves that are not in the hero's move list, for previewMove only. */
const PREVIEW_PLACEHOLDERS: readonly MoveDef[] = [
  { id: "ability.explosion", name: "Explosion", weapon: "blade", anim: "ability.explosion", air: false, frames: 44, cancelFrom: 36, hits: [previewHit(12, 22)] },
];
const HIST = 32;

interface Preview {
  move: MoveDef | null;
  frame: number;
  /** world.frame when the preview was set; later sim frames play it forward (capture bursts). */
  anchor: number;
  charge: 0 | 1 | 2 | null;
}

/** A roll turns the drawn hero at most this fast (rad/s: 9.5 degrees a frame), and keeps doing so this long after (s). */
const ROLL_TURN = ((9.5 * Math.PI) / 180) * 60;
const ROLL_TURN_HOLD = 0.3;
/** The roll's look ahead for a wall casts at this height over the feet (m): a stair's step is rolled up, not into. */
const ROLL_WALL_Y = 0.9;
/** ...following the floor every this far (m), going on past at most this many rises (View.wallAhead). */
const ROLL_LOOK_STEP = 0.05;
const ROLL_LOOKS = 10;
/** A roll meeting a wall this square on (cos to its normal) or squarer is stopped by it; at more of a slant it slides on along it. */
const ROLL_GRAZE = 0.94;
/** A dash step under this share of its full length is a roll held in place; a slide more than ROLL_SLIDE_MIN (rad) off its direction turns it. */
const ROLL_STOP = 0.3;
/** ...once held for this many sim steps in a row (one is a snag on a corner or a bank: he goes on). */
const ROLL_HELD = 2;
const ROLL_SLIDE_MIN = 0.1;
/** A move that turns the hero more than MOVE_TURN_MIN (rad) turns the drawn body over its first MOVE_TURN frames. */
const MOVE_TURN = 4;
const MOVE_TURN_MIN = (5 * Math.PI) / 180;
const smooth01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/**
 * Draws the world. Holds every visual object and syncs it from sim state each render frame,
 * interpolating between the last two sim steps. Feedback (sparks, shake, dust, flashes) is driven
 * by the sim's events; attack poses by the player's combat state. Nothing here writes to the sim.
 */
export class View {
  readonly camera: CameraRig;
  private hero!: HeroRig;
  private rigs!: TargetRigs;
  private feedback!: Feedback;
  /** Whip (round 9): crack sparks, lash-catch flashes, the anchor of a caught victim. */
  private whipFx!: WhipFx;
  private vfx!: Vfx;
  private projectiles!: ProjectileViews;
  private ambient: (t: number) => void = () => undefined;
  private lockRing!: Mesh;
  private softRing!: Mesh;
  private wasGrounded = true;
  private landT = 0;
  private time = 0;
  private lastGt = -1;
  private alpha = 0;
  /** Hero facing as drawn: the sim yaw, except while knocked down (he faces the hit). */
  private heroYaw = 0;
  private yawHold = 0;
  private heroPreview: { pose: HurtPose | "guard"; k: number } | null = null;
  private preview: Preview | null = null;
  private lastStab = -1;
  private readonly act: HeroAct = {
    state: "free", move: null, f: 0, landF: -1, chargeLevel: 0, bladeOut: true, surge: false, hurt: null, hurtK: 0,
    weapon: "blade", gun: "pistols", gunsOut: false, gunsInMove: false, gunAim: { x: 0, y: 0, z: 1 }, gunCharge: 0, vial: null, cast: null, ready: null,
  };
  private readonly castState = { color: "#ffffff", k: 0 };
  /** Last item used (vial colour). */
  private lastItem = "potion";
  /** View-only previews: guns out with this charge (null = off), weapon for non-gauntlet moves. */
  private previewGuns: number | null = null;
  private previewGunId: GunId = "pistols";
  private previewWeapon: Weapon = "blade";
  private previewSurgeOn = false;
  private readonly heroPos = new Vector3();
  private readonly hist = Array.from({ length: HIST }, () => ({ f: -1, p: new Vector3() }));
  private readonly previewProj: ProjectileView[] = [];
  private readonly previewList: ProjectileView[] = [];
  // scratch
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();
  private slashC = new Color4();
  private coreC = new Color4();
  private sparkC = new Color4();
  private surgeC = new Color4();
  private fireC = new Color4();
  private blastCore = hex("#ffe0a0");
  private blastEdge = hex("#ff7a2a");
  private readonly smokeV = new Vector3();
  /** Rocket smoke: a warm dark grey that reads on the dusk floor and the neon looks alike. */
  private readonly smokeC0 = new Color4(0.17, 0.14, 0.15, 0.82);
  private readonly smokeC1 = new Color4(0.36, 0.32, 0.34, 0);
  private readonly fxC = new Color4();
  private readonly gravityTint = hex(GRAVITY_COLOR);
  private readonly magnetTint = hex(MAGNET_COLOR);
  private lastEffectF = -1;
  private lastWarpFrame = -1;
  private auraAcc = 0;
  /** Seconds left of the heal sparkles, and their colours. */
  private healT = 0;
  private readonly healC = new Color4(0.43, 1, 0.69, 1);
  private readonly goldC = new Color4(1, 0.83, 0.42, 1);
  /** Wisp Snare: the target the tether runs to (-1 = none) and the tether itself. */
  private snareTarget = -1;
  /**
   * The snare prompt's target (world.reaction) as of the last render. The sim clears the prompt the
   * step the command fires (reaction moves are invulnerable), so the tether takes it from here.
   */
  private promptTarget = -1;
  private tether!: Beam;
  // round 8: mobility, gravity, explosion, lock switching
  private mobility!: MobilityFx;
  private gravityFx!: GravityFx;
  private magnetFx!: MagnetFx;
  private aeroFx!: AeroFx;
  private explosionFx!: ExplosionFx;
  /** Round 9 heavies + grapple: shockwaves, held-victim poses, swing smears. */
  private heavyFx!: HeavyFx;
  private lockStreak!: Beam;
  private lockSlideT = 1;
  private readonly lockFrom = new Vector3();
  private readonly lockAt = new Vector3();
  private lockId = -1;
  private lastMotion = "idle";
  private airJumpFrame = -1;
  private rushFrame = -1;
  private wasAirGuard = false;
  private lastBeatF = -1;
  /** Dodge roll direction (world, from the dodge event; velocity until one arrives). */
  private readonly dodgeDir = new Vector3(0, 0, 1);
  /** The roll in progress (item #25): where it started, its direction (world), last frame's progress. */
  /** How far (rad) a wall the roll slides along has turned its drawn direction, and how far it will. */
  private rollSlide = 0;
  private rollSlideTo = 0;
  private readonly rollDir = new Vector3(0, 0, 1);
  private rollLastK = -1;
  /** How far along the roll (m) a wall stops it, from a ray cast as it starts (Infinity = none within the dash). */
  private rollWall = Infinity;
  /** Sim steps in a row the roll has been held in place, and the roll frame last counted. */
  private rollHeld = 0;
  private rollHeldF = -1;
  private readonly rollRay = new Vector3();
  /** Seconds the drawn yaw stays rate-limited after a roll (it catches up with the sim's at ROLL_TURN). */
  private rollTurnHold = 0;
  /** The move whose turn the drawn yaw eases through (moveTurn): the move, its frame last render, the yaw it turns from, whether it turns. */
  private turnMove: MoveDef | null = null;
  private turnMoveF = 0;
  private turnFrom = 0;
  private turnOn = false;
  private dodgeFrame = -1;
  private motionPreview: MotionPreview | null = null;
  private heroBlob!: Mesh;
  /** Magnetism slide: where it started, the streak drawn from there, and its fade after the slide. */
  private magnetLine!: Beam;
  private readonly magnetFrom = new Vector3();
  private readonly magnetTo = new Vector3();
  private wasMagnet = false;
  private magnetFade = 0;

  constructor(readonly stage: Stage, private readonly world: World, look: LookName, readonly settings: Settings) {
    // Obstruction pull-in on the field (terrain, ruin walls), not in the arena: its ring wall is an invisible
    // collider with open plaza beyond it (usesObstructionRay).
    this.camera = new CameraRig(stage.camera, settings, usesObstructionRay(world.sceneKind) ? stage.scene : null, world.ground, sceneTrees(world.sceneKind));
    stage.ground = world.ground; // shadows, ground rings and decals sit on the world's floor (Opus pass)
    this.setLook(look);
    this.registerPreviews();
  }

  setLook(name: LookName): void {
    this.stage.applyLook(name); // disposes the previous look's meshes (hero, dummies, VFX pools)
    this.ambient = this.world.sceneKind === "field" ? buildField(this.stage, this.world) : buildArena(this.stage);
    this.hero = new HeroRig(this.stage);
    this.hero.floorAt = (x, z, y) => this.world.floorAt(x, z, y); // each boot on its own floor (stairs)
    this.vfx = new Vfx(this.stage, this.settings);
    // target rigs are matched to target ids every frame (enemies spawn and die at runtime)
    this.rigs = new TargetRigs(this.stage, { vfx: this.vfx, shake: (a) => this.camera.addTrauma(a) });
    // build the enemy rigs now (startup / look switch), not in the frame a wave appears
    this.rigs.prewarmAll();
    this.projectiles = new ProjectileViews(this.stage, this.vfx);
    this.tether = new Beam(this.stage, "snareTether", hex("#ffffff"), hex(this.stage.look.slash[1]));
    this.tether.mat.setFloat("falloff", 0.05);
    this.tether.mat.setFloat("gain", 2.6);
    this.feedback = new Feedback(this.stage, this.world, this.vfx, this.camera, this.hero, this.rigs, this.settings);
    this.mobility = new MobilityFx(this.stage, this.vfx, this.hero);
    this.whipFx = new WhipFx(this.stage, this.world, this.vfx, this.hero, (a) => this.camera.addTrauma(a));
    const shake = (a: number) => this.camera.addTrauma(a);
    this.gravityFx = new GravityFx(this.stage, this.vfx, shake);
    this.magnetFx = new MagnetFx(this.stage, this.vfx, shake);
    this.aeroFx = new AeroFx(this.stage, this.vfx);
    this.explosionFx = new ExplosionFx(this.stage, this.vfx, shake);
    this.heavyFx = new HeavyFx(this.stage, this.world, this.vfx, this.camera, this.rigs);
    this.heroBlob = makeBlob(this.stage, "heroBlob");
    this.magnetLine = new Beam(this.stage, "magnetLine", hex("#ffffff"), hex(this.stage.look.slash[1]));
    this.magnetLine.mat.setFloat("falloff", 0.9);
    this.magnetLine.mat.setFloat("gain", 2.4);
    this.lockStreak = new Beam(this.stage, "lockStreak", hex("#ffffff"), hex(this.stage.look.accent));
    this.lockStreak.mat.setFloat("falloff", 1.2);
    this.lockStreak.mat.setFloat("gain", 2.4);
    const look = this.stage.look;
    this.slashC = c4(look.slash[1], 1);
    this.coreC = c4(look.slash[0], 1);
    this.sparkC = c4(look.spark[1], 1);
    this.surgeC = c4(look.magic.surge, 1);
    this.fireC = c4(look.magic.fire, 1);
    this.blastEdge = hex(look.magic.fire);
    this.lockRing = this.ring("lockRing", this.stage.look.accent, 1.2, 1.0, 0.11);
    this.softRing = this.ring("softRing", "#ffffff", 0.35, 0.8, 0.04);
    this.hero.snap();
    this.camera.cut();
  }

  private ring(name: string, color: string, strength: number, radius: number, thickness: number): Mesh {
    const r = MeshBuilder.CreateTorus(name, { diameter: radius * 2, thickness, tessellation: 40 }, this.stage.scene);
    r.material = this.stage.emissive(name + "M", color, strength);
    r.parent = this.stage.root;
    r.isPickable = false;
    r.setEnabled(false);
    return r;
  }

  /** `events`: everything the sim emitted since the last render (hits, swings, landings...). */
  render(alpha: number, realDt: number, look: { dx: number; dy: number }, events: readonly GameEvent[] = []): void {
    // View animation runs on game time (sim frames + alpha), not wall time: effects freeze with the
    // sim (pause, slow-mo) and the paused render loop cannot age them between debug calls, so
    // captures are deterministic.
    void realDt;
    const gt = this.world.frame + alpha;
    const dt = this.lastGt < 0 ? 0 : Math.min(0.1, Math.max(0, (gt - this.lastGt) * STEP));
    this.lastGt = gt;
    this.time += dt;
    this.alpha = alpha;
    const p = this.world.player;
    Vector3.LerpToRef(p.prevPos, p.pos, alpha, this.heroPos);
    this.record(this.world.frame - 1, p.prevPos);
    this.record(this.world.frame, p.pos);
    // a delayed preview (capture bursts) waits for its start frame; until then the live state shows
    const pv = this.preview && this.world.frame >= this.preview.anchor ? this.preview : null;
    let airborne = !p.grounded;
    if (pv) airborne = this.previewAct(alpha);
    else this.liveAct(alpha);
    if (this.previewSurgeOn) this.act.surge = true;
    const mpv = this.motionPreview;
    if (mpv === "airJump" || mpv === "glide" || mpv === "airGuard") {
      this.heroPos.y += PREVIEW_AIR_LIFT;
      airborne = true;
      if (mpv === "airGuard") { this.act.state = "guard"; this.act.move = null; }
    }

    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (p.grounded && !this.wasGrounded) this.landT = 0.12;
    this.wasGrounded = p.grounded;
    this.landT = Math.max(0, this.landT - dt);
    // moving mostly sideways/backwards (strafing while locked on) keeps an upright stance
    const forwardness = speed > 0.1 ? (p.vel.x * Math.sin(p.yaw) + p.vel.z * Math.cos(p.yaw)) / speed : 1;
    // the sim's motion (round 8 adds airJump / glide / rush), or a view-only preview of one
    const mp = this.motionPreview;
    const motion = mp === "airJump" || mp === "glide" || mp === "rush" || mp === "dodge" ? mp : (p.motion as string);
    const ground = motion === "run" ? (forwardness > 0.5 ? "run" : "strafe") : "idle";
    // field scene (round 9): a wall kick-jump gets its push-off pose; hanging and the brief climb up
    // (no dedicated climb pose authored) both read as the hang pose.
    const specialLoco = motion === "airJump" || motion === "glide" || motion === "rush" || motion === "dodge" || motion === "jump" || motion === "fall" || motion === "wallKick" || motion === "hang";
    // ledge shimmy (round 11): hand over hand, the lead hand's reach and the gathered hang in turn every 0.3 m
    const shimmy = motion === "shimmy" ? (Math.floor(p.shimmy.dist / 0.3) % 2 === 0 ? (p.shimmy.dir > 0 ? "shimmyR" : "shimmyL") : "hang") : null;
    const loco = this.landT > 0 && motion !== "dodge" ? "land" : shimmy ?? (specialLoco ? motion : motion === "climb" ? "hang" : ground);
    if (motion === "dodge") this.rollPose(alpha, dt);
    this.hero.setPose(loco, this.landT > 0 || motion === "dodge" ? 0.05 : motion === "glide" ? 0.2 : 0.14);

    // rigs first: events this frame (telegraphs, shield blocks) talk to the rig of their actor
    this.rigs.sync(this.world.targets, dt, this.time, alpha, this.world.frame);
    this.wellVictims();
    for (const e of events) this.onEvent(e);
    for (const e of events) this.whipFx.onEvent(e);
    this.heavyFx.frame(events, dt, alpha);

    const rootAt = pv ? this.previewRoot : this.liveRoot;
    this.hero.update(dt, this.time, this.heroPos, this.facing(dt, p.yaw), pv ? 0 : speed, airborne, this.act, rootAt);
    this.feedback.heroShots(dt); // muzzle flashes on the guns as posed this frame (raised on a shot's frame), riding them
    this.projectiles.update(pv ? this.previewProjectiles() : this.world.projectiles, alpha, this.time);
    placeBlob(this.heroBlob, this.heroPos.x, this.heroPos.z, this.heroPos.y, 0.7);
    this.stage.followShadows(this.heroPos); // field: the sun's shadow box stays on the hero (playtest 2 #10)
    this.chargeEmbers(dt);
    this.stabFx();
    this.whipFx.update();
    this.effectFx();
    this.healAura(dt);
    this.snareFx();
    this.warpFx();
    this.surgeAura(dt);
    this.mobilityFx(dt, motion);
    this.abilityBeatFx();
    const fields = this.world.fields;
    this.gravityFx.update(dt, fields.gravity, this.rigCenter);
    this.magnetFx.update(dt, fields.magnet, this.rigCenter);
    this.aeroFx.update(dt, fields.aeroLeft, this.heroPos);
    this.explosionFx.update(dt, this.vfx.cam);

    const lock = this.world.lock;
    this.placeLockRing(dt, lock.target ?? null);
    this.placeRing(this.softRing, lock.target ? null : lock.soft?.pos ?? null, 0);
    this.ambient(this.time);
    this.camera.update(dt, this.time, look, this.heroPos, lock.target ? centerOf(lock.target) : null);
    // effects run slower for a moment after a perfect guard (the view-only "pop"); chroma and
    // exposure kicks decay in the feedback module
    this.vfx.update(dt * this.feedback.update(dt));
    const r = this.world.reaction;
    this.promptTarget = r.command === "snare" && r.target !== null ? r.target : -1;
    this.lastMotion = motion;
  }

  // ---- round 8: mobility, magnetism, abilities, lock switching --------------------------------

  /** Rush / glide / air-jump / air-guard / magnetism feedback from the hero's motion state. */
  private mobilityFx(dt: number, motion: string): void {
    const p = this.world.player, mp = this.motionPreview;
    // preview motions have no sim velocity: fake a forward one so the streaks read
    const vel = mp ? this.v2.set(Math.sin(p.yaw) * (mp === "glide" ? 7 : 11), mp === "glide" ? -1.5 : 0, Math.cos(p.yaw) * (mp === "glide" ? 7 : 11)) : p.vel;
    // one-shots on entering a state (the sim's airJump / rush events do the same; whichever comes first wins)
    if (motion === "airJump" && this.lastMotion !== "airJump" && this.airJumpFrame !== this.world.frame) this.airJumpFx();
    if (motion === "rush" && this.lastMotion !== "rush" && this.rushFrame !== this.world.frame) this.rushFx();
    if (motion === "dodge" && this.lastMotion !== "dodge" && this.dodgeFrame !== this.world.frame) this.dodgeFx(vel.x, vel.z);
    if (motion === "dodge") this.mobility.dodgeTrail(dt, this.heroPos, mp ? this.v.set(this.dodgeDir.x * 14, 0, this.dodgeDir.z * 14) : vel);
    else if (motion === "rush") this.mobility.rushTrail(dt, this.heroPos, vel);
    else if (motion === "glide") this.mobility.glideTrail(dt, this.heroPos, vel);
    // air guard: a ring round the hero when it goes up in the air, then air streaming up past him
    // while he hangs and drifts down
    const airGuard = mp === "airGuard" || (p.guard.air === true && p.guard.up);
    if (airGuard && !this.wasAirGuard) this.mobility.airGuard(this.heroPos);
    if (airGuard) this.mobility.airGuardDrift(dt, this.heroPos);
    this.wasAirGuard = airGuard;
    // KH magnetism: the swing slides the hero into reach; a streak line from where the slide began
    // to the hero, afterimages along it (dashes keep their own trail)
    const c = p.combat;
    const magnet = mp === "magnet" || (c.magnet === true && !!c.move && !DASH_MOVES.has(c.move.id));
    if (magnet && !this.wasMagnet) this.magnetFrom.set(this.heroPos.x, this.heroPos.y + 1.0, this.heroPos.z);
    if (magnet) {
      this.mobility.smear(dt, this.heroPos, vel, 1);
      this.magnetTo.set(this.heroPos.x, this.heroPos.y + 1.0, this.heroPos.z);
      this.magnetFade = 1;
    } else this.magnetFade = Math.max(0, this.magnetFade - dt / 0.18);
    this.wasMagnet = magnet;
    if (this.magnetFade > 0 && Vector3.DistanceSquared(this.magnetFrom, this.magnetTo) > 0.04) {
      this.magnetLine.set(this.magnetFrom, this.magnetTo, 0.26 * this.magnetFade + 0.04, 1.3 * this.magnetFade, this.vfx.cam);
    } else this.magnetLine.hide();
  }

  private airJumpFx(): void {
    this.airJumpFrame = this.world.frame;
    this.hero.flip();
    this.mobility.airJump(this.heroPos);
  }

  private dodgeFx(dx: number, dz: number): void {
    this.dodgeFrame = this.world.frame;
    const l = Math.hypot(dx, dz);
    if (l > 1e-3) this.dodgeDir.set(dx / l, 0, dz / l);
    this.mobility.dodge(this.heroPos, this.dodgeDir.x, this.dodgeDir.z);
  }

  /**
   * Dodge roll: progress from the sim's roll frame, its direction (world: the roll's velocity) and how far along it
   * the hero has come since it started (short of the dash: a wall stopped him). A roll starts afresh when the motion
   * turns to dodge or its frame goes back (a roll straight out of another).
   */
  private rollPose(alpha: number, dt: number): void {
    const p = this.world.player, d = p.dodge;
    const preview = this.motionPreview === "dodge";
    const k = preview ? ((this.time * 60) % DODGE.frames) / DODGE.frames : Math.min(1, (d.frame + alpha) / DODGE.frames);
    if (this.lastMotion !== "dodge" || k < this.rollLastK - 0.2) {
      this.rollSlide = this.rollSlideTo = 0;
      const l = Math.hypot(p.vel.x, p.vel.z);
      if (l > 1) this.rollDir.set(p.vel.x / l, 0, p.vel.z / l);
      else this.rollDir.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      // a wall ahead within the dash (the static world, at chest height: a step is rolled up, not into); the rig
      // rushes it low and braces instead of rolling onto its back against it (HeroRig.roll). Met at a slant, the dash
      // slides on along it (ROLL_GRAZE): no wall that stops him
      this.rollWall = preview ? Infinity : Math.max(0, this.wallAhead(p.prevPos, (DODGE.dash * DODGE.dashFrames) / 60 + p.radius) - p.radius);
      this.rollHeld = 0;
      this.rollHeldF = -1;
    }
    this.rollLastK = k;
    // what the dash really does this step: held in place (a wall, a body) or sliding on along a wall at a slant. The
    // slide turns the drawn roll with it, body and all (item #25 round 3: judged by how far it came along its first
    // direction, a roll sliding along a wall read as stopped: 3 frames of ball, then an upright brace gliding on)
    let stopped = false;
    if (!preview && p.freeze === 0 && d.frame < DODGE.dashFrames) {
      const mx = p.pos.x - p.prevPos.x, mz = p.pos.z - p.prevPos.z, share = (Math.hypot(mx, mz) * 60) / DODGE.dash;
      // (one held step is a snag he goes on from, not a wall: ROLL_HELD in a row)
      const held = share < ROLL_STOP;
      if (d.frame !== this.rollHeldF) this.rollHeld = held ? this.rollHeld + 1 : 0;
      this.rollHeldF = d.frame;
      stopped = this.rollHeld >= ROLL_HELD;
      if (!held) {
        const off = wrap(Math.atan2(mx, mz) - Math.atan2(this.rollDir.x, this.rollDir.z));
        if (Math.abs(off) > ROLL_SLIDE_MIN) this.rollSlideTo = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, off));
      }
    }
    const step = ROLL_TURN * dt, a = (this.rollSlide += Math.max(-step, Math.min(step, this.rollSlideTo - this.rollSlide)));
    const c = Math.cos(a), s = Math.sin(a), dx = this.rollDir.x, dz = this.rollDir.z;
    this.rollTurnHold = ROLL_TURN_HOLD;
    this.hero.roll(k, dx * c + dz * s, dz * c - dx * s, stopped, preview ? k < DODGE.invuln / DODGE.frames : d.invuln > 0, this.rollWall);
  }

  /**
   * How far (m) along rollDir from `from` (feet) the roll meets a wall square on, within `reach`; Infinity = none. What
   * the chest-high ray hits is no wall when the floor he walks there comes up to the ray: a stair's risers or a bank,
   * which he rolls up (they drew the wall rush instead). The look then goes on from that floor.
   */
  private wallAhead(from: { x: number; y: number; z: number }, reach: number): number {
    const u = this.rollDir;
    let y = from.y, d = 0;
    for (let n = 0; n < ROLL_LOOKS; n++) {
      const ray = this.rollRay.set(from.x + u.x * d, y + ROLL_WALL_Y, from.z + u.z * d);
      const hit = castRay(this.world.scene, ray, u, reach - d);
      if (!hit) return Infinity;
      const at = d + hit.distance, nl = Math.hypot(hit.normal.x, hit.normal.z);
      const square = nl > 1e-3 ? Math.abs(hit.normal.x * u.x + hit.normal.z * u.z) / nl : 1;
      for (const end = at + ROLL_LOOK_STEP * 2; d < end; ) {
        d = Math.min(end, d + ROLL_LOOK_STEP);
        const f = this.world.floorAt(from.x + u.x * d, from.z + u.z * d, y + BOX_STEP.up + 0.05);
        if (f - y <= BOX_STEP.up + 0.05) y = f;
      }
      if (y < ray.y) return square > ROLL_GRAZE ? at : Infinity;
    }
    return Infinity;
  }

  private rushFx(): void {
    this.rushFrame = this.world.frame;
    this.mobility.rushStart(this.heroPos, this.world.player.yaw);
    this.camera.addTrauma(SHAKE.light * 0.6);
  }

  /** Explosion (ability finisher): the burst goes off on the move's first active frame. */
  private abilityBeatFx(): void {
    const a = this.act, m = a.move;
    if (!m || m.anim !== "ability.explosion" || a.landF >= 0) {
      this.lastBeatF = -1;
      return;
    }
    const at = m.hits[0]?.from ?? m.effect?.at ?? 10;
    const prev = this.lastBeatF;
    this.lastBeatF = a.f;
    if (prev < at && a.f >= at) this.explosionFx.start(this.heroPos);
  }

  /**
   * Gravity / Magnet victims (round 9): each body in a clump takes the spell's tint (stronger as the
   * hold goes on) and tumbles, so the clump reads as separate enemies being crushed together.
   */
  private wellVictims(): void {
    const f = this.world.fields;
    this.tintWell(f.gravity, this.gravityTint, GRAVITY.pullFrames);
    this.tintWell(f.magnet, this.magnetTint, MAGNET.pullFrames);
  }

  private tintWell(w: WellView, color: Color3, pullFrames: number): void {
    if (!w.active) return;
    const k = w.phase === "pull" ? 0.4 + 0.6 * Math.min(1, w.t / pullFrames) : 1;
    for (const id of w.ids) this.rigs.get(id)?.caught?.(k, color);
  }

  /** Drawn body centre of a target (spell fields aim their streaks at it). */
  private readonly rigCenter = (id: number, out: Vector3): boolean => {
    const r = this.rigs.get(id);
    if (!r) return false;
    r.center(out);
    return true;
  };

  /** Gravity ball preview (previewFx, no live cast): above the lock target, else 4 m ahead of the hero. */
  private gravityAt(at: { x: number; y: number; z: number } | null): void {
    if (at) {
      this.gravityFx.start(at);
      return;
    }
    const t = this.world.lock.target, p = this.world.player;
    const base = t ? t.pos : { x: p.pos.x + Math.sin(p.yaw) * 4, y: 0, z: p.pos.z + Math.cos(p.yaw) * 4 };
    this.gravityFx.start({ x: base.x, y: base.y + 3, z: base.z });
  }

  /** Magnet orb preview (previewFx): over the lock target, else 4 m ahead of the hero. */
  private magnetAt(): void {
    const t = this.world.lock.target, p = this.world.player;
    const base = t ? t.pos : { x: p.pos.x + Math.sin(p.yaw) * 4, y: 0, z: p.pos.z + Math.cos(p.yaw) * 4 };
    this.magnetFx.start({ x: base.x, y: base.y + 1.6, z: base.z });
  }

  /**
   * Lock ring. When the lock moves to another target (wheel / flick switch, or a hop after a kill)
   * the ring slides across in LOCK_SLIDE with a streak behind it and pops on arrival.
   */
  private placeLockRing(dt: number, target: { id: number; pos: { x: number; y: number; z: number } } | null): void {
    const ring = this.lockRing;
    if (!target) {
      ring.setEnabled(false);
      this.lockId = -1;
      this.lockStreak.hide();
      return;
    }
    if (this.lockId >= 0 && target.id !== this.lockId && ring.isEnabled()) {
      this.lockFrom.copyFrom(ring.position);
      this.lockSlideT = 0;
    }
    this.lockId = target.id;
    // on the floor under the target (the field's terrain / a ruin top), not at world y = 0
    this.lockAt.set(target.pos.x, this.stage.ground.floorAt(target.pos.x, target.pos.z, target.pos.y) + 0.04, target.pos.z);
    if (this.lockSlideT < 1) {
      const was = this.lockSlideT;
      this.lockSlideT = Math.min(1, this.lockSlideT + dt / LOCK_SLIDE);
      const k = 1 - (1 - this.lockSlideT) * (1 - this.lockSlideT);
      Vector3.LerpToRef(this.lockFrom, this.lockAt, k, ring.position);
      ring.rotationQuaternion = null;
      this.v.set(this.lockFrom.x, this.lockFrom.y + 0.02, this.lockFrom.z);
      this.lockStreak.set(this.v, ring.position, 0.12, 1 - this.lockSlideT * 0.6, this.vfx.cam);
      if (this.lockSlideT >= 1 && was < 1) {
        this.lockStreak.hide();
        this.v.set(this.lockAt.x, this.lockAt.y + 0.06, this.lockAt.z);
        this.vfx.flare(this.v, this.slashC, 0.9, 0.12);
        this.vfx.ring(this.v, { size: 1.3, life: 0.2, ground: true, gain: 1.8, edge: hex(this.stage.look.accent) });
      }
      ring.scaling.setAll(1 + (1 - k) * 0.35);
    } else {
      layOnGround(ring, this.stage.ground, this.lockAt.x, target.pos.y, this.lockAt.z, 0.04);
      ring.scaling.setAll(1);
      this.lockStreak.hide();
    }
    ring.setEnabled(true);
    ring.rotation.y = this.time * 1.5;
  }

  /** Drawn hero yaw: the sim's, but while knocked down he faces back toward the hit (he fell away from it). */
  private facing(dt: number, simYaw: number): number {
    const h = this.act.hurt;
    const knocked = h === "blown" || h === "down" || h === "getUp" || h === "ko";
    const d = this.world.player.hurt.dir;
    if (knocked && !this.heroPreview && Math.hypot(d.x, d.z) > 1e-3) {
      const want = Math.atan2(-d.x, -d.z);
      this.heroYaw += wrap(want - this.heroYaw) * (1 - Math.exp(-14 * dt));
      this.yawHold = 0.25;
    } else if (this.yawHold > 0) {
      // ease back onto the sim yaw after getting up instead of snapping
      this.yawHold = Math.max(0, this.yawHold - dt);
      this.heroYaw += wrap(simYaw - this.heroYaw) * (1 - Math.exp(-16 * dt));
    } else if (this.moveTurn(simYaw)) {
      // (a move turning him: eased in over its first MOVE_TURN frames)
    } else if (this.rollTurnHold > 0 && !this.act.move) {
      // a roll turns the drawn body at most ROLL_TURN (the sim snaps him to the roll's direction, and a locked roll
      // swings him round to the target: a pop in the tuck); it catches up just after, or with a move's turn when one
      // starts (an attack out of a roll was half turned toward its target when its hit frames started)
      // (sliding along a wall, the body turns with the roll: `rollSlide`)
      const slide = this.world.player.motion === "dodge" ? this.rollSlide : 0;
      const diff = wrap(simYaw + slide - this.heroYaw), step = ROLL_TURN * dt;
      this.heroYaw += Math.max(-step, Math.min(step, diff));
      this.rollTurnHold = Math.abs(diff) <= step ? Math.max(0, this.rollTurnHold - dt) : this.rollTurnHold;
      if (this.world.player.motion !== "dodge") this.rollTurnHold = Math.max(0, this.rollTurnHold - dt);
    } else {
      this.heroYaw = simYaw;
      this.rollTurnHold = 0;
    }
    return this.heroYaw;
  }

  /**
   * A move that turns him (the sim faces him to its target at once) turns the drawn body over its first MOVE_TURN
   * frames, eased, done before any hit frame (item #25 review: out of a roll it snapped up to 90 degrees in a frame).
   * True while it is easing (heroYaw set).
   */
  private moveTurn(simYaw: number): boolean {
    const m = this.act.move, f = this.act.f;
    if (!m) {
      this.turnMove = null;
      return false;
    }
    if (m !== this.turnMove || f < this.turnMoveF - 0.5) {
      // a new move (or the same one again): from where the drawn body faces now
      this.turnMove = m;
      this.turnFrom = this.heroYaw;
      this.turnOn = Math.abs(wrap(simYaw - this.heroYaw)) > MOVE_TURN_MIN;
    }
    this.turnMoveF = f;
    if (!this.turnOn || f >= MOVE_TURN) return false;
    const k = smooth01((f + 1) / (MOVE_TURN + 1));
    this.heroYaw = this.turnFrom + wrap(simYaw - this.turnFrom) * k;
    this.rollTurnHold = 0;
    return true;
  }

  /** Debug (tools/perf.mjs --scenario wave): rigs bound, targets still waiting for a rig, rigs built for this look. */
  rigStatus(): { bound: number; unbound: number; built: number } {
    return this.rigs.status();
  }

  /** Tools that spawn and draw one frame (debug spawn, captures): the next render builds every missing rig at once. */
  flushRigs(): void {
    this.rigs.flushNext();
  }

  /** Debug (npm run step-log): the hero's boot soles as last drawn, right then left (world), each with the floor under it (a stair's tread). */
  heroBoots(): { R: Vec3 & { floor: number }; L: Vec3 & { floor: number } } {
    const [r, l] = this.hero.boots();
    const f = (p: Vector3) => this.world.floorAt(p.x, p.z, p.y + 0.3);
    return { R: { x: r.x, y: r.y, z: r.z, floor: f(r) }, L: { x: l.x, y: l.y, z: l.z, floor: f(l) } };
  }

  /** Debug (tests): each boot's heel, sole middle and toe (world), right then left. */
  heroSoles(): { R: Vec3[]; L: Vec3[] } {
    const [r, l] = this.hero.soles();
    const v = (p: Vector3) => ({ x: p.x, y: p.y, z: p.z });
    return { R: r.map(v), L: l.map(v) };
  }

  // ---- acting ------------------------------------------------------------------------------

  private liveAct(alpha: number): void {
    const p = this.world.player, c = p.combat, a = this.act;
    a.state = c.state;
    a.move = c.move;
    a.f = c.move ? Math.max(0, c.frame - 1 + alpha) : 0;
    a.chargeLevel = c.chargeLevel;
    a.bladeOut = c.bladeOut;
    a.scytheOut = c.scytheOut;
    a.surge = c.surge;
    a.ready = c.ready ?? null;
    // plunge landing: the fighter holds `frame` while its land hit plays and counts `land` instead
    a.landF = c.move && (c.land ?? -1) >= 0 ? Math.max(0, (c.land ?? 0) - 1 + alpha) : -1;
    // a swap mid-swing lets the current swing finish with its weapon; the new one shows on the next move
    const mw = c.move && (c.move.id.startsWith("blade.") || c.move.id.startsWith("gauntlets.") || c.move.id.startsWith("scythe.")) ? c.move.weapon : null;
    a.weapon = mw ?? c.weapon ?? "blade";
    if (c.move?.weapon === "whip") a.weapon = "whip"; // a whip move finishes with the whip after a mid-swing swap
    a.lash = this.whipFx.anchor(alpha);
    // pistols: out for a moment after each shot and while Shoot charges
    const g = p.guns.view;
    const since = g.lastShot >= 0 ? this.world.frame - g.lastShot : Infinity;
    a.gun = g.gun;
    a.gunCharge = g.level > 0 ? 1 : Math.min(1, g.charge / (GUNS.chargeFull - GUNS.chargeStart));
    a.gunsOut = since < GUNS_OUT_FRAMES || g.charge > 0 || g.level > 0;
    // a shot fired during this move's recovery: the guns come up over it (they point where the shot left)
    a.gunsInMove = c.move !== null && since < GUNS_OUT_FRAMES && g.shotUse >= 0 && g.shotUse === p.fighter.useId;
    // field (round 11): hanging from a ledge, the hands grip its lip
    const ledge = p.ledge;
    if (ledge.on) {
      const l = (a.ledge ??= { top: 0, nx: 0, nz: 1, dir: 0, dist: 0 });
      l.top = ledge.top;
      l.nx = ledge.nx;
      l.nz = ledge.nz;
      l.dir = p.shimmy.dir;
      l.dist = p.shimmy.dist;
    } else a.ledge = null;
    a.gait = this.world.gait.at(alpha);
    a.gaitStair = this.world.gait.stair;
    a.gaitPull = this.world.gait.pull;
    if (since < GUNS_OUT_FRAMES) { a.gunAim.x = g.aim.x; a.gunAim.y = g.aim.y; a.gunAim.z = g.aim.z; }
    else { a.gunAim.x = Math.sin(p.yaw); a.gunAim.y = 0; a.gunAim.z = Math.cos(p.yaw); }
    this.castAct(c.move, a.f);
    this.hurtAct(alpha);
  }

  /** Spell glow in the casting hand and the item vial, from the move being played. */
  private castAct(m: MoveDef | null, f: number): void {
    const a = this.act;
    a.vial = m?.anim === "item.use" ? CAST_COLORS[this.lastItem] ?? CAST_COLORS.potion! : null;
    a.cast = null;
    if (m?.id.startsWith("magic.")) {
      const at = m.spawn?.at ?? m.effect?.at ?? 10;
      // gathers up to the release frame, then fades as the spell leaves the hand
      const k = f < at ? f / at : Math.max(0, 1 - (f - at) / 8);
      this.castState.color = castColor(this.stage.look, m.id.slice(6));
      this.castState.k = k;
      a.cast = this.castState;
    }
  }

  /** Which hit reaction the hero acts out, from his HurtView (or a view-only preview). */
  private hurtAct(alpha: number): void {
    const a = this.act, p = this.world.player, h = p.hurt;
    const hp = this.heroPreview;
    if (hp) {
      a.hurt = hp.pose === "guard" ? null : hp.pose;
      a.hurtK = hp.k;
      if (hp.pose === "guard") { a.state = "guard"; a.move = null; }
      return;
    }
    const getUp = h.getUp ?? 0;
    a.hurtK = 0;
    if (h.airborne && (h.reaction === "knockback" || p.ko)) a.hurt = "blown";
    else if (h.down) a.hurt = p.ko ? "ko" : "down";
    else if (getUp > 0) {
      a.hurt = "getUp";
      a.hurtK = Math.min(1, Math.max(0, (HERO.getUpFrames - getUp + alpha) / HERO.getUpFrames));
    } else if (h.reaction === "stagger") a.hurt = "stagger";
    else if (h.reaction === "flinch") a.hurt = "flinch";
    else a.hurt = null;
  }

  /** Root position `back` frames ago, from positions recorded per sim frame. */
  private readonly liveRoot = (back: number, out: Vector3): void => {
    const w = this.world.frame - 1 + this.alpha - back;
    const f0 = Math.floor(w);
    const a = this.hist[((f0 % HIST) + HIST) % HIST]!, b = this.hist[(((f0 + 1) % HIST) + HIST) % HIST]!;
    if (a.f === f0 && b.f === f0 + 1) Vector3.LerpToRef(a.p, b.p, w - f0, out);
    else out.copyFrom(this.heroPos);
  };

  private record(frame: number, pos: Vector3): void {
    if (frame < 0) return;
    const e = this.hist[frame % HIST]!;
    e.f = frame;
    e.p.copyFrom(pos);
  }

  // ---- feedback from sim events ----------------------------------------------------------------

  /** Hero-side feedback lives here (landings, charge, projectiles); hits, guards, enemies in Feedback. */
  private onEvent(e: GameEvent): void {
    const vfx = this.vfx, look = this.stage.look;
    switch (e.type) {
      case "land":
        if (e.actor !== PLAYER_ID) {
          // a juggled / launched target hitting the floor
          if (e.hard) {
            vfx.dustBurst(e.pos, 12, 0.6, 3);
            this.camera.addTrauma(SHAKE.land * 0.6);
          }
          break;
        }
        if (this.world.player.combat.move?.landHit) this.slamFx(e.pos);
        else if (e.hard) {
          vfx.dustBurst(e.pos, 14, 0.6, 3.5);
          this.v.set(e.pos.x, e.pos.y + 0.06, e.pos.z);
          vfx.ring(this.v, { size: 1.6, life: 0.3, ground: true, gain: 0.9, edge: hex(look.accent) });
          this.camera.addTrauma(SHAKE.land);
        }
        break;
      case "jump":
        if (e.actor === PLAYER_ID) vfx.dustBurst(e.pos, 6, 0.35, 2);
        break;
      case "moveStart": {
        if (e.actor !== PLAYER_ID) break;
        // dashes kick dust off the back foot
        if (e.move === "blade.thrust" || e.move === "blade.lunge") vfx.dustBurst(this.world.player.pos, 10, 0.4, 3);
        break;
      }
      case "charge":
        // the rocket launcher's full charge glows at its muzzle: the sword is on the back while a gun is out
        if (e.actor === PLAYER_ID) {
          if (e.gun) this.gunReadyFx();
          else this.chargeFx(e.level);
        }
        break;
      case "projectile": {
        this.v.set(e.pos.x, e.pos.y, e.pos.z);
        if (e.owner !== PLAYER_ID) break; // enemy shots: the muzzle flash / cast hands carry the release
        // spells and bullets: the cast hand / muzzle flash carries the release (a ring per ice shard
        // or bolt would stack into a bubble); a fireball leaves the palm in a small burst of flame
        if (e.kind === "fire") { vfx.flare(this.v, this.fxC.copyFrom(c4(look.magic.fire, 1)), 0.9, 0.1); break; }
        if (e.kind !== "wave" && e.kind !== "bladeThrow") break;
        vfx.flare(this.v, this.coreC, e.kind === "wave" ? 1.6 : 0.8, 0.1);
        vfx.ring(this.v, { size: e.kind === "wave" ? 2.2 : 0.6, life: e.kind === "wave" ? 0.25 : 0.14, ground: e.kind === "wave" });
        if (e.kind === "wave") { vfx.dustBurst(e.pos, 16, 0.8, 5); this.camera.addTrauma(SHAKE.heavy * 0.6); }
        break;
      }
      case "projectileEnd": {
        this.v.set(e.pos.x, e.pos.y, e.pos.z);
        const look = this.stage.look;
        if (e.kind === "fire") {
          // Fire bursts where it ends (its area hit reaches 2.4 m): an orange bloom, a flame spray and a
          // floor ring that size. The bloom stays dim enough to read orange over the victim's hit flash.
          const c = this.fxC.copyFrom(c4(look.magic.fire, 1));
          vfx.embers(this.v, c, 40, 0.6, 4.5);
          c.scaleInPlace(0.6);
          c.a = 1;
          vfx.flare(this.v, c, 2.2, 0.22);
          this.v.y = Math.max(this.stage.ground.floorAt(e.pos.x, e.pos.z, e.pos.y) + 0.05, e.pos.y - 1);
          vfx.ring(this.v, { size: 2.4, life: 0.4, ground: true, gain: 2, core: hex("#ffe0a0"), edge: hex(look.magic.fire) });
          this.camera.addTrauma(SHAKE.light);
        } else if (e.kind === "ice") {
          vfx.embers(this.v, this.fxC.set(0.75, 0.95, 1, 1), 8, 0.25, 1.5);
        } else if (e.kind === "thunder") {
          // strike: a bright point and a floor ring (the hit event adds the sparks on a victim; two
          // heavy bursts per bolt blew the whole group out to white)
          const c = this.fxC.copyFrom(c4(look.magic.thunder, 1));
          vfx.flare(this.v, c, 1.4, 0.12);
          vfx.embers(this.v, c, 10, 0.3, 3);
          vfx.ring(this.v, { size: 1.8, life: 0.3, ground: true, floor: true, gain: 2.4, edge: hex(look.magic.thunder) });
          this.camera.addTrauma(SHAKE.heavy * 0.7);
        } else if (e.kind === "bullet" || e.kind === "pellet" || e.kind === "spreadShot") {
          vfx.embers(this.v, this.sparkC, e.kind === "spreadShot" ? 4 : e.kind === "pellet" ? 2 : 3, 0.15, 2);
        } else if (e.kind === "rocket" || e.kind === "rocketCharged") {
          this.rocketBlast(e.kind === "rocketCharged");
        } else {
          vfx.ring(this.v, { size: 1.5, life: 0.22, ground: e.kind === "wave" });
          vfx.embers(this.v, this.sparkC, 10, 0.3, 3);
          if (e.kind === "wave") vfx.dustBurst(e.pos, 10, 0.8, 3);
        }
        break;
      }
      // Gravity / Magnet / Aero follow the sim's fields every frame (render); events only fire their bursts
      case "gravityWell":
        if (e.phase === "crush") this.gravityFx.crush(e.pos);
        break;
      case "magnetWell":
        if (e.phase === "tick") this.magnetFx.tick();
        else if (e.phase === "crush") this.magnetFx.crush(e.pos);
        break;
      case "aero":
        this.aeroFx.burst(e.pos, e.radius ?? 0);
        break;
      case "item":
        this.lastItem = e.item;
        break;
      case "reactionUsed":
        // the sim's active reaction carries the target; the last prompt is the fallback
        if (e.command === "snare") this.snareTarget = this.world.reaction.active?.target ?? this.promptTarget;
        this.feedback.onEvent(e);
        break;
      case "airJump":
        if (e.actor === PLAYER_ID && this.airJumpFrame !== this.world.frame) this.airJumpFx();
        break;
      case "rush":
        if (e.actor === PLAYER_ID && this.rushFrame !== this.world.frame) this.rushFx();
        break;
      case "dodge":
        if (e.actor === PLAYER_ID && this.dodgeFrame !== this.world.frame) this.dodgeFx(e.dir.x, e.dir.z);
        break;
      case "lockSwitch":
        // the ring slide itself follows lock.target (placeLockRing); a tick of shake sells the jump
        this.camera.addTrauma(0.05);
        break;
      case "seal": {
        // field (round 11): a courtyard doorway slams shut (portcullis / rubble) or blows open; felt nearby
        const near = Math.max(0, 1 - Math.hypot(e.pos.x - this.heroPos.x, e.pos.z - this.heroPos.z) / 30);
        vfx.dustBurst(e.pos, e.kind === "rubble" ? 26 : 14, e.kind === "rubble" ? 1.8 : 1.2, e.phase === "shut" ? 3 : 5);
        if (e.phase === "shut") this.camera.addTrauma((e.kind === "rubble" ? 0.3 : 0.2) * near);
        break;
      }
      case "wallSlam":
        // a knocked or thrown body hitting a wall / cliff / seal: grit off the wall and a thump
        // (round 11 review: the dust alone did not read) plus an impact ring at body height and bright chips
        vfx.dustBurst(e.pos, Math.min(26, 10 + Math.round(e.speed)), 0.7, 3.5);
        this.v.set(e.pos.x, e.pos.y + 0.8, e.pos.z);
        vfx.ring(this.v, { size: 1.4 + Math.min(1.2, e.speed * 0.05), life: 0.28, ground: false, gain: 1.6, edge: hex(look.accent) });
        vfx.embers(this.v, hex4(look.accent), 12, 0.3, 4);
        // a short impact flash and a burst of sparks off the wall (fourth review: the slam still did not read)
        vfx.flare(this.v, hex4("#fff4dc", 0.95), 2 + Math.min(1.2, e.speed * 0.06), 0.14);
        vfx.radial(this.v, 16, 6 + Math.min(4, e.speed * 0.2), hex4(look.accent));
        this.camera.addTrauma(Math.min(0.3, e.speed * 0.018));
        break;
      default:
        this.feedback.onEvent(e);
        break;
    }
  }

  /** A move's effect frame (heal, item, reaction strike) plays its burst once. */
  private effectFx(): void {
    const a = this.act, m = a.move;
    const at = m?.effect?.at;
    if (!m || at === undefined || a.landF >= 0) {
      this.lastEffectF = -1;
      return;
    }
    const prev = this.lastEffectF;
    this.lastEffectF = a.f;
    if (!(prev < at && a.f >= at)) return;
    const id = m.effect!.id, vfx = this.vfx, p = this.heroPos;
    if (id === "heal" || id.startsWith("item.")) {
      // restoration motif (never the white impact flash): a soft glow, two slow rings at the feet in
      // the remedy colour and gold, then sparkles spiral up the body for a moment (healAura)
      const col = hex(CAST_COLORS[id === "heal" ? "heal" : this.lastItem] ?? "#6dffb0");
      this.healC.set(col.r, col.g, col.b, 1);
      this.v.set(p.x, p.y + 1.0, p.z);
      vfx.flare(this.v, this.fxC.set(col.r * 0.5, col.g * 0.5, col.b * 0.5, 1), 1.6, 0.35);
      this.v.y = p.y + 0.05;
      vfx.ring(this.v, { size: 1.5, life: 0.6, ground: true, gain: 1.3, core: HEAL_GOLD, edge: col });
      vfx.ring(this.v, { size: 2.3, life: 0.9, ground: true, gain: 0.9, core: col, edge: HEAL_GOLD });
      // a first swirl of sparkles all the way up the body
      for (let i = 0; i < 18; i++) {
        const ang = i * 2.4, h = i / 18;
        this.v.set(p.x + Math.sin(ang) * 0.5, p.y + 0.1 + h * 1.7, p.z + Math.cos(ang) * 0.5);
        vfx.embers(this.v, i % 3 === 0 ? this.goldC : this.healC, 1, 0.05, 1.2, 2.4);
      }
      this.healT = HEAL_AURA;
    }
    // reaction strikes burst on the victim from their hit event (Feedback), not here at the blade
  }

  /**
   * Wisp Snare: a line of light shoots from the left hand to the wisp, stays taut through the
   * yank and snaps a few frames after the strike drags it down.
   */
  private snareFx(): void {
    const a = this.act, m = a.move;
    const at = m?.effect?.at ?? 0;
    const rig = this.snareTarget >= 0 ? this.rigs.get(this.snareTarget) : undefined;
    if (m?.id !== "react.snare" || !rig || a.f < 3 || a.f > at + 8) {
      this.tether.hide();
      if (m?.id !== "react.snare") this.snareTarget = -1;
      return;
    }
    this.hero.hand("L", this.v);
    rig.center(this.v2);
    const reach = Math.min(1, (a.f - 3) / 5);
    Vector3.LerpToRef(this.v, this.v2, reach, this.v2);
    const fade = a.f > at ? 1 - (a.f - at) / 8 : 1;
    this.tether.set(this.v, this.v2, 0.07 + (a.f > at - 2 && a.f < at + 2 ? 0.05 : 0), fade * (1.2 + Math.sin(this.time * 70) * 0.25), this.vfx.cam);
    if (reach < 1) this.vfx.flare(this.v2, this.slashC, 0.35, 0.04);
  }

  /** The sim warped the hero (reaction commands): afterimage flashes at both ends and a streak between. */
  private warpFx(): void {
    const p = this.world.player;
    const d = Math.hypot(p.pos.x - p.prevPos.x, p.pos.z - p.prevPos.z);
    if (d < 1.6 || this.world.frame === this.lastWarpFrame) return;
    this.lastWarpFrame = this.world.frame;
    const c = this.slashC, vfx = this.vfx;
    for (let i = 0; i <= 6; i++) {
      Vector3.LerpToRef(p.prevPos, p.pos, i / 6, this.v);
      this.v.y += 1.1;
      vfx.flare(this.v, c, i === 0 || i === 6 ? 1.6 : 0.7, 0.18);
    }
    this.v.set(p.prevPos.x, p.prevPos.y + 0.05, p.prevPos.z);
    vfx.ring(this.v, { size: 1.4, life: 0.3, ground: true, gain: 1.6 });
  }

  /** After a heal / item: green and gold sparkles spiral up around the hero, thinning out. */
  private healAura(dt: number): void {
    if (this.healT <= 0) return;
    const k = this.healT / HEAL_AURA;
    this.healT = Math.max(0, this.healT - dt);
    const rate = 120 * k;
    const n = Math.floor(this.time * rate) - Math.floor((this.time - dt) * rate);
    for (let i = 0; i < n; i++) {
      const a = this.time * 9 + i * 2.1, h = (this.time * 1.7 + i * 0.29) % 1;
      const r = 0.45 - h * 0.15;
      this.v.set(this.heroPos.x + Math.sin(a) * r, this.heroPos.y + 0.1 + h * 1.6, this.heroPos.z + Math.cos(a) * r);
      // every third mote gold
      this.vfx.embers(this.v, (Math.floor(this.time * rate) - i) % 3 === 0 ? this.goldC : this.healC, 1, 0.05, 1.1, 2.4);
    }
    if (n > 0) {
      this.v.set(this.heroPos.x, this.heroPos.y + 0.9, this.heroPos.z);
      this.vfx.flare(this.v, this.fxC.set(this.healC.r * 0.25 * k, this.healC.g * 0.25 * k, this.healC.b * 0.25 * k, 1), 1.8, 0.1);
    }
  }

  /**
   * Trigger Surge: motes of the surge colour stream off the hero while it lasts, with soft flame
   * licks flaring up and down the body (a readable aura at gameplay distance, particles only).
   */
  private surgeAura(dt: number): void {
    if (!this.act.surge) return;
    this.auraAcc += dt * 70;
    const n = Math.floor(this.auraAcc);
    if (n <= 0) return;
    this.auraAcc -= n;
    this.v.set(this.heroPos.x, this.heroPos.y + 1.0, this.heroPos.z);
    this.vfx.embers(this.v, this.surgeC, n, 0.45, 2.4);
    for (let i = 0; i < n; i += 3) {
      const h = (this.time * 5.3 + i * 0.37) % 1;
      const a = this.time * 11 + i * 2.4;
      this.v.set(this.heroPos.x + Math.sin(a) * 0.28, this.heroPos.y + 0.3 + h * 1.5, this.heroPos.z + Math.cos(a) * 0.28);
      this.vfx.flare(this.v, this.surgeC, 0.55, 0.12);
    }
  }

  /**
   * Plunge touchdown: a flat shockwave ring on the floor, low dust, sparks and a hard shake. Kept low
   * and see-through (no billboard flash dome) so the hero and the slam's victim stay readable.
   */
  private slamFx(at: { x: number; y: number; z: number }): void {
    const look = this.stage.look;
    this.v.set(at.x, at.y + 0.05, at.z);
    this.vfx.ring(this.v, { size: 3.2, life: 0.4, ground: true, gain: 1.5 });
    this.vfx.ring(this.v, { size: 1.5, life: 0.22, ground: true, gain: 1.2, edge: hex(look.spark[1]) });
    this.vfx.dustBurst(at, 16, 1.0, 5);
    this.v.set(at.x, at.y + 0.15, at.z);
    this.vfx.embers(this.v, this.sparkC, 18, 0.5, 4.5);
    this.camera.addTrauma(SHAKE.plunge);
    this.feedback.chroma = 1;
  }

  private chargeFx(level: 1 | 2): void {
    this.vfx.flare(this.hero.tipWorld, this.slashC, level === 2 ? 2.6 : 1.6, 0.16);
    this.vfx.flare(this.hero.baseWorld, this.coreC, level === 2 ? 1.4 : 0.9, 0.12);
    this.v.set(this.heroPos.x, this.heroPos.y + 0.06, this.heroPos.z);
    this.vfx.ring(this.v, { size: level === 2 ? 3 : 2, life: 0.35, ground: true, gain: level === 2 ? 2.4 : 1.6 });
    this.vfx.embers(this.hero.tipWorld, this.slashC, level === 2 ? 16 : 8, 0.3, 3);
    this.camera.addTrauma(level === 2 ? SHAKE.charge2 : SHAKE.charge1);
  }

  /**
   * Rocket splash at `this.v` (the projectileEnd point): a white-hot core, an orange fireball, a ring
   * across the floor as wide as the splash, sparks thrown out, and a column of dark smoke rolling up
   * after it. Heavier (bigger, longer, harder shake) for the charged rocket.
   */
  private rocketBlast(big: boolean): void {
    const vfx = this.vfx, at = this.v;
    const radius = big ? ROCKET.chargedSplashRadius : ROCKET.splashRadius;
    vfx.flare(at, this.fxC.set(1, 0.97, 0.9, 1), big ? 1.8 : 1.2, 0.07);
    vfx.flare(at, this.fireC, big ? 3.6 : 2.5, big ? 0.3 : 0.22);
    vfx.radial(at, big ? 36 : 22, big ? 15 : 11, this.fireC, big ? 6 : 3);
    vfx.embers(at, this.fireC, big ? 40 : 24, big ? 0.7 : 0.5, big ? 5.5 : 4);
    // smoke: puffs thrown out of the fireball, then rising slowly and swelling
    const n = big ? 22 : 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + vfx.rand(-0.3, 0.3), sp = vfx.rand(1.2, 3) * (big ? 1.4 : 1);
      this.v2.set(at.x + Math.sin(a) * 0.3, at.y + vfx.rand(-0.2, 0.4), at.z + Math.cos(a) * 0.3);
      this.smokeV.set(Math.sin(a) * sp, vfx.rand(0.8, 2.4), Math.cos(a) * sp);
      vfx.puff(this.v2, this.smokeV, vfx.rand(0.9, 1.5) * (big ? 1.3 : 1), vfx.rand(0.5, 0.8) * (big ? 1.3 : 1), 2.2, this.smokeC0, this.smokeC1);
    }
    // the ring and dust sit on the floor under the blast (the field's terrain / a ruin top, not world y = 0)
    const y = at.y;
    const floor = this.stage.ground.floorAt(at.x, at.z, y);
    at.y = Math.max(floor + 0.05, y - 1.2);
    vfx.ring(at, { size: radius, life: big ? 0.5 : 0.38, ground: true, gain: 2.2, core: this.blastCore, edge: this.blastEdge });
    if (at.y < floor + 0.3) vfx.dustBurst(at, big ? 22 : 12, radius * 0.7, big ? 6 : 4);
    at.y = y;
    this.camera.addTrauma(big ? SHAKE.rocketBlastCharged : SHAKE.rocketBlast);
  }

  /** Rocket launcher fully charged: a hot flash and a ring at the tube's mouth, sparks shed off it. */
  private gunReadyFx(): void {
    const at = this.hero.muzzle(this.world.player.guns.view.gun, "R", this.v);
    this.vfx.flare(at, this.fxC.set(1, 0.95, 0.85, 1), 1.1, 0.12);
    this.vfx.flare(at, this.fireC, 2, 0.2);
    this.vfx.ring(at, { size: 0.6, life: 0.22, gain: 2 });
    this.vfx.embers(at, this.fireC, 12, 0.2, 2.5);
    this.camera.addTrauma(SHAKE.charge2);
  }

  /** While charged, embers stream off the blade (more at level 2). */
  private chargeEmbers(dt: number): void {
    const a = this.act;
    if (a.state !== "charge" || a.chargeLevel === 0) return;
    const rate = a.chargeLevel === 2 ? 40 : 14; // per second
    const n = Math.floor(this.time * rate) - Math.floor((this.time - dt) * rate);
    if (n <= 0) return;
    Vector3.LerpToRef(this.hero.baseWorld, this.hero.tipWorld, 0.3 + ((this.time * 7.3) % 0.7), this.v);
    this.vfx.embers(this.v, this.slashC, n, 0.12, a.chargeLevel === 2 ? 2.2 : 1.2);
    // full charge: a ring pulses out from the feet, readable even when the blade is off screen
    if (a.chargeLevel === 2 && Math.floor(this.time / 0.4) !== Math.floor((this.time - dt) / 0.4)) {
      this.v.set(this.heroPos.x, this.heroPos.y + 0.05, this.heroPos.z);
      this.vfx.ring(this.v, { size: 1.3, life: 0.4, ground: true, gain: 1.4 });
    }
  }

  /** Star Flurry: each stab twinkles at the blade tip as it reaches full extension (hit or whiff). */
  private stabFx(): void {
    const a = this.act, m = a.move;
    const h = m && a.landF < 0 ? stabHit(m) : undefined;
    if (!h?.every || a.f < h.from || a.f >= h.to) {
      this.lastStab = -1;
      return;
    }
    const k = (a.f - h.from) / h.every;
    const n = Math.floor(k);
    if (k - n < 0.3 || n === this.lastStab) return;
    this.lastStab = n;
    this.vfx.flare(this.hero.tipWorld, this.coreC, 0.55, 0.07);
    this.vfx.flare(this.hero.tipWorld, this.slashC, 1.0, 0.1);
    this.vfx.embers(this.hero.tipWorld, this.sparkC, 3, 0.05, 2);
  }

  private placeRing(ring: Mesh, at: Vector3 | null, spin: number): void {
    ring.setEnabled(at !== null);
    if (!at) return;
    layOnGround(ring, this.stage.ground, at.x, at.y, at.z, 0.04, Quaternion.RotationYawPitchRollToRef(spin, 0, 0, this.spinQ));
  }
  private readonly spinQ = new Quaternion();

  // ---- view-only previews (debug API) ------------------------------------------------------

  /** Frames the preview has been playing (sim frames since it was set). */
  private previewFrame(alpha: number): number {
    const pv = this.preview!;
    return pv.frame + (this.world.frame - pv.anchor) + alpha;
  }

  private previewAct(alpha: number): boolean {
    const pv = this.preview!, a = this.act;
    const m = pv.move;
    a.gait = undefined; // previews keep the rig's own run clock
    a.surge = false;
    a.ready = null;
    a.landF = -1;
    a.hurt = null;
    a.hurtK = 0;
    a.gunsOut = this.previewGuns !== null;
    a.gunsInMove = false;
    a.gun = this.previewGunId;
    a.gunCharge = this.previewGuns ?? 0;
    a.gunAim.x = Math.sin(this.world.player.yaw); a.gunAim.y = 0; a.gunAim.z = Math.cos(this.world.player.yaw);
    const mw = pv.move?.weapon;
    a.weapon = mw === "gauntlets" || mw === "whip" || mw === "scythe" ? mw : this.previewWeapon;
    a.lash = null;
    a.chargeLevel = pv.charge ?? 0;
    a.bladeOut = true;
    a.scytheOut = true;
    if (!m) {
      a.state = pv.charge !== null ? "charge" : "free";
      a.move = null;
      a.f = 0;
      a.vial = null;
      a.cast = null;
      return false;
    }
    const f = this.previewFrame(alpha);
    const land = m.landHit ? this.previewLandFrame(m) : Infinity;
    const end = m.landHit ? land + (m.landRecovery ?? 20) : m.frames;
    a.state = f < end ? "move" : "free";
    a.move = f < end ? m : null;
    a.f = Math.min(f, land);
    if (f >= land) a.landF = f - land;
    this.castAct(a.move, a.f);
    if (m.spawn?.kind === "bladeThrow") a.bladeOut = f < m.spawn.at || f >= end;
    a.scytheOut = m.spawn?.kind === "scytheOrbit" ? f < m.spawn.at : true;
    this.previewRoot(0, this.v2);
    this.heroPos.copyFrom(this.v2);
    return m.air && f < land;
  }

  /** Preview root: the player's spot plus the move's own root motion, lifted for air moves. */
  private readonly previewRoot = (back: number, out: Vector3): void => {
    const p = this.world.player, pv = this.preview;
    out.copyFrom(p.pos);
    const m = pv?.move;
    if (!m) return;
    const f = Math.max(0, this.previewFrame(this.alpha) - back);
    let fwd = 0, up = 0;
    for (const s of m.motion ?? []) {
      const span = Math.max(0, Math.min(f, s.to) - s.from);
      fwd += ((s.forward ?? 0) * span) / 60;
      up += ((s.up ?? 0) * span) / 60;
    }
    out.x += Math.sin(p.yaw) * fwd;
    out.z += Math.cos(p.yaw) * fwd;
    if (m.air) out.y += Math.max(0, PREVIEW_AIR_LIFT + up);
  };

  /** Frame at which a previewed plunge reaches the floor from the preview lift. */
  private previewLandFrame(m: MoveDef): number {
    let y = PREVIEW_AIR_LIFT;
    for (let f = 0; f < m.frames; f++) {
      const seg = m.motion?.find((s) => f >= s.from && f < s.to);
      y += (seg?.up ?? 0) / 60;
      if (y <= 0) return f + 1;
    }
    return m.frames;
  }

  /** Stand-in projectiles for previewed throw / wave moves (never enter the sim). */
  private previewProjectiles(): readonly ProjectileView[] {
    const list = this.previewList;
    list.length = 0;
    const m = this.preview?.move;
    if (!m?.spawn) return list;
    const age = this.previewFrame(0) - m.spawn.at;
    if (age < 0) return list;
    const p = this.world.player;
    const kind = m.spawn.kind;
    const speed = kind === "wave" ? 16 : 20;
    const life = kind === "wave" ? 50 : 70;
    if (age > life) return list;
    let pr = this.previewProj[0];
    if (!pr) {
      pr = { id: -100, kind, owner: PLAYER_ID, pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, yaw: 0, age: 0 };
      this.previewProj.push(pr);
    }
    const at = (a: number, o: { x: number; y: number; z: number }) => {
      // the thrown blade stops over the lock / first target's spot, like its seek + hover
      const d = kind === "bladeThrow" ? Math.min((speed * a) / 60, 6.5) : (speed * a) / 60;
      o.x = p.pos.x + Math.sin(p.yaw) * (1 + d);
      o.z = p.pos.z + Math.cos(p.yaw) * (1 + d);
      o.y = kind === "wave" ? 0 : 1.2;
    };
    pr.kind = kind;
    pr.yaw = p.yaw;
    pr.age = Math.floor(age);
    at(pr.age, pr.pos);
    at(Math.max(0, pr.age - 1), pr.prevPos);
    list.push(pr);
    return list;
  }

  private registerPreviews(): void {
    const byId = new Map(HERO_MOVES.map((m) => [m.id, m]));
    // round-8 anim keys, previewable before (or without) the sim's moves; a real move of the same id wins
    for (const m of PREVIEW_PLACEHOLDERS) if (!byId.has(m.id)) byId.set(m.id, m);
    // previewMove(id, frame, delay?): shows the move at `frame` and plays on as sim frames advance;
    // `delay` sim frames of live view pass before it starts. previewMove(null) returns to live state.
    registerDebug("previewMove", (id: unknown, frame: unknown, delay: unknown) => {
      if (id === null || id === undefined) {
        this.preview = null;
        return null;
      }
      const m = typeof id === "string" ? byId.get(id) : undefined;
      if (!m) throw new Error(`previewMove: unknown move ${JSON.stringify(id)}; known: ${[...byId.keys()].join(", ")}`);
      const f = frame ?? 0;
      if (typeof f !== "number" || !Number.isInteger(f) || f < 0 || f > m.frames) throw new Error(`previewMove: frame must be an integer 0..${m.frames}`);
      const wait = delay ?? 0;
      if (typeof wait !== "number" || !Number.isInteger(wait) || wait < 0 || wait > 3600) throw new Error("previewMove: delay must be an integer 0..3600 (sim frames)");
      const again = this.preview?.move === m && this.preview.frame === f;
      this.preview = { move: m, frame: f, anchor: this.world.frame + wait, charge: null };
      if (!again) this.hero.snap();
      // frame the (possibly lifted) previewed hero at once; paused renders advance no game time to follow
      if (!again && wait === 0) this.camera.cut();
      return { move: m.id, frame: f, frames: m.frames, hits: m.hits.map((h) => [h.from, h.to]) };
    });
    registerDebug("previewCharge", (level: unknown) => {
      if (level === null || level === undefined) {
        this.preview = null;
        return null;
      }
      if (level !== 0 && level !== 1 && level !== 2) throw new Error("previewCharge: level must be 0, 1 or 2 (or null to stop)");
      const again = this.preview?.charge === level;
      this.preview = { move: null, frame: 0, anchor: this.world.frame, charge: level };
      if (!again) this.hero.snap();
      return { level };
    });
    registerDebug("previewHit", (heavy: unknown, age: unknown) => {
      if (typeof heavy !== "boolean") throw new Error("previewHit: heavy must be true or false");
      const n = age ?? 0;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 60) throw new Error("previewHit: age must be an integer 0..60 (frames)");
      const t = this.world.targets.find((x) => !x.enemy && x.alive);
      const d = t ? this.rigs.get(t.id) : undefined;
      if (!t || !d) throw new Error("previewHit: no dummy");
      const c = centerOf(t);
      const hero = this.world.player.pos;
      const dir = { x: c.x - hero.x, y: 0, z: c.z - hero.z };
      const len = Math.hypot(dir.x, dir.z) || 1;
      dir.x /= len;
      dir.z /= len;
      const at = { x: c.x - dir.x * 0.3, y: c.y + 0.1, z: c.z - dir.z * 0.3 };
      this.vfx.hit(at, dir, heavy);
      d.kick(dir, heavy ? "knockback" : "flinch", heavy);
      this.camera.addTrauma(heavy ? SHAKE.heavy : SHAKE.light);
      if (heavy) this.feedback.chroma = 1;
      // age the view-only effects so a capture can show the burst mid-flight
      for (let i = 0; i < n; i++) {
        this.vfx.update(1 / 60);
        d.update(1 / 60, this.time, this.alpha);
      }
      return { at, heavy, age: n };
    });
    // previewEnemy(kind, move, frame): the first live enemy of `kind` acts out one of its attacks at
    // `frame` and plays on with sim frames (view only; the AI state is untouched). (kind, null) stops.
    registerDebug("previewEnemy", (kind: unknown, move: unknown, frame: unknown) => {
      if (!isEnemyKind(kind)) throw new Error("previewEnemy: kind must be imp, wisp, brute or gunner");
      const t = this.world.targets.find((x) => x.alive && x.enemy?.kind === kind);
      const r = t ? this.rigs.get(t.id) : undefined;
      if (!t || !(r instanceof EnemyRig)) throw new Error(`previewEnemy: no live ${kind} (spawn one first)`);
      if (move === null || move === undefined) {
        r.preview = null;
        return null;
      }
      const att = typeof move === "string" ? ENEMY_ATTACKS.get(move) : undefined;
      if (!att || !t.enemy || !ENEMY_ATTACKS.has(att.id) || !att.id.startsWith(kind + ".")) throw new Error(`previewEnemy: unknown ${kind} attack ${JSON.stringify(move)}`);
      const f = frame ?? 0;
      if (typeof f !== "number" || !Number.isInteger(f) || f < 0 || f >= att.move.frames) throw new Error(`previewEnemy: frame must be an integer 0..${att.move.frames - 1}`);
      r.preview = { move: att.move, frame: f, anchor: this.world.frame };
      r.snapNext = true;
      return { id: t.id, move: att.id, frame: f, frames: att.move.frames, tell: att.tell };
    });
    // previewHero(pose, k?): the hero holds a guard / hit-reaction pose (k = get-up progress 0..1).
    registerDebug("previewHero", (pose: unknown, k: unknown) => {
      if (pose === null || pose === undefined) {
        this.heroPreview = null;
        return null;
      }
      if (pose !== "guard" && !(HURT_POSES as readonly unknown[]).includes(pose)) throw new Error(`previewHero: pose must be guard or one of ${HURT_POSES.join(", ")}`);
      const kk = k ?? 0;
      if (typeof kk !== "number" || !Number.isFinite(kk) || kk < 0 || kk > 1) throw new Error("previewHero: k must be a number 0..1");
      this.heroPreview = { pose: pose as HurtPose | "guard", k: kk };
      this.hero.snap();
      return { pose, k: kk };
    });
    // previewGuns(charge, gun?): the given gun out and aimed ahead with this charge 0..1 (1 = charged
    // ready, meaningful for the rocket launcher only); null = off. gun defaults to the last one used.
    registerDebug("previewGuns", (charge: unknown, gun: unknown) => {
      if (charge === null || charge === undefined) {
        this.previewGuns = null;
        return null;
      }
      if (typeof charge !== "number" || !Number.isFinite(charge) || charge < 0 || charge > 1) throw new Error("previewGuns: charge must be a number 0..1 (or null)");
      if (gun !== undefined) {
        if (!(GUN_ORDER as readonly unknown[]).includes(gun)) throw new Error(`previewGuns: gun must be one of ${GUN_ORDER.join(", ")}`);
        this.previewGunId = gun as GunId;
      }
      this.previewGuns = charge;
      if (!this.preview) this.preview = { move: null, frame: 0, anchor: this.world.frame, charge: null };
      this.hero.snap();
      return { charge, gun: this.previewGunId };
    });
    // previewWeapon(w): melee weapon shown in previews of moves without their own weapon (blade / gauntlets / whip / scythe)
    registerDebug("previewWeapon", (w: unknown) => {
      if (w !== "blade" && w !== "gauntlets" && w !== "whip" && w !== "scythe") throw new Error("previewWeapon: blade, gauntlets, whip or scythe");
      this.previewWeapon = w;
      return { weapon: w };
    });
    // previewSurge(on): the Trigger Surge look without spending meter (view only)
    registerDebug("previewSurge", (on: unknown) => {
      if (typeof on !== "boolean") throw new Error("previewSurge: true or false");
      if (on !== this.previewSurgeOn) this.feedback.onEvent({ type: "surge", on });
      this.previewSurgeOn = on;
      return { on };
    });
    // previewGuard(perfect): block feedback at the hero's blade as if an attack from the front was guarded
    registerDebug("previewGuard", (perfect: unknown) => {
      if (typeof perfect !== "boolean") throw new Error("previewGuard: perfect must be true or false");
      const p = this.world.player;
      const at = { x: p.pos.x + Math.sin(p.yaw) * 0.5, y: p.pos.y + 1.4, z: p.pos.z + Math.cos(p.yaw) * 0.5 };
      this.feedback.onEvent({ type: "guard", defender: PLAYER_ID, attacker: -1, perfect, pos: at });
      return { perfect, at };
    });
    // previewMotion(name | null): the round-8 movement states on the hero (view only, lifted into
    // the air for airJump / glide / airGuard; "magnet" smears whatever the hero is doing)
    registerDebug("previewMotion", (name: unknown) => {
      if (name === null || name === undefined) {
        this.motionPreview = null;
        return null;
      }
      if (typeof name !== "string" || !(MOTION_PREVIEWS as readonly string[]).includes(name)) throw new Error(`previewMotion: one of ${MOTION_PREVIEWS.join(", ")} or null`);
      this.motionPreview = name as MotionPreview;
      this.hero.snap();
      this.camera.cut();
      return { motion: name };
    });
    // previewFx(name): fires a round-8 effect now: gravity (dome at the lock target / ahead),
    // explosion (at the hero), lockSwitch (ring slides in from the hero to the lock target). Repeat
    // calls with the same name within 2 s are ignored (capture bursts re-run their calls each shot).
    let fxName: unknown = null, fxFrame = -1e9;
    registerDebug("previewFx", (name: unknown) => {
      const p = this.world.player;
      if (name === fxName && this.world.frame - fxFrame < 120) return { fx: name, again: true };
      fxName = name;
      fxFrame = this.world.frame;
      if (name === "gravity") this.gravityAt(null);
      else if (name === "magnet") this.magnetAt();
      else if (name === "aero") this.aeroFx.start();
      else if (name === "explosion") this.explosionFx.start(p.pos);
      else if (name === "perfectDodge") this.feedback.perfectDodgeFx();
      else if (name === "reflectGuard" || name === "reflectSlash") {
        const at = { x: p.pos.x + Math.sin(p.yaw) * 0.7, y: p.pos.y + 1.3, z: p.pos.z + Math.cos(p.yaw) * 0.7 };
        this.feedback.reflectFx({ type: "reflect", id: -1, kind: "orb", by: name === "reflectGuard" ? "guard" : "attack", pos: at, target: -1 });
      }
      else if (name === "lockSwitch") {
        const fx = p.pos.x + Math.sin(p.yaw) * 2, fz = p.pos.z + Math.cos(p.yaw) * 2;
        this.lockFrom.set(fx, this.stage.ground.floorAt(fx, fz, p.pos.y) + 0.04, fz);
        this.lockSlideT = 0;
      } else throw new Error("previewFx: gravity, magnet, aero, explosion, perfectDodge, reflectGuard, reflectSlash or lockSwitch");
      return { fx: name };
    });
    registerDebug("viewStats", () => {
      const engine = this.stage.engine as unknown as { _drawCalls?: { current: number } };
      const before = engine._drawCalls?.current ?? 0;
      this.stage.scene.render();
      const scene = this.stage.scene;
      return {
        drawCalls: (engine._drawCalls?.current ?? 0) - before,
        meshes: scene.meshes.length,
        activeMeshes: scene.getActiveMeshes().length,
        materials: scene.materials.length,
        sparks: this.vfx.sparks.live,
        dust: this.vfx.dust.live,
      };
    });
  }
}

function wrap(a: number): number {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
