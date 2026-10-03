import { PhysicsRaycastResult, Vector3, type IRaycastQuery, type PhysicsEngineV2, type Scene } from "@babylonjs/core";

export interface RayHit {
  readonly point: Vector3;
  readonly normal: Vector3;
  distance: number;
}

/**
 * Collision filter layers. Static level geometry (terrain, walls, arena ring) keeps Havok's default
 * membership; the training dummies' and enemies' ANIMATED capsules move to BODY_LAYER so world probes can
 * skip them (a wall kick off an imp's back, or the camera zooming in whenever an enemy walks behind the
 * hero, were both bugs). The hero's character controller still collides with every layer. BODY_LAYER capsules
 * do not collide with each other (filterCollideMask = ~BODY_LAYER): animated bodies cannot push one another;
 * the static world's colliders ignore them too (arenaColliders.ts ignoreBodies), so they pair with nothing
 * and only the hero's controller queries meet them.
 */
export const BODY_LAYER = 2;
const STATIC_ONLY: IRaycastQuery = { collideWith: ~BODY_LAYER };

const to = new Vector3();
const result = new PhysicsRaycastResult();
const hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0 };

/**
 * A physics raycast against the static Havok world only (terrain, ruin walls, arena walls; never a
 * dummy or enemy capsule). Used for wall kick-jump and ledge-grab detection (src/sim/player.ts) and the
 * camera's obstruction pull-in (src/view/cameraRig.ts). Returns null off the physics world (headless
 * tests without physics enabled) or on a miss. The returned hit is a shared scratch object, valid until
 * the next call: copy what you keep.
 */
export function castRay(scene: Scene, from: Vector3, dir: Vector3, maxDist: number): RayHit | null {
  // the world always enables the v2 (Havok) engine; raycastToRef reuses one result object per call
  const engine = scene.getPhysicsEngine() as PhysicsEngineV2 | null;
  if (!engine) return null;
  to.set(from.x + dir.x * maxDist, from.y + dir.y * maxDist, from.z + dir.z * maxDist);
  engine.raycastToRef(from, to, result, STATIC_ONLY);
  if (!result.hasHit) return null;
  hit.point.copyFrom(result.hitPointWorld);
  hit.normal.copyFrom(result.hitNormalWorld);
  hit.distance = result.hitDistance;
  return hit;
}
