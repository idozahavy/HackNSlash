import { Quaternion, Vector3 } from "@babylonjs/core";

/**
 * Procedural poses for the primitive rig. Limbs are aimed with a direction in their parent's
 * space (rest = straight down) plus an optional roll around the limb; the sword continues the
 * arm line, so aiming the right arm aims the blade. Other joints use Euler degrees [x, y, z]:
 * torso x+ leans forward, y+ twists right; knee x+ bends the shin back; elbow x- bends forward.
 */
export const JOINTS = ["torso", "head", "shR", "elR", "shL", "elL", "hipR", "knR", "hipL", "knL"] as const;
export type Joint = (typeof JOINTS)[number];

type Aim = { d: [number, number, number]; r?: number };
type Euler = [number, number?, number?];
export type PoseDef = Partial<Record<Joint, Aim | Euler>> & { crouch?: number };
export type PoseQuats = Record<Joint, Quaternion> & { crouch: number };

const DEG = Math.PI / 180;
const DOWN = new Vector3(0, -1, 0);

export function aimQuat(d: [number, number, number], rollDeg = 0): Quaternion {
  const dir = new Vector3(...d).normalize();
  const q = new Quaternion();
  Quaternion.FromUnitVectorsToRef(DOWN, dir, q);
  if (rollDeg) q.multiplyInPlace(Quaternion.RotationAxis(DOWN, rollDeg * DEG));
  return q;
}

export function eulerQuat(e: Euler): Quaternion {
  return Quaternion.RotationYawPitchRoll((e[1] ?? 0) * DEG, e[0] * DEG, (e[2] ?? 0) * DEG);
}

export const POSES = {
  idle: { torso: [8, -25, 0], head: [0, 20, 0], shR: { d: [0.8, -0.55, 0.2], r: -20 }, elR: [-30], shL: { d: [-0.3, -1, 0.1] }, elL: [-25], hipR: { d: [0.12, -1, 0.15] }, knR: [25], hipL: { d: [-0.12, -1, -0.12] }, knL: [15], crouch: 0.05 },
  run: { torso: [22, 0, 0], head: [-12, 0, 0], shR: { d: [0.4, -0.3, -0.85] }, elR: [-20], shL: { d: [-0.4, -0.7, -0.4] }, elL: [-60], crouch: 0.08 },
  jump: { torso: [8, 0, 0], head: [-5, 0, 0], shR: { d: [0.35, -0.45, 0.55], r: -20 }, elR: [-55], shL: { d: [-0.4, -0.5, 0.35] }, elL: [-70], hipR: { d: [0.1, -0.6, 0.7] }, knR: [95], hipL: { d: [-0.1, -1, -0.1] }, knL: [30], crouch: 0 },
  strafe: { torso: [6, -15, 0], head: [0, 12, 0], shR: { d: [0.75, -0.55, 0.3], r: -20 }, elR: [-35], shL: { d: [-0.35, -0.9, 0.2] }, elL: [-35], crouch: 0.1 },
  fall: { torso: [10, 0, 0], head: [-5, 0, 0], shR: { d: [0.8, 0.2, -0.3] }, elR: [-20], shL: { d: [-0.8, 0.25, -0.1] }, elL: [-20], hipR: { d: [0.12, -0.9, 0.35] }, knR: [50], hipL: { d: [-0.12, -1, -0.2] }, knL: [35], crouch: 0 },
  land: { torso: [30, 0, 0], head: [-20, 0, 0], shR: { d: [0.6, -0.6, 0.3] }, elR: [-30], shL: { d: [-0.6, -0.6, 0.2] }, elL: [-30], hipR: { d: [0.2, -0.7, 0.6] }, knR: [90], hipL: { d: [-0.2, -0.8, 0.3] }, knL: [80], crouch: 0.45 },
} satisfies Record<string, PoseDef>;

export type PoseName = keyof typeof POSES;

export function toQuats(p: PoseDef): PoseQuats {
  const out = { crouch: p.crouch ?? 0 } as PoseQuats;
  for (const j of JOINTS) {
    const v = p[j];
    out[j] = !v ? Quaternion.Identity() : Array.isArray(v) ? eulerQuat(v) : aimQuat(v.d, v.r ?? 0);
  }
  return out;
}

export const POSE_QUATS = Object.fromEntries(Object.entries(POSES).map(([k, v]) => [k, toQuats(v)])) as Record<PoseName, PoseQuats>;

export function clonePose(p: PoseQuats): PoseQuats {
  const out = { crouch: p.crouch } as PoseQuats;
  for (const j of JOINTS) out[j] = p[j].clone();
  return out;
}
