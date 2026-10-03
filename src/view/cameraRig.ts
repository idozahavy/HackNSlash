import { Vector3, type Scene, type UniversalCamera } from "@babylonjs/core";
import type { Settings } from "../core/settings";
import { angleDiff } from "../sim/player";
import type { Ground } from "../sim/ground";
import { castRay } from "../sim/wallSense";

const PITCH_MIN = -0.25;
const PITCH_MAX = 1.1;
/**
 * Air framing (round 9 Opus pass: launchers read as a subtle rise because the orbit rose 1:1 with the hero).
 * The orbit centre rises only (1 - AIR_LAG) of the hero's height, the view aims at the hero himself, and the
 * camera eases back a little with height: a launch now climbs up the frame with the floor still in view.
 */
const AIR_LAG = 0.45;
const AIR_AIM = 1.3;
/** How far the aim moves from the lagging orbit centre up to the hero (1 = centred on him; less keeps him high in frame). */
const AIR_AIM_K = 0.65;
const AIR_PULL = 0.32;
const AIR_PULL_MAX = 1.6;
/**
 * Follow rates (1/s) of the orbit centre (playtest-2 #8): at a steady speed v it trails the hero by v / rate
 * at any refresh rate. Across the view it trails a little, so a strafe or a turn reads as motion (~0.47 m at
 * 7.5 m/s); along the view it keeps up, so running straight at the camera or away from it barely changes his
 * size on screen (one rate across and along grew him 7-20 % at 7.5-18 m/s toward the camera and sank his feet
 * behind the HP bar). 15.8 / 38.9 give the lags the earlier per-frame 14/s and 30/s gave at 60 Hz.
 */
const FOLLOW_ACROSS = 15.8;
const FOLLOW_ALONG = 38.9;
/**
 * The view's aim eases at this rate (1/s), but only its lock-on shift across the floor and its height: the
 * orbit centre it aims at already trails the hero, and easing the aim a second time aimed the view up to
 * 2.8 m past him at speed.
 */
const AIM_EASE = 10;

/**
 * Lock-on turn (review of decision #13). The yaw eases toward the target at `rate` (1/s; 3.5 before the 50 %
 * faster run, 5.25 keeps a strafe at 11.25 m/s framing the target 43-52 % across the screen), its turn speed
 * capped at `maxSpin` (rad/s, 630 deg/s: what a 180 deg switch peaked at with 3.5) and its change of speed at
 * `maxAccel` (rad/s^2: a switch eases in, no first-frame snap). The mouse's offset from it eases back at
 * `mouseBack` (1/s, the old 3.5), so looking around while locked is pulled back no harder than before.
 */
const LOCK_TURN = { rate: 5.25, maxSpin: 11, maxAccel: 110, mouseBack: 3.5 };

/**
 * Scenes whose camera pulls in when static geometry comes between it and the hero. Not the arena: its ring
 * wall is an invisible collider with open floor and sky beyond it, so the camera may sit outside it, and a
 * pull-in there would close in on the hero at the plaza's edge for nothing the player can see.
 */
export function usesObstructionRay(scene: "arena" | "field"): boolean {
  return scene === "field";
}

/**
 * Third-person orbit camera. The mouse (or right stick) orbits freely; while locked on,
 * the camera eases its yaw toward the target so both hero and target stay in frame.
 * Screen shake uses a trauma value (squared, decays) scaled by the player's shake setting
 * (decision: 150% default), with a little roll so heavy hits twist the frame.
 */
export class CameraRig {
  yaw = 0;
  pitch = 0.3;
  distance = 6.4;
  private trauma = 0;
  private fovKick = 0;
  private baseFov = 0;
  private readonly pivot = new Vector3(0, 1.5, -6);
  private readonly lookAt = new Vector3(0, 1.5, 0);
  /** Where the view aims before the lock-on shift: the orbit centre, raised toward the airborne hero. */
  private readonly aim = new Vector3();
  /** The lock-on shift of the aim across the floor (part way to the target), eased in and out. */
  private readonly lockShift = { x: 0, z: 0 };
  /** The hero's floor position at the last update (the follow takes his move since then as a straight line). */
  private readonly lastHero = { x: 0, z: 0 };
  /** Smoothed hero height above the floor (m) for the air framing. */
  private lift = 0;
  private readonly wantLook = new Vector3();
  private readonly pos = new Vector3();
  private readonly off = new Vector3();
  private snap = true;
  /** Obstruction pull-in (field scene: terrain, ruin walls): eased distance, never past the raycast hit. */
  private obstructDist = 6.4;
  private readonly dir = new Vector3();
  /** Lock-on turn (LOCK_TURN): the yaw it eases toward the target, its turn speed (rad/s), the mouse's offset. */
  private locked = false;
  private lockYaw = 0;
  private lockSpin = 0;
  private lockOff = 0;

