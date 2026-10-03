import { MeshBuilder, PhysicsAggregate, PhysicsShapeType, TransformNode, Vector3, type Scene } from "@babylonjs/core";
import { BODY_LAYER } from "./wallSense";

/** Radius of the walkable plaza. Visuals (view/arena.ts) are built around it. */
export const ARENA_RADIUS = 15;

/**
 * Invisible static collision for the plaza: a floor slab and a ring of wall segments
 * so nothing can leave the arena. Owned by the sim, never rendered.
 */
export function buildArenaColliders(scene: Scene): TransformNode {
  const root = new TransformNode("arenaColliders", scene);
  const floor = MeshBuilder.CreateBox("floorCol", { width: 60, height: 1, depth: 60 }, scene);
  floor.position.y = -0.5;
  prep(floor, root);
  ignoreBodies(new PhysicsAggregate(floor, PhysicsShapeType.BOX, { mass: 0, friction: 0.8 }, scene));
  const segments = 32;
  const segLen = (2 * Math.PI * (ARENA_RADIUS + 0.5)) / segments + 0.2;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const wall = MeshBuilder.CreateBox("wallCol", { width: segLen, height: 6, depth: 1 }, scene);
    wall.position = new Vector3(Math.sin(a) * (ARENA_RADIUS + 0.5), 3, Math.cos(a) * (ARENA_RADIUS + 0.5));
    wall.rotation.y = a;
    prep(wall, root);
    ignoreBodies(new PhysicsAggregate(wall, PhysicsShapeType.BOX, { mass: 0, friction: 0 }, scene));
  }
  return root;
}

/**
 * Static world colliders never pair with the BODY_LAYER capsules (enemies, dummies): an animated capsule
 * resting on the floor or touching a wall gets no response anyway, so Havok's narrowphase over those pairs
 * was pure cost (sim/wallSense.ts BODY_LAYER). The hero's controller and world probes are unaffected.
 */
export function ignoreBodies(agg: PhysicsAggregate): PhysicsAggregate {
  agg.shape.filterCollideMask = ~BODY_LAYER;
  return agg;
}

function prep(mesh: ReturnType<typeof MeshBuilder.CreateBox>, root: TransformNode): void {
  mesh.parent = root;
  mesh.isVisible = false;
  mesh.isPickable = false;
}
