import { MeshBuilder, Vector3, type Mesh } from "@babylonjs/core";
import type { GameEvent } from "../combat/events";
import type { Settings } from "../core/settings";
import { centerOf } from "../sim/actors";
import type { World } from "../sim/world";
import { buildArena } from "./arena";
import { CameraRig } from "./cameraRig";
import type { LookName } from "./looks";
import { DummyRig } from "./rig/dummyRig";
import { HeroRig } from "./rig/heroRig";
import type { Stage } from "./stage";

/**
 * Draws the world. Holds every visual object and syncs it from sim state each render frame,
 * interpolating between the last two sim steps.
 */
export class View {
  readonly camera: CameraRig;
  private hero!: HeroRig;
  private dummies: DummyRig[] = [];
  private ambient: (t: number) => void = () => undefined;
  private lockRing!: Mesh;
  private softRing!: Mesh;
  private wasGrounded = true;
  private landT = 0;
  private time = 0;

  constructor(readonly stage: Stage, private readonly world: World, look: LookName, readonly settings: Settings) {
    this.camera = new CameraRig(stage.camera);
    this.setLook(look);
  }

  setLook(name: LookName): void {
    this.stage.applyLook(name); // disposes the previous look's meshes
    this.ambient = buildArena(this.stage);
    this.hero = new HeroRig(this.stage);
    this.dummies = this.world.targets.map((t) => new DummyRig(this.stage, t));
    this.lockRing = this.ring("lockRing", this.stage.look.accent, 1.2, 1.0, 0.11);
    this.softRing = this.ring("softRing", "#ffffff", 0.35, 0.8, 0.04);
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
  render(alpha: number, dt: number, look: { dx: number; dy: number }, events: readonly GameEvent[] = []): void {
    void events; // VFX and shake hook in here (phase 2)
    this.time += dt;
    const p = this.world.player;
    const pos = Vector3.Lerp(p.prevPos, p.pos, alpha);
    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (p.grounded && !this.wasGrounded) this.landT = 0.12;
    this.wasGrounded = p.grounded;
    this.landT = Math.max(0, this.landT - dt);
    // moving mostly sideways/backwards (strafing while locked on) keeps an upright stance
    const forwardness = speed > 0.1 ? (p.vel.x * Math.sin(p.yaw) + p.vel.z * Math.cos(p.yaw)) / speed : 1;
    const ground = p.motion === "run" ? (forwardness > 0.5 ? "run" : "strafe") : "idle";
    this.hero.setPose(this.landT > 0 ? "land" : p.motion === "jump" ? "jump" : p.motion === "fall" ? "fall" : ground, this.landT > 0 ? 0.05 : 0.14);
    this.hero.update(dt, this.time, pos, p.yaw, speed, !p.grounded);
    for (const d of this.dummies) d.update();

    const lock = this.world.lock;
    this.placeRing(this.lockRing, lock.target?.pos ?? null, this.time * 1.5);
    this.placeRing(this.softRing, lock.target ? null : lock.soft?.pos ?? null, 0);
    this.ambient(this.time);
    this.camera.update(dt, this.time, look, pos, lock.target ? centerOf(lock.target) : null);
  }

  private placeRing(ring: Mesh, at: Vector3 | null, spin: number): void {
    ring.setEnabled(at !== null);
    if (!at) return;
    ring.position.set(at.x, 0.04, at.z);
    ring.rotation.y = spin;
  }
}