  constructor(
    private readonly camera: UniversalCamera,
    private readonly settings: Pick<Settings, "shake">,
    private readonly scene: Scene | null = null,
    /** The floor under the camera (field terrain): it never dips below it, like the arena's y = 0.4 floor. */
    private readonly ground: Pick<Ground, "terrainAt" | "floorAt"> | null = null,
  ) {}

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** A quick zoom-in that eases back out (perfect guard). Scaled by the shake setting like the shake. */
  punch(amount: number): void {
    this.fovKick = Math.min(1, Math.max(this.fovKick, amount));
  }

  /** Current shake strength after the player's setting (0 = still). */
  get shake(): number {
    return this.trauma * this.trauma * this.settings.shake;
  }

  /** Jump straight to the target framing next update (spawn, teleports, captures). */
  cut(): void {
    this.snap = true;
  }

  /**
   * The orbit centre chases the hero on the floor, along the view (fx, fz) at FOLLOW_ALONG and across it at
   * FOLLOW_ACROSS. Exact for a hero moving in a straight line since the last update: per axis
   * pivot += e0 k + move (1 - k / (rate dt)), e0 = his offset from the centre at the last update, k = 1 - e^(-rate dt),
   * so a steady run trails by speed / rate whatever the refresh rate (a plain per-frame ease trailed by
   * less at 60 Hz than at 144 or 240 Hz).
   */
  private follow(dt: number, hero: Vector3): void {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const ex = this.lastHero.x - this.pivot.x, ez = this.lastHero.z - this.pivot.z;
    const mx = hero.x - this.lastHero.x, mz = hero.z - this.lastHero.z;
    const kc = -Math.expm1(-FOLLOW_ACROSS * dt), ka = -Math.expm1(-FOLLOW_ALONG * dt);
    const gc = 1 - kc / (FOLLOW_ACROSS * dt), ga = 1 - ka / (FOLLOW_ALONG * dt);
    const ea = ex * fx + ez * fz, ma = mx * fx + mz * fz; // along the view; the rest is across it
    this.pivot.x += (ex - ea * fx) * kc + ea * fx * ka + (mx - ma * fx) * gc + ma * fx * ga;
    this.pivot.z += (ez - ea * fz) * kc + ea * fz * ka + (mz - ma * fz) * gc + ma * fz * ga;
    this.lastHero.x = hero.x;
    this.lastHero.z = hero.z;
  }

