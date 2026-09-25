import { MeshBuilder, PhysicsAggregate, PhysicsShapeType, TransformNode, Vector3, type Scene } from "@babylonjs/core";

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
  new PhysicsAggregate(floor, PhysicsShapeType.BOX, { mass: 0, friction: 0.8 }, scene);
  const segments = 32;
  const segLen = (2 * Math.PI * (ARENA_RADIUS + 0.5)) / segments + 0.2;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const wall = MeshBuilder.CreateBox("wallCol", { width: segLen, height: 6, depth: 1 }, scene);
    wall.position = new Vector3(Math.sin(a) * (ARENA_RADIUS + 0.5), 3, Math.cos(a) * (ARENA_RADIUS + 0.5));
    wall.rotation.y = a;
    prep(wall, root);
    new PhysicsAggregate(wall, PhysicsShapeType.BOX, { mass: 0, friction: 0 }, scene);
  }
  return root;
}

function prep(mesh: ReturnType<typeof MeshBuilder.CreateBox>, root: TransformNode): void {
  mesh.parent = root;
  mesh.isVisible = false;
  mesh.isPickable = false;
}
