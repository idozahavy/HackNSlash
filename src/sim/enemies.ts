import { PhysicsBody, PhysicsMotionType, PhysicsShapeCapsule, TransformNode, Vector3, type Scene } from "@babylonjs/core";
import { EnemyMind } from "../combat/enemy";
import { barrelMuzzle } from "../combat/guns";
import type { EnemyStats } from "../combat/moves/enemies";
import { VictimBody } from "../combat/reaction";
import { StaggerDecay } from "../combat/stagger";
import { freshHurtView, type EnemyKind, type EnemyView, type Vec3 } from "../combat/types";
import { angleDiff, forwardOf, localToWorld, yawTo } from "../combat/vec";
import type { Target } from "./actors";
import { BODY_LAYER } from "./wallSense";

/** Dead enemies stay this long (state "dead", not hittable) so the view can play a death, then they are removed. */
export const CORPSE_FRAMES = 90;
/** Collider parking depth while an enemy should not block (well under the floor slab). */
const PARK_Y = -20;
/** Hero chest height the ranged enemies aim at (feet + this). */
const AIM_CHEST = 1.1;

/**
 * A sandbox enemy (imp, wisp, shield brute, gunner). Same body approach as the training Dummy: hit
 * reactions come from the custom VictimBody kinematics, the collider is an ANIMATED Havok capsule
 * teleported to the sim position each step (it blocks the hero while standing; parked under the floor
 * while airborne, down or dead). Wisps never block: they hover over the hero's head. Behaviour comes
 * from the pure EnemyMind (combat/enemy.ts); this class applies its walk / root motion / turning.
 */
export class Enemy implements Target {
  readonly kind: EnemyKind;
  readonly radius: number;
  readonly height: number;
  alive = true;
  hp: number;
  hpMax: number;
  yaw: number;
  /** Enemies never respawn (the sandbox spawns new ones). */
  respawnIn = 0;
  /** Frames since death (-1 while alive). */
  deadFor = -1;
  /** Ice: frames left at half speed (AI, walking, attack frames). */
  slow = 0;
  private slowAcc = 0;
  readonly prevPos: Vector3;
  readonly spawn: Vector3;
  readonly hurt = freshHurtView();
  readonly body: VictimBody;
  readonly mind: EnemyMind;
  readonly enemy: EnemyView;
  /** Low-HP stagger decay (shield brute, combat/stagger.ts), or null. */
  readonly stagger: StaggerDecay | null;
  private readonly node: TransformNode;
  private readonly collider: PhysicsBody;

  constructor(readonly id: number, readonly stats: EnemyStats, readonly pos: Vector3, yaw: number, scene: Scene, cooldown: number) {
    this.kind = stats.kind;
    this.radius = stats.radius;
    this.height = stats.height;
    this.hp = this.hpMax = stats.hp;
    this.yaw = yaw;
    this.spawn = pos.clone();
    this.prevPos = pos.clone();
    this.body = new VictimBody(this.pos, this.hurt, this.radius);
    this.body.hover = stats.hover;
    this.body.downFrames = stats.downFrames;
    this.mind = new EnemyMind(id, stats, cooldown);
    this.enemy = this.mind.view;
    this.stagger = stats.lowHpStagger ? new StaggerDecay(stats.lowHpStagger) : null;
    this.node = new TransformNode(`${stats.kind}Col`, scene);
    this.collider = new PhysicsBody(this.node, PhysicsMotionType.ANIMATED, false, scene);
    const half = Math.max(0, this.height / 2 - this.radius);
    this.collider.shape = new PhysicsShapeCapsule(new Vector3(0, -half, 0), new Vector3(0, half, 0), this.radius, scene);
    this.collider.shape.filterMembershipMask = BODY_LAYER; // world probes (wall kick, ledge, camera) skip it
    // ...and never pairs with another enemy / dummy capsule: two animated bodies cannot push each other (sim
    // separate() spaces them), so Havok's narrowphase over a packed crowd was pure cost. The static world ignores
    // it too (arenaColliders.ts ignoreBodies): only the hero's character controller queries meet it.
    this.collider.shape.filterCollideMask = ~BODY_LAYER;
    this.collider.disablePreStep = false;
    // nothing reads the body back: syncCollider() writes `node` before every physics step, so Babylon's
    // read-back of every animated body into its node after the step (7% of the 150-enemy sim step) is skipped
    this.collider.disableSync = true;
    this.syncCollider();
  }

  /** A hit reaction is running: stunned, airborne, knocked down or getting up. */
  get stunned(): boolean {
    const h = this.hurt;
    return h.reaction !== null || h.airborne || h.down || (h.getUp ?? 0) > 0;
  }

  /** Knocked down or getting up. */
  get down(): boolean {
    return this.hurt.down || (this.hurt.getUp ?? 0) > 0;
  }

