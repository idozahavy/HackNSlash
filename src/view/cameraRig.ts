import { Vector3, type UniversalCamera } from "@babylonjs/core";
import { angleDiff } from "../sim/player";

const PITCH_MIN = -0.25;
const PITCH_MAX = 1.1;

/**
 * Third-person orbit camera. The mouse (or right stick) orbits freely; while locked on,
 * the camera eases its yaw toward the target so both hero and target stay in frame.
 * Screen shake uses a trauma value (squared, decays) scaled by the player's shake setting.
 */
export class CameraRig {
  yaw = 0;
  pitch = 0.3;
  distance = 6.4;
  shakeScale = 1.5; // decision: 150% default, adjustable in settings
  private trauma = 0;
  private readonly pivot = new Vector3(0, 1.5, -6);
  private readonly lookAt = new Vector3(0, 1.5, 0);
  private snap = true;

  constructor(private readonly camera: UniversalCamera) {}

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Jump straight to the target framing next update (spawn, teleports, captures). */
  cut(): void {
    this.snap = true;
  }

  update(dt: number, t: number, look: { dx: number; dy: number }, hero: Vector3, lockTarget: Vector3 | null): void {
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
    this.pivot.y += (hero.y + 1.5 - this.pivot.y) * ky;
    const wantLook = lockTarget ? Vector3.Lerp(this.pivot, lockTarget, 0.35) : this.pivot.clone();
    Vector3.LerpToRef(this.lookAt, wantLook, this.snap ? 1 : 1 - Math.exp(-10 * dt), this.lookAt);
    this.snap = false;

    const cp = Math.cos(this.pitch);
    const back = new Vector3(Math.sin(this.yaw) * cp, -Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    // orbit the hero; the lock target only shifts where we aim, never how close we sit to the hero
    const pos = this.pivot.subtract(back.scale(this.distance));
    pos.y = Math.max(pos.y, 0.4);

    const tr = this.trauma * this.trauma * this.shakeScale;
    const n = (f: number, o: number) => Math.sin(t * f + o) * 0.6 + Math.sin(t * f * 2.3 + o * 1.7) * 0.4;
    const off = new Vector3(n(47, 1), n(53, 2), n(41, 3)).scale(0.3 * tr);
    this.camera.position.copyFrom(pos.add(off));
    this.camera.setTarget(this.lookAt.add(off.scale(0.5)));
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
  }
}
