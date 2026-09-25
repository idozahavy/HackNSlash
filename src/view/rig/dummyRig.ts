import { MeshBuilder, TransformNode, type AbstractMesh } from "@babylonjs/core";
import type { Target } from "../../sim/actors";
import type { Stage } from "../stage";

/** Straw training dummy on a post, with a painted target on the chest. */
export class DummyRig {
  readonly root: TransformNode;

  constructor(stage: Stage, readonly target: Target) {
    const { scene, look } = stage;
    const root = (this.root = new TransformNode("dummy", scene));
    root.parent = stage.root;
    const wood = stage.mat("dummyWood", "#6b4a34"), straw = stage.mat("dummyStraw", "#c9a86a"), sash = stage.mat("dummySash", look.accent);
    const add = <T extends AbstractMesh>(m: T, mat: typeof wood, pos: [number, number, number]): T => {
      m.parent = root;
      m.material = mat;
      m.position.set(...pos);
      m.isPickable = false;
      stage.caster(m);
      stage.outline(m);
      return m;
    };
    add(MeshBuilder.CreateCylinder("post", { diameter: 0.14, height: 1.9, tessellation: 10 }, scene), wood, [0, 0.95, 0]);
    add(MeshBuilder.CreateCylinder("base", { diameterTop: 0.5, diameterBottom: 0.7, height: 0.14, tessellation: 16 }, scene), wood, [0, 0.07, 0]);
    add(MeshBuilder.CreateCapsule("body", { height: 0.9, radius: 0.3, tessellation: 12 }, scene), straw, [0, 1.15, 0]).scaling.z = 0.75;
    add(MeshBuilder.CreateCylinder("arms", { diameter: 0.12, height: 1.2, tessellation: 8 }, scene), wood, [0, 1.38, 0]).rotation.z = Math.PI / 2;
    add(MeshBuilder.CreateSphere("head", { diameter: 0.34, segments: 10 }, scene), straw, [0, 1.78, 0]);
    add(MeshBuilder.CreateTorus("sash", { diameter: 0.5, thickness: 0.06, tessellation: 18 }, scene), sash, [0, 0.95, 0]).scaling.z = 0.75;
    const bull = add(MeshBuilder.CreateDisc("target", { radius: 0.13, tessellation: 20 }, scene), stage.emissive("dummyBull", look.accent, 0.8), [0, 1.2, -0.23]);
    bull.rotation.y = 0;
  }

  update(): void {
    this.root.position.copyFrom(this.target.pos);
    this.root.setEnabled(this.target.alive);
  }
}
