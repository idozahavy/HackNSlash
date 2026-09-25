import { PhysicsCharacterController, Vector3, type Scene } from "@babylonjs/core";
import { directionCommand } from "../combat/combo";
import type { GameEvent } from "../combat/events";
import { Fighter } from "../combat/fighter";
import { BLADE } from "../combat/movesets";
import { freshFighterView, PLAYER_ID, type FighterView, type GuardView, type MoveDef, type ProjectileKind } from "../combat/types";
import { angleDiff, flatDist, forwardOf, yawTo } from "../combat/vec";
import type { InputFrame } from "../input/actions";
import type { Target } from "./actors";

export { angleDiff };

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

const HEIGHT = 1.8;
const RADIUS = 0.4;
const DOWN = new Vector3(0, -1, 0);
const GRAVITY_VEC = new Vector3(0, -MOVE.gravity, 0);
const FEET = new Vector3();
/** Within this height above the floor (m) the hero counts as standing on it. */
const FLOOR_SNAP = 0.03;

export type PlayerMotion = "idle" | "run" | "jump" | "fall";

/** What the player's step needs from the world. */
export interface PlayerStepCtx {
  lock: Target | null;
  /** Everything hittable (the hero slips off their heads). */
  targets: readonly Target[];
  /** Aim target when unlocked: soft target, else the nearest enemy in front within the gap-closer range. */
  auto: Target | null;
  emit(e: GameEvent): void;
  spawn(kind: ProjectileKind, move: MoveDef, use: number): void;
}

