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
 * Follow rates (1/s) of the orbit centre (playtest-2 #8). Across the view it trails the hero a little, so a
 * strafe or a turn reads as motion (~0.47 m at 7.5 m/s); along the view it keeps up, so running straight at
 * the camera or away from it barely changes his size on screen (one 14/s rate grew him 7-20 % at 7.5-18 m/s
 * toward the camera and sank his feet behind the HP bar).
 */
const FOLLOW_ACROSS = 14;
const FOLLOW_ALONG = 30;
/**
 * The view's aim eases at this rate (1/s), but only its lock-on shift across the floor and its height: the
 * orbit centre it aims at already trails the hero, and easing the aim a second time aimed the view up to
 * 2.8 m past him at speed.
 */
const AIM_EASE = 10;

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
  /** Smoothed hero height above the floor (m) for the air framing. */
  private lift = 0;
  private readonly wantLook = new Vector3();
  private readonly pos = new Vector3();
  private readonly off = new Vector3();
  private snap = true;
  /** Obstruction pull-in (field scene: terrain, ruin walls): eased distance, never past the raycast hit. */
  private obstructDist = 6.4;
  private readonly dir = new Vector3();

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

  update(dt: number, t: number, look: { dx: number; dy: number }, hero: Vector3, lockTarget: Vector3 | null): void {
    const wasSnap = this.snap;
    this.yaw += look.dx;
    this.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.pitch + look.dy));
    if (lockTarget) {
      const want = Math.atan2(lockTarget.x - hero.x, lockTarget.z - hero.z);
      this.yaw += angleDiff(this.yaw, want) * (1 - Math.exp(-3.5 * dt));
    }
    const k = this.snap ? 1 : 1 - Math.exp(-FOLLOW_ACROSS * dt);
    const ka = this.snap ? 1 : 1 - Math.exp(-FOLLOW_ALONG * dt);
    const ky = this.snap ? 1 : 1 - Math.exp(-7 * dt); // softer vertical follow so jumps don't jolt the view
    // the hero's offset from the orbit centre, split along the view (fx, fz) and across it
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const ex = hero.x - this.pivot.x, ez = hero.z - this.pivot.z;
    const along = ex * fx + ez * fz;
    this.pivot.x += (ex - along * fx) * k + along * fx * ka;
    this.pivot.z += (ez - along * fz) * k + along * fz * ka;
    // height above the floor under the hero (the field's terrain / a ruin top), not above world y = 0: on a
    // hill the air framing read him as metres up and dropped the orbit into his back
    const up = Math.max(0, hero.y - (this.ground?.floorAt(hero.x, hero.z, hero.y) ?? 0));
    this.lift = this.snap ? up : this.lift + (up - this.lift) * ky;
    this.pivot.y += (hero.y + 1.5 - up * AIR_LAG - this.pivot.y) * ky;
    this.aim.set(this.pivot.x, this.pivot.y + (hero.y + AIR_AIM - this.pivot.y) * AIR_AIM_K * Math.min(1, this.lift), this.pivot.z);
    if (lockTarget) Vector3.LerpToRef(this.aim, lockTarget, 0.35, this.wantLook);
    else this.wantLook.copyFrom(this.aim);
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
