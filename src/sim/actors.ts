import { MeshBuilder, PhysicsAggregate, PhysicsShapeType, Vector3, type Mesh, type Scene } from "@babylonjs/core";

/** Anything that can be targeted and hit. Positions are at the feet. */
export interface Target {
  readonly id: number;
  readonly kind: string;
  readonly pos: Vector3;
  readonly radius: number;
  readonly height: number;
  alive: boolean;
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
  private readonly collider: Mesh;

  constructor(readonly id: number, readonly pos: Vector3, scene: Scene) {
    this.collider = MeshBuilder.CreateCapsule("dummyCol", { height: this.height, radius: this.radius }, scene);
    this.collider.position = pos.add(new Vector3(0, this.height / 2, 0));
    this.collider.isVisible = false;
    this.collider.isPickable = false;
    new PhysicsAggregate(this.collider, PhysicsShapeType.CAPSULE, { mass: 0 }, scene);
  }
}
