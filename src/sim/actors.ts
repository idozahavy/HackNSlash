import { PhysicsBody, PhysicsMotionType, PhysicsShapeCapsule, TransformNode, Vector3, type Scene } from "@babylonjs/core";
import { VictimBody } from "../combat/reaction";
import { freshHurtView, type EnemyView, type HurtView } from "../combat/types";
import { BODY_LAYER } from "./wallSense";

/** Anything that can be targeted and hit. Positions are at the feet. */
export interface Target {
  readonly id: number;
  readonly kind: string;
  readonly pos: Vector3;
  /** Feet position at the start of the current step (render interpolation). */
  readonly prevPos: Vector3;
  /** Facing (radians, 0 = +z). */
  yaw: number;
  readonly radius: number;
  readonly height: number;
  alive: boolean;
  hp: number;
  hpMax: number;
  /** Hit reaction state, written by the sim, read by the view. */
  readonly hurt: HurtView;
  /** Present on enemies (not on training dummies): AI state for the view. */
  readonly enemy?: EnemyView;
  /** Reaction kinematics (knockback, launch, juggle hang, slam, knockdown), moves `pos` in place. */
  readonly body: VictimBody;
  /** Where it (re)spawns. */
  readonly spawn: Vector3;
  /** Frames until a broken target comes back (0 = not waiting). */
  respawnIn: number;
  /** Match the physics collider to the sim state (called once per step). */
  syncCollider(): void;
  /** Break: disappears, collider parked, respawn timer starts. */
  kill(respawnFrames: number): void;
  /** Back at the spawn point, full health, standing. */
  respawn(): void;
}

export function centerOf(t: Target): Vector3 {
  return t.pos.add(new Vector3(0, t.height * 0.55, 0));
}

export const DUMMY_HP = 300;
/** Collider parking depth while a target should not block (well under the floor slab). */
const PARK_Y = -20;

/**
 * Training dummy: 300 HP, reacts to every hit, breaks at 0 and respawns at its spawn point.
 *
 * Body approach: motion comes from the custom reaction kinematics (combat/reaction.ts) and the collider
 * is an ANIMATED (kinematic) Havok capsule teleported to the sim position every physics step. The hero's
 * character controller treats it as solid, so a standing dummy blocks him, while the dummy itself never
 * feels solver forces, so launches, juggle hangs and slams land on exact, repeatable heights. A character
 * controller per dummy was rejected: its collide-and-slide would fight the scripted juggle velocities,
 * and we would still need custom code for the hang. While airborne, knocked down or broken the collider
 * is parked under the floor: the hero passes under a juggled dummy and steps over a downed one (DMC),
 * and never ends up standing on a dummy's head. The world keeps bodies apart with a soft push instead.
 */
export class Dummy implements Target {
  readonly kind = "dummy";
  readonly radius = 0.5;
  readonly height = 1.8;
  alive = true;
  hp = DUMMY_HP;
  hpMax = DUMMY_HP;
  yaw = Math.PI;
  respawnIn = 0;
  readonly prevPos: Vector3;
  readonly spawn: Vector3;
  readonly hurt = freshHurtView();
  readonly body: VictimBody;
  private readonly node: TransformNode;
  private readonly collider: PhysicsBody;

  constructor(readonly id: number, readonly pos: Vector3, scene: Scene) {
    this.spawn = pos.clone();
    this.prevPos = pos.clone();
    this.body = new VictimBody(this.pos, this.hurt, this.radius);
    this.node = new TransformNode("dummyCol", scene);
    this.node.position.set(pos.x, pos.y + this.height / 2, pos.z);
    const collider = (this.collider = new PhysicsBody(this.node, PhysicsMotionType.ANIMATED, false, scene));
    const half = this.height / 2 - this.radius;
    collider.shape = new PhysicsShapeCapsule(new Vector3(0, -half, 0), new Vector3(0, half, 0), this.radius, scene);
    collider.shape.filterMembershipMask = BODY_LAYER; // world probes (wall kick, ledge, camera) skip it
    collider.disablePreStep = false; // the physics step teleports the body to `node` every step
    // ...and nothing reads the body back: syncCollider() writes `node` before every step, so the physics
    // step's read-back into it (Babylon syncs non-static bodies by default) was pure cost
    collider.disableSync = true;
  }

  syncCollider(): void {
    const solid = this.alive && !this.hurt.airborne && !this.hurt.down;
    this.node.position.set(this.pos.x, solid ? this.pos.y + this.height / 2 : PARK_Y, this.pos.z);
  }

  kill(respawnFrames: number): void {
    this.alive = false;
    this.hp = 0;
    this.respawnIn = respawnFrames;
    this.body.reset();
    this.syncCollider();
  }

  respawn(): void {
    this.pos.copyFrom(this.spawn);
    this.prevPos.copyFrom(this.spawn);
    this.alive = true;
    this.hp = this.hpMax;
    this.yaw = Math.PI;
    this.respawnIn = 0;
    this.body.reset();
    this.hurt.lastHitFrame = -1;
    this.syncCollider();
  }

  /** Frees the Havok body and shape (World.dispose). */
  dispose(): void {
    this.collider.shape?.dispose();
    this.collider.dispose();
    this.node.dispose();
  }
}
