import { Vector3, type Scene } from "@babylonjs/core";

export interface RayHit {
  point: Vector3;
  normal: Vector3;
  distance: number;
}

const to = new Vector3();

/**
 * A physics raycast against the static Havok world (terrain, ruin walls, arena walls). Used for wall
 * kick-jump and ledge-grab detection (src/sim/player.ts) and the camera's obstruction pull-in
 * (src/view/cameraRig.ts). Returns null off the physics world (headless tests without physics enabled)
 * or on a miss.
 */
export function castRay(scene: Scene, from: Vector3, dir: Vector3, maxDist: number): RayHit | null {
  const engine = scene.getPhysicsEngine();
  if (!engine) return null;
  to.set(from.x + dir.x * maxDist, from.y + dir.y * maxDist, from.z + dir.z * maxDist);
  const result = engine.raycast(from, to);
  if (!result.hasHit) return null;
  return { point: result.hitPointWorld.clone(), normal: result.hitNormalWorld.clone(), distance: result.hitDistance };
}