/**
 * The hero's body: camera-relative movement and jumping on top of Havok's character controller
 * (which resolves collisions with the arena and dummies), driven by the combat Fighter while a move
 * runs (root motion, air hang, launcher follow, plunge, auto-aim facing).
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
  /** Guard state for the view / HUD (phase 3). */
  readonly guard: GuardView = { up: false, held: 0, lastPerfect: -1 };
  readonly fighter = new Fighter(BLADE, this.combat);
  hp = 100;
  hpMax = 100;
  /** Hitstop frames left: the body and its move stand still. */
  freeze = 0;
  private coyote = 0;
  private jumpBuffer = 0;
  /** Touched the floor at the end of the last step (the fighter hears about it next step). */
  private justLanded = false;
  private readonly cc: PhysicsCharacterController;

  constructor(scene: Scene, spawn: Vector3, yaw = 0) {
    this.pos.copyFrom(spawn);
    this.prevPos.copyFrom(spawn);
    this.yaw = yaw;
    this.grounded = spawn.y <= FLOOR_SNAP;
    this.cc = new PhysicsCharacterController(spawn.add(new Vector3(0, HEIGHT / 2, 0)), { capsuleHeight: HEIGHT, capsuleRadius: RADIUS }, scene);
  }

  step(input: InputFrame, dt: number, ctx: PlayerStepCtx): void {
    this.prevPos.copyFrom(this.pos);
    const f = this.fighter;

    // camera-relative wish direction
    const cy = input.cameraYaw;
    const wishX = Math.cos(cy) * input.moveX + Math.sin(cy) * input.moveY;
    const wishZ = -Math.sin(cy) * input.moveX + Math.cos(cy) * input.moveY;
    const wishLen = Math.hypot(wishX, wishZ);

    // command context for an attack press: lock direction or far gap-closer
    const lock = ctx.lock;
    const dir = lock ? directionCommand({ x: wishX, z: wishZ }, { x: lock.pos.x - this.pos.x, z: lock.pos.z - this.pos.z }) : null;
    const far = !lock && ctx.auto !== null && flatDist(this.pos, ctx.auto.pos) > BLADE.timing.farMin;

    if (this.freeze > 0) {
      this.freeze--;
      f.frozenStep({ attackPressed: input.pressed.attack, attackHeld: input.held.attack, dir, far });
      if (input.pressed.jump) this.jumpBuffer = MOVE.jumpBuffer;
      return;
    }

    const support = this.cc.checkSupport(dt, DOWN);
    const landed = this.justLanded;
    this.justLanded = false;
    this.coyote = this.grounded ? MOVE.coyoteTime : Math.max(0, this.coyote - dt);
    this.jumpBuffer = input.pressed.jump ? MOVE.jumpBuffer : Math.max(0, this.jumpBuffer - dt);

    f.step({ attackPressed: input.pressed.attack, attackHeld: input.held.attack, grounded: this.grounded, landed, dir, far });
    let jumped = false;
    for (const e of f.events) {
      switch (e.type) {
        case "moveStart":
          ctx.emit({ type: "moveStart", actor: PLAYER_ID, move: e.move.id });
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
        case "landHit":
          break;
      }
    }

    // jump: from neutral, the charge stance, or cancelling a move past its interrupt frame
    if (!jumped && this.jumpBuffer > 0 && this.coyote > 0 && f.canInterrupt()) {
      if (f.move || f.charging) f.interrupt();
      this.vel.y = MOVE.jumpSpeed;
      this.jumpBuffer = 0;
      jumped = true;
      ctx.emit({ type: "jump", actor: PLAYER_ID, pos: this.xyz() });
    }
    if (jumped) {
      this.grounded = false;
      this.coyote = 0;
    }
    const mo = f.motion(!this.grounded);

    // facing: attacks snap to the lock / auto target (or the stick) on their first frame, then track
    const aim = lock ?? ctx.auto;
    if (mo.rooted) {
      if (mo.snap) {
        if (aim) this.yaw = yawTo(this.pos, aim.pos);
        else if (wishLen > 0.1) this.yaw = Math.atan2(wishX, wishZ);
      } else if (mo.track && aim) {
        this.yaw += clampAngle(angleDiff(this.yaw, yawTo(this.pos, aim.pos)), MOVE.trackRate * dt);
      }
    } else {
      let wantYaw: number | null = null;
      if (lock) wantYaw = yawTo(this.pos, lock.pos);
      else if (wishLen > 0.1) wantYaw = Math.atan2(wishX, wishZ);
      if (wantYaw !== null) this.yaw += clampAngle(angleDiff(this.yaw, wantYaw), MOVE.turnRate * dt);
    }

    // horizontal: root motion inside a move, otherwise the wish velocity
    if (mo.rooted) {
      if (mo.forward !== null) {
        const fw = forwardOf(this.yaw);
        this.vel.x = fw.x * mo.forward;
        this.vel.z = fw.z * mo.forward;
      } else {
        brake(this.vel, (this.grounded ? MOVE.moveBrake : MOVE.airBrake) * dt);
      }
    } else {
      const accel = this.grounded ? (wishLen > 0.01 ? MOVE.groundAccel : MOVE.groundDecel) : MOVE.airAccel;
      const speed = MOVE.runSpeed * mo.moveScale;
      const dx = wishX * speed - this.vel.x;
      const dz = wishZ * speed - this.vel.z;
      const dl = Math.hypot(dx, dz);
      const maxDelta = accel * dt;
      if (dl <= maxDelta) { this.vel.x += dx; this.vel.z += dz; }
      else { this.vel.x += (dx / dl) * maxDelta; this.vel.z += (dz / dl) * maxDelta; }
    }

    // vertical
    if (jumped) {
      // velocity already set by the jump / launcher follow
    } else if (mo.up !== null) {
      this.vel.y = mo.up;
    } else if (this.grounded) {
      this.vel.y = 0;
    } else {
      this.vel.y -= MOVE.gravity * mo.gravity * dt;
    }

    const prevY = this.pos.y;
    this.cc.setVelocity(this.vel);
    this.cc.integrate(dt, support, GRAVITY_VEC);
    const p = this.cc.getPosition();
    let y = p.y - HEIGHT / 2;
    // the controller may have blocked us (wall, dummy): keep velocity consistent with what happened
    const actual = this.cc.getVelocity();
    this.vel.x = actual.x;
    this.vel.z = actual.z;

    // Floor contact is ours, not the controller's: its casts stop a fall up to one step (and its
    // support check up to 0.15 m) above the floor, which left the hero hovering after landings.
    // The arena floor is flat at y = 0, so a fall that would reach it this step lands exactly on it.
    const onFloor = this.vel.y <= 0 && y <= Math.max(FLOOR_SNAP, -this.vel.y * dt);
    if (onFloor && y !== 0) {
      y = 0;
      FEET.set(p.x, HEIGHT / 2, p.z);
      this.cc.setPosition(FEET);
    }
    this.pos.set(p.x, y, p.z);
    if (onFloor && !this.grounded && !jumped) {
      this.justLanded = true;
      ctx.emit({ type: "land", actor: PLAYER_ID, pos: this.xyz(), hard: f.move?.landHit !== undefined || -this.vel.y > MOVE.hardLand });
    }
    if (onFloor) this.vel.y = 0;
    else if (this.vel.y < -1 && prevY - y < -this.vel.y * dt * 0.5) this.slideOff(ctx.targets);
    this.grounded = onFloor;

    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.motion = !this.grounded ? (this.vel.y > 0 ? "jump" : "fall") : speed > 0.5 ? "run" : "idle";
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

  /** Teleport (spawn, debug). */
  place(pos: Vector3, yaw: number): void {
    this.pos.copyFrom(pos);
    this.prevPos.copyFrom(pos);
    this.yaw = yaw;
    this.vel.setAll(0);
    this.grounded = pos.y <= FLOOR_SNAP;
    this.justLanded = false;
    this.cc.setPosition(pos.add(new Vector3(0, HEIGHT / 2, 0)));
  }

  private xyz(): { x: number; y: number; z: number } {
    return { x: this.pos.x, y: this.pos.y, z: this.pos.z };
  }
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
