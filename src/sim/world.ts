import { HavokPlugin, Vector3, type Scene } from "@babylonjs/core";
import type { GameEvent } from "../combat/events";
import type { ProjectileView } from "../combat/types";
import type { InputFrame } from "../input/actions";
import { Rng } from "../core/rng";
import { Dummy, type Target } from "./actors";
import { buildArenaColliders } from "./arenaColliders";
import { LockOn } from "./lockon";
import { Player } from "./player";

type HavokInstance = ConstructorParameters<typeof HavokPlugin>[1];

export const PLAYER_SPAWN = new Vector3(0, 0, -6);

/**
 * The simulation. Advances in fixed steps from one InputFrame; owns the player, targets,
 * lock-on and the Havok world. Knows nothing about rendering.
 */
export class World {
  frame = 0;
  readonly rng: Rng;
  readonly player: Player;
  readonly targets: Target[] = [];
  readonly lock = new LockOn();
  readonly projectiles: ProjectileView[] = [];
  private nextId = 1;
  private events: GameEvent[] = [];

  constructor(readonly scene: Scene, havok: HavokInstance, readonly seed: number) {
    this.rng = new Rng(seed);
    scene.enablePhysics(new Vector3(0, -30, 0), new HavokPlugin(false, havok));
    buildArenaColliders(scene);
    this.player = new Player(scene, PLAYER_SPAWN, 0);
    for (const [x, z] of [[0, 2], [-4, 5], [4, 5]] as const) this.targets.push(new Dummy(this.nextId++, new Vector3(x, 0, z), scene));
  }

  step(input: InputFrame, dt: number): void {
    const p = this.player;
    this.lock.step(input, p.pos, p.yaw, this.targets);
    p.step(input, dt, this.lock.target);
    this.scene.getPhysicsEngine()?._step(dt); // dynamic bodies (debris later) advance with the sim
    this.frame++;
  }

  emit(e: GameEvent): void {
    // Bounded so a paused render loop (headless tools) cannot grow the queue forever.
    if (this.events.length < 2000) this.events.push(e);
  }

  /** Events since the last drain. Called once per render; the list goes to view, audio and HUD. */
  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Plain-data view of the state for tools and tests. */
  snapshot() {
    const p = this.player;
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const v3 = (v: Vector3): [number, number, number] => [r(v.x), r(v.y), r(v.z)];
    return {
      frame: this.frame,
      player: { pos: v3(p.pos), vel: v3(p.vel), yaw: r(p.yaw), grounded: p.grounded, motion: p.motion },
      lock: this.lock.target?.id ?? null,
      soft: this.lock.soft?.id ?? null,
      targets: this.targets.map((t) => ({ id: t.id, kind: t.kind, pos: v3(t.pos), alive: t.alive })),
    };
  }
}
