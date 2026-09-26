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
    const k = this.snap ? 1 : 1 - Math.exp(-14 * dt);
    const ky = this.snap ? 1 : 1 - Math.exp(-7 * dt); // softer vertical follow so jumps don't jolt the view
    this.pivot.x += (hero.x - this.pivot.x) * k;
    this.pivot.z += (hero.z - this.pivot.z) * k;
    // height above the floor under the hero (the field's terrain / a ruin top), not above world y = 0: on a
    // hill the air framing read him as metres up and dropped the orbit into his back
    const up = Math.max(0, hero.y - (this.ground?.floorAt(hero.x, hero.z, hero.y) ?? 0));
    this.lift = this.snap ? up : this.lift + (up - this.lift) * ky;
    this.pivot.y += (hero.y + 1.5 - up * AIR_LAG - this.pivot.y) * ky;
    this.aim.set(this.pivot.x, this.pivot.y + (hero.y + AIR_AIM - this.pivot.y) * AIR_AIM_K * Math.min(1, this.lift), this.pivot.z);
    if (lockTarget) Vector3.LerpToRef(this.aim, lockTarget, 0.35, this.wantLook);
    else this.wantLook.copyFrom(this.aim);
    Vector3.LerpToRef(this.lookAt, this.wantLook, this.snap ? 1 : 1 - Math.exp(-10 * dt), this.lookAt);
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
