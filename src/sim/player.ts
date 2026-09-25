import { CharacterSupportedState, PhysicsCharacterController, Vector3, type Scene } from "@babylonjs/core";
import { freshFighterView, type FighterView } from "../combat/types";
import type { InputFrame } from "../input/actions";
import type { Target } from "./actors";

/** Movement tuning. Snappy action-game values: high accel, strong gravity, short coyote/buffer windows. */
export const MOVE = {
  runSpeed: 7.5,
  groundAccel: 70,
  groundDecel: 90,
  airAccel: 24,
  jumpSpeed: 10.5,
  gravity: 30,
  turnRate: 16, // rad/s
  coyoteTime: 0.08,
  jumpBuffer: 0.12,
};

const HEIGHT = 1.8;
const RADIUS = 0.4;
const DOWN = new Vector3(0, -1, 0);
const GRAVITY_VEC = new Vector3(0, -MOVE.gravity, 0);

export type PlayerMotion = "idle" | "run" | "jump" | "fall";

/**
 * The hero's body: camera-relative movement and jumping on top of Havok's character controller
 * (which resolves collisions with the arena and dummies). Combat states arrive in phase 2.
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
  hp = 100;
  hpMax = 100;
  private coyote = 0;
  private jumpBuffer = 0;
  private readonly cc: PhysicsCharacterController;

  constructor(scene: Scene, spawn: Vector3, yaw = 0) {
    this.pos.copyFrom(spawn);
    this.prevPos.copyFrom(spawn);
    this.yaw = yaw;
    this.cc = new PhysicsCharacterController(spawn.add(new Vector3(0, HEIGHT / 2, 0)), { capsuleHeight: HEIGHT, capsuleRadius: RADIUS }, scene);
  }

  step(input: InputFrame, dt: number, lockTarget: Target | null): void {
    this.prevPos.copyFrom(this.pos);
    const support = this.cc.checkSupport(dt, DOWN);
    const wasGrounded = this.grounded;
    this.grounded = support.supportedState === CharacterSupportedState.SUPPORTED && this.vel.y <= 0.01;
    this.coyote = this.grounded ? MOVE.coyoteTime : Math.max(0, this.coyote - dt);
    this.jumpBuffer = input.pressed.jump ? MOVE.jumpBuffer : Math.max(0, this.jumpBuffer - dt);

    // camera-relative wish direction
    const cy = input.cameraYaw;
    const wishX = Math.cos(cy) * input.moveX + Math.sin(cy) * input.moveY;
    const wishZ = -Math.sin(cy) * input.moveX + Math.cos(cy) * input.moveY;
    const wishLen = Math.hypot(wishX, wishZ);

    // horizontal velocity approaches the wish velocity
    const accel = this.grounded ? (wishLen > 0.01 ? MOVE.groundAccel : MOVE.groundDecel) : MOVE.airAccel;
    const tx = wishX * MOVE.runSpeed;
    const tz = wishZ * MOVE.runSpeed;
    const dx = tx - this.vel.x;
    const dz = tz - this.vel.z;
    const dl = Math.hypot(dx, dz);
    const maxDelta = accel * dt;
    if (dl <= maxDelta) { this.vel.x = tx; this.vel.z = tz; }
    else { this.vel.x += (dx / dl) * maxDelta; this.vel.z += (dz / dl) * maxDelta; }

    // vertical
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.vel.y = MOVE.jumpSpeed;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
    } else if (this.grounded) {
      this.vel.y = 0;
    } else {
      this.vel.y -= MOVE.gravity * dt;
    }

    // facing: toward the lock target, otherwise toward where we're moving
    let wantYaw: number | null = null;
    if (lockTarget) wantYaw = Math.atan2(lockTarget.pos.x - this.pos.x, lockTarget.pos.z - this.pos.z);
    else if (wishLen > 0.1) wantYaw = Math.atan2(wishX, wishZ);
    if (wantYaw !== null) this.yaw += clampAngle(angleDiff(this.yaw, wantYaw), MOVE.turnRate * dt);

    this.cc.setVelocity(this.vel);
    this.cc.integrate(dt, support, GRAVITY_VEC);
    const p = this.cc.getPosition();
    this.pos.set(p.x, p.y - HEIGHT / 2, p.z);
    // the controller may have blocked us (wall, dummy): keep velocity consistent with what happened
    const actual = this.cc.getVelocity();
    this.vel.x = actual.x;
    this.vel.z = actual.z;
    if (this.grounded && !wasGrounded) this.vel.y = 0;

    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.motion = !this.grounded ? (this.vel.y > 0 ? "jump" : "fall") : speed > 0.5 ? "run" : "idle";
  }

  /** Teleport (spawn, debug). */
  place(pos: Vector3, yaw: number): void {
    this.pos.copyFrom(pos);
    this.prevPos.copyFrom(pos);
    this.yaw = yaw;
    this.vel.setAll(0);
    this.cc.setPosition(pos.add(new Vector3(0, HEIGHT / 2, 0)));
  }
}

export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function clampAngle(d: number, max: number): number {
  return Math.max(-max, Math.min(max, d));
}