  /** Shield up right now (brute, free, not reeling). */
  get guarding(): boolean {
    return this.alive && this.mind.canGuard && !this.stunned;
  }

  /** Ice: slow the AI to half speed for `frames` (refreshes, never shortens). */
  freeze(frames: number): void {
    this.slow = Math.max(this.slow, frames);
    this.enemy.slow = this.slow;
  }

  /** Counts the slow down; returns whether the AI acts this step (every step, or every other one while slowed). */
  tickSlow(): boolean {
    if (this.slow <= 0) return true;
    this.slow--;
    this.enemy.slow = this.slow;
    this.slowAcc += 0.5;
    if (this.slowAcc < 1) return false;
    this.slowAcc -= 1;
    return true;
  }

  /**
   * The stun a hit landing on `frame` leaves (the HP already taken off): `stun` as is, or shorter under the
   * low-HP stagger decay (brute below 40% HP, decision playtest 2 #9 follow-up).
   */
  stunFor(stun: number, frame: number): number {
    return this.stagger ? Math.round(stun * this.stagger.onHit(frame, this.hp / this.hpMax)) : stun;
  }

  /** Turn rate now (rad/s): the kind's, or (brute) its faster late-fight one below the low-HP line. */
  get turnRate(): number {
    const lo = this.stats.lowHpStagger;
    return lo?.turnRate !== undefined && this.hp < this.hpMax * lo.below ? lo.turnRate : this.stats.turnRate;
  }

  /** Muzzle / cast point (world): a gun's drawn muzzle along the current aim (stats.barrel, gunner), else the stats' point. */
  muzzle(): Vec3 {
    const b = this.stats.barrel;
    return b ? barrelMuzzle(b, this.pos, this.yaw, this.enemy.aim) : localToWorld(this.pos, this.yaw, this.stats.muzzle);
  }

  /** Where the aim is taken from: a gun's pivot raised to its barrel (so the barrel points at the hero), else the muzzle. */
  aimPoint(): Vec3 {
    const b = this.stats.barrel;
    if (!b) return this.muzzle();
    const p = localToWorld(this.pos, this.yaw, b.pivot);
    p.y += b.up;
    return p;
  }

  /** Applies the mind's output: turning, walking, root motion. Called right after `mind.step`. */
  act(dt: number, player: Vec3): void {
    const m = this.mind;
    let want: number | null = null;
    if (m.face === "player") want = yawTo(this.pos, player);
    else if (m.face === "move" && (m.walk.x !== 0 || m.walk.z !== 0)) want = Math.atan2(m.walk.x, m.walk.z);
    if (want !== null) {
      const max = this.turnRate * dt;
      this.yaw += Math.max(-max, Math.min(max, angleDiff(this.yaw, want)));
    }
    if (m.forward !== null) {
      const f = forwardOf(this.yaw);
      this.pos.x += f.x * m.forward * dt;
      this.pos.z += f.z * m.forward * dt;
    } else {
      this.pos.x += m.walk.x * dt;
      this.pos.z += m.walk.z * dt;
    }
  }

  /** Ranged aim: unit direction from the aim point (aimPoint) to the hero's chest, unless the current attack has locked it. */
  aimAt(player: Vec3): void {
    if (this.mind.aimLocked) return;
    const from = this.aimPoint();
    const dx = player.x - from.x;
    const dy = player.y + AIM_CHEST - from.y;
    const dz = player.z - from.z;
    const l = Math.hypot(dx, dy, dz);
    const a = this.enemy.aim;
    if (l < 1e-4) return;
    a.x = dx / l;
    a.y = dy / l;
    a.z = dz / l;
  }

  syncCollider(): void {
    const solid = this.alive && this.stats.hover === 0 && !this.hurt.airborne && !this.hurt.down;
    this.node.position.set(this.pos.x, solid ? this.pos.y + this.height / 2 : PARK_Y, this.pos.z);
  }

  /** Dies: not hittable, collider parked, a flier drops to the floor; removed after CORPSE_FRAMES. */
  kill(): void {
    this.alive = false;
    this.hp = 0;
    this.deadFor = 0;
    this.body.drop();
    const v = this.enemy;
    v.state = "dead";
    v.move = null;
    v.tell = 0;
    v.guarding = false;
    this.syncCollider();
  }

  /** Back at its spawn point with full health (not used by the world: enemies do not respawn). */
  respawn(): void {
    this.pos.copyFrom(this.spawn);
    this.prevPos.copyFrom(this.spawn);
    this.alive = true;
    this.hp = this.hpMax;
    this.deadFor = -1;
    this.body.hover = this.stats.hover;
    this.body.reset();
    this.hurt.lastHitFrame = -1;
    this.syncCollider();
  }

  /** Frees the Havok body (clear / corpse removal). */
  dispose(): void {
    this.alive = false;
    this.collider.shape?.dispose();
    this.collider.dispose();
    this.node.dispose();
  }
}
