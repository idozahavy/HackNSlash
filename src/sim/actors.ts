import { MeshBuilder, PhysicsAggregate, PhysicsShapeType, Vector3, type Mesh, type Scene } from "@babylonjs/core";
import { freshHurtView, type HurtView } from "../combat/types";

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
}

export function centerOf(t: Target): Vector3 {
  return t.pos.add(new Vector3(0, t.height * 0.55, 0));
}

/** Training dummy: a static target with a solid collider. Combat reactions come in phase 2. */
export class Dummy implements Target {
  readonly kind = "dummy";
  readonly radius = 0.5;
  readonly height = 1.8;
  alive = true;
  hp = 1;
  hpMax = 1;
  yaw = Math.PI;
  readonly prevPos: Vector3;
  readonly hurt = freshHurtView();
  private readonly collider: Mesh;

  constructor(readonly id: number, readonly pos: Vector3, scene: Scene) {
    this.prevPos = pos.clone();
    this.collider = MeshBuilder.CreateCapsule("dummyCol", { height: this.height, radius: this.radius }, scene);
    this.collider.position = pos.add(new Vector3(0, this.height / 2, 0));
    this.collider.isVisible = false;
    this.collider.isPickable = false;
    new PhysicsAggregate(this.collider, PhysicsShapeType.CAPSULE, { mass: 0 }, scene);
  }
}
