import { Quaternion, Vector3, type AbstractMesh } from "@babylonjs/core";
import type { Ground } from "../sim/ground";

const UP = new Vector3(0, 1, 0);
const N = new Vector3();
const Q = new Quaternion();

/**
 * Lays a flat effect mesh on the floor under (x, z) (Opus pass, round 9: blob shadows, ground rings,
 * decals used to sit at world y = 0, so on the field they were buried in hills or floated over valleys).
 * `y` is where the effect's owner is (feet / impact point): the floor is looked up from just above it,
 * so a ring under a hero standing on a ruin wall lies on the wall top, not on the terrain inside it.
 * On sloped terrain the mesh tilts to the ground normal (`flat` is the mesh's own lying-flat rotation,
 * applied first). Returns the floor height used.
 */
/** Only the tilt part of layOnGround, for a mesh parented to a body that already stands on the floor. */
export function tiltToGround(m: AbstractMesh, ground: Ground, x: number, y: number, z: number, yaw: number): void {
  const floor = ground.floorAt(x, z, y + 0.3);
  if (Math.abs(floor - ground.terrainAt(x, z)) < 0.01) {
    ground.normalAt(x, z, N);
    Quaternion.FromUnitVectorsToRef(UP, N, Q);
  } else {
    Q.set(0, 0, 0, 1);
  }
  const rq = m.rotationQuaternion ?? (m.rotationQuaternion = new Quaternion());
  Q.multiplyToRef(Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, YAW), rq);
}
const YAW = new Quaternion();

export function layOnGround(m: AbstractMesh, ground: Ground, x: number, y: number, z: number, lift: number, flat: Quaternion | null = null): number {
  const floor = ground.floorAt(x, z, y + 0.3);
  m.position.set(x, floor + lift, z);
  const terrain = ground.terrainAt(x, z);
  if (Math.abs(floor - terrain) < 0.01) {
    ground.normalAt(x, z, N);
    Quaternion.FromUnitVectorsToRef(UP, N, Q);
  } else {
    Q.set(0, 0, 0, 1); // a ruin / tower top is level
  }
  const rq = m.rotationQuaternion ?? (m.rotationQuaternion = new Quaternion());
  if (flat) Q.multiplyToRef(flat, rq);
  else rq.copyFrom(Q);
  return floor;
}