  update(dt: number, t: number, look: { dx: number; dy: number }, hero: Vector3, lockTarget: Vector3 | null): void {
    const wasSnap = this.snap;
    this.yaw += look.dx;
    this.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.pitch + look.dy));
    let lockFacing = 1;
    if (lockTarget) {
      const want = Math.atan2(lockTarget.x - hero.x, lockTarget.z - hero.z);
      if (!this.locked) {
        this.locked = true;
        this.lockYaw = this.yaw;
        this.lockSpin = 0;
        this.lockOff = 0;
      }
      // the mouse's own offset from the lock yaw eases back at the old rate (decoupled from the turn below)
      this.lockOff = (this.lockOff + look.dx) * Math.exp(-LOCK_TURN.mouseBack * dt);
      // the turn toward the target: an ease at LOCK_TURN.rate, its speed and its change of speed capped
      const h = Math.min(dt, 0.1);
      const err = angleDiff(this.lockYaw, want);
      const wantSpin = Math.max(-LOCK_TURN.maxSpin, Math.min(LOCK_TURN.maxSpin, err * LOCK_TURN.rate));
      this.lockSpin += Math.max(-LOCK_TURN.maxAccel * h, Math.min(LOCK_TURN.maxAccel * h, wantSpin - this.lockSpin));
      const step = this.lockSpin * h;
      this.lockYaw += step * err > 0 && Math.abs(step) > Math.abs(err) ? err : step;
      this.yaw = this.lockYaw + this.lockOff;
      // the aim shifts toward the target only as far as the view faces it: a switch to a target behind swings round
      // the hero without the aim sliding across him
      lockFacing = Math.max(0, Math.cos(angleDiff(this.yaw, want)));
    } else {
      this.locked = false;
    }
    const ky = this.snap ? 1 : 1 - Math.exp(-7 * dt); // softer vertical follow so jumps don't jolt the view
    if (this.snap) {
      this.pivot.x = hero.x;
      this.pivot.z = hero.z;
      this.lastHero.x = hero.x;
      this.lastHero.z = hero.z;
    } else if (dt > 0) {
      this.follow(dt, hero);
    }
    // height above the floor under the hero (the field's terrain / a ruin top), not above world y = 0: on a
    // hill the air framing read him as metres up and dropped the orbit into his back
    const up = Math.max(0, hero.y - (this.ground?.floorAt(hero.x, hero.z, hero.y) ?? 0));
    this.lift = this.snap ? up : this.lift + (up - this.lift) * ky;
    this.pivot.y += (hero.y + 1.5 - up * AIR_LAG - this.pivot.y) * ky;
    this.aim.set(this.pivot.x, this.pivot.y + (hero.y + AIR_AIM - this.pivot.y) * AIR_AIM_K * Math.min(1, this.lift), this.pivot.z);
    if (lockTarget) {
      Vector3.LerpToRef(this.aim, lockTarget, 0.35 * lockFacing, this.wantLook);
      // the shift slides the aim down the view's pitch line, so the view tilts as it does unlocked and the hero's
      // feet stay at ~72 % of the screen (aiming at a ground target's centre sank them to ~81 %, onto the HP bar);
      // only a target above the aim (airborne) still raises it
      const along = (this.wantLook.x - this.aim.x) * Math.sin(this.yaw) + (this.wantLook.z - this.aim.z) * Math.cos(this.yaw);
      this.wantLook.y = this.aim.y - along * Math.tan(this.pitch) + 0.35 * lockFacing * Math.max(0, lockTarget.y - this.aim.y);
    } else {
      this.wantLook.copyFrom(this.aim);
    }
    // across the floor the view aims at the orbit centre itself plus the eased lock-on shift; its height eases
    const ke = this.snap ? 1 : 1 - Math.exp(-AIM_EASE * dt);
    this.lockShift.x += (this.wantLook.x - this.aim.x - this.lockShift.x) * ke;
    this.lockShift.z += (this.wantLook.z - this.aim.z - this.lockShift.z) * ke;
    this.lookAt.set(this.aim.x + this.lockShift.x, this.lookAt.y + (this.wantLook.y - this.lookAt.y) * ke, this.aim.z + this.lockShift.z);
    this.snap = false;

    // orbit the hero; the lock target only shifts where we aim, never how close we sit to the hero.
    // Obstruction pull-in (field scene: terrain, ruin walls): a raycast from the pivot toward the
    // wanted spot pulls the distance in smoothly instead of pushing the camera through what it hits.
    const cp = Math.cos(this.pitch);
    const full = this.distance + Math.min(AIR_PULL_MAX, this.lift * AIR_PULL);
    this.dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    if (wasSnap) this.obstructDist = full;
    if (this.scene) {
      const hit = castRay(this.scene, this.pivot, this.dir, full);
      const want = hit ? Math.max(1.2, hit.distance - 0.35) : full;
      this.obstructDist += (want - this.obstructDist) * (wasSnap ? 1 : 1 - Math.exp(-12 * dt));
    } else {
      this.obstructDist = full;
    }
    const d = Math.min(full, this.obstructDist);
    this.pos.set(this.pivot.x + this.dir.x * d, this.pivot.y + this.dir.y * d, this.pivot.z + this.dir.z * d);
    this.pos.y = Math.max(this.pos.y, (this.ground?.terrainAt(this.pos.x, this.pos.z) ?? 0) + 0.4);

    const tr = this.shake;
    const n = (f: number, o: number) => Math.sin(t * f + o) * 0.6 + Math.sin(t * f * 2.3 + o * 1.7) * 0.4;
    this.off.set(n(47, 1), n(53, 2), n(41, 3)).scaleInPlace(0.3 * tr);
    this.camera.position.copyFrom(this.pos).addInPlace(this.off);
    this.off.scaleInPlace(0.5).addInPlace(this.lookAt);
    this.camera.setTarget(this.off);
    const roll = n(37, 4) * 0.04 * tr;
    this.camera.upVector.set(Math.sin(roll), Math.cos(roll), 0);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    if (this.baseFov === 0) this.baseFov = this.camera.fov;
    this.fovKick = Math.max(0, this.fovKick - dt * 3);
    this.camera.fov = this.baseFov * (1 - this.fovKick * this.fovKick * 0.1 * Math.min(1, this.settings.shake));
  }
}
