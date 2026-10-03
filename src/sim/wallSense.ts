import { PhysicsRaycastResult, Vector3, type IRaycastQuery, type PhysicsEngineV2, type Scene } from "@babylonjs/core";

export interface RayHit {
  readonly point: Vector3;
  readonly normal: Vector3;
  distance: number;
}

/**
 * Collision filter layers. Static level geometry (terrain, walls, arena ring) keeps Havok's default
 * membership; every character capsule moves out of it so world probes can skip it: the training dummies'
 * and enemies' ANIMATED capsules go to BODY_LAYER (a wall kick off an imp's back, or the camera zooming in
 * whenever an enemy walks behind the hero, were both bugs) and the hero's own character-controller capsule
 * to HERO_LAYER (the camera ray, which starts behind him while he runs at the camera, hit his back and pulled
 * the camera into his face: playtest-2 #8). The hero's controller still collides with every layer.
 * The static world's colliders do not collide with BODY_LAYER (filterCollideMask = ~BODY_LAYER, arenaColliders.ts
 * ignoreBodies): an animated capsule gets no response from the floor anyway, and Havok built a manifold for every
 * capsule-floor pair of a crowd (perf PERF-014). The hero has his own layer so that filter still collides with
 * him. (Filtering the capsule-capsule pairs as well, PERF-013, changed the simulation and was reverted.)
 */
export const BODY_LAYER = 2;
/** The hero's character-controller capsule (separate from BODY_LAYER: the static world collides with it). */
export const HERO_LAYER = 4;
const STATIC_ONLY: IRaycastQuery = { collideWith: ~(BODY_LAYER | HERO_LAYER) };

const to = new Vector3();
const result = new PhysicsRaycastResult();
const hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0 };

/**
 * A physics raycast against the static Havok world only (terrain, ruin walls, arena walls; never a
 * dummy's, enemy's or the hero's capsule). Used for wall kick-jump and ledge-grab detection (src/sim/player.ts) and the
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
