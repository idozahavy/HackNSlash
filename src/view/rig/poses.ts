import { Quaternion, Vector3 } from "@babylonjs/core";

/**
 * Procedural poses for the primitive rig. Limbs are aimed with a direction in their parent's
 * space (rest = straight down) plus an optional roll around the limb; the sword continues the
 * forearm line, so aiming the right arm aims the blade. Other joints use Euler degrees [x, y, z]:
 * torso x+ leans forward, y+ twists right; knee x+ bends the shin back; elbow x- bends forward;
 * wrist x- tips the blade forward off the forearm line.
 */
export const JOINTS = ["torso", "head", "shR", "elR", "wrR", "shL", "elL", "hipR", "knR", "hipL", "knL"] as const;
export type Joint = (typeof JOINTS)[number];

/**
 * Whole-body channels. crouch: hip drop (0..1). spin: degrees around vertical, + turns right.
 * tip: whole-body pitch in degrees, + dives forward. fwd: hip shift forward (m).
 * grip: 0..1, how much the left hand moves onto the hilt (two-handed swings).
 */
export const SCALARS = ["crouch", "spin", "tip", "fwd", "grip"] as const;
export type Scalar = (typeof SCALARS)[number];

export type V3 = [number, number, number];
/** d: limb direction. r: extra roll (deg). e: edge hint, the blade's cutting edge (local +x) turns toward it. */
export type Aim = { d: V3; r?: number; e?: V3 };
type Euler = [number, number?, number?];
export type PoseDef = Partial<Record<Joint, Aim | Euler>> & Partial<Record<Scalar, number>>;
export type PoseQuats = Record<Joint, Quaternion> & Record<Scalar, number>;

const DEG = Math.PI / 180;
const DOWN = new Vector3(0, -1, 0);
const tv = new Vector3();
const tx = new Vector3();
const te = new Vector3();
const tq = new Quaternion();

/** Rotation taking "straight down" to `d`, rolled so the local +x (blade edge) faces `edge` when given. */
export function aimQuatToRef(d: V3, rollDeg: number, edge: V3 | undefined, out: Quaternion): Quaternion {
  tv.set(d[0], d[1], d[2]).normalize();
  Quaternion.FromUnitVectorsToRef(DOWN, tv, out);
  let roll = rollDeg * DEG;
  if (edge) {
    // project the edge hint onto the plane across the limb, then measure how far local +x must turn to meet it
    te.set(edge[0], edge[1], edge[2]);
    te.subtractInPlace(tv.scale(Vector3.Dot(te, tv)));
    if (te.lengthSquared() > 1e-6) {
      te.normalize();
      Vector3.Right().rotateByQuaternionToRef(out, tx);
      roll += Math.atan2(Vector3.Dot(Vector3.Cross(tx, te), tv), Vector3.Dot(tx, te));
    }
  }
  if (roll) out.multiplyInPlace(Quaternion.RotationAxisToRef(DOWN, roll, tq));
  return out;
}

export function aimQuat(d: V3, rollDeg = 0, edge?: V3): Quaternion {
  return aimQuatToRef(d, rollDeg, edge, new Quaternion());
}

export function eulerQuat(e: Euler): Quaternion {
  return Quaternion.RotationYawPitchRoll((e[1] ?? 0) * DEG, e[0] * DEG, (e[2] ?? 0) * DEG);
}

export function eulerQuatToRef(x: number, y: number, z: number, out: Quaternion): Quaternion {
  return Quaternion.RotationYawPitchRollToRef(y * DEG, x * DEG, z * DEG, out);
}

export const POSES = {
  idle: { torso: [8, -25, 0], head: [0, 20, 0], shR: { d: [0.8, -0.55, 0.2], r: -20 }, elR: [-30], shL: { d: [-0.3, -1, 0.1] }, elL: [-25], hipR: { d: [0.12, -1, 0.15] }, knR: [25], hipL: { d: [-0.12, -1, -0.12] }, knL: [15], crouch: 0.05 },
  run: { torso: [22, 0, 0], head: [-12, 0, 0], shR: { d: [0.4, -0.3, -0.85] }, elR: [-20], shL: { d: [-0.4, -0.7, -0.4] }, elL: [-60], crouch: 0.08 },
  jump: { torso: [8, 0, 0], head: [-5, 0, 0], shR: { d: [0.35, -0.45, 0.55], r: -20 }, elR: [-55], shL: { d: [-0.4, -0.5, 0.35] }, elL: [-70], hipR: { d: [0.1, -0.6, 0.7] }, knR: [95], hipL: { d: [-0.1, -1, -0.1] }, knL: [30], crouch: 0 },
  strafe: { torso: [6, -15, 0], head: [0, 12, 0], shR: { d: [0.75, -0.55, 0.3], r: -20 }, elR: [-35], shL: { d: [-0.35, -0.9, 0.2] }, elL: [-35], crouch: 0.1 },
  fall: { torso: [10, 0, 0], head: [-5, 0, 0], shR: { d: [0.8, 0.2, -0.3] }, elR: [-20], shL: { d: [-0.8, 0.25, -0.1] }, elL: [-20], hipR: { d: [0.12, -0.9, 0.35] }, knR: [50], hipL: { d: [-0.12, -1, -0.2] }, knL: [35], crouch: 0 },
  land: { torso: [30, 0, 0], head: [-20, 0, 0], shR: { d: [0.6, -0.6, 0.3] }, elR: [-30], shL: { d: [-0.6, -0.6, 0.2] }, elL: [-30], hipR: { d: [0.2, -0.7, 0.6] }, knR: [90], hipL: { d: [-0.2, -0.8, 0.3] }, knL: [80], crouch: 0.45 },
  // air jump: a tight tuck (knees to the chest, arms in) the flip layer spins the whole body around
  airJump: { torso: [30, 0, 0], head: [-10, 0, 0], shR: { d: [0.3, -0.6, 0.7], r: -20 }, elR: [-80], shL: { d: [-0.3, -0.6, 0.7] }, elL: [-90], hipR: { d: [0.12, -0.2, 1] }, knR: [140], hipL: { d: [-0.12, -0.25, 1] }, knL: [140], crouch: 0 },
  // glide (KH, wingsuit): body leaned ~40 degrees into the flight, arms swept back and out like wings,
  // legs trailing together (the sword is stowed on the back meanwhile)
  glide: { torso: [4, 0, 0], head: [-38, 0, 0], shR: { d: [0.66, -0.5, -0.56], r: -10 }, elR: [-4], shL: { d: [-0.66, -0.5, -0.56] }, elL: [-4], hipR: { d: [0.05, -1, -0.22] }, knR: [10], hipL: { d: [-0.05, -1, -0.26] }, knL: [16], tip: 38, crouch: 0 },
  // dodge roll: a tight ball (the roll layer turns it along the roll direction)
  dodge: { torso: [50, 0, 0], head: [-10, 0, 0], shR: { d: [0.3, -0.5, 0.75], r: -20 }, elR: [-90], shL: { d: [-0.3, -0.5, 0.75] }, elL: [-100], hipR: { d: [0.14, -0.1, 1] }, knR: [150], hipL: { d: [-0.14, -0.15, 1] }, knL: [150], crouch: 1 },
  // the roll's ball (item #25, HeroRig.rollTarget): back rounded, chin hard on the chest (the head's top tucked inside
  // the ball: it rolls from the hands over the back of the neck and shoulders, never on the head), knees pulled up to
  // the chest, the arms wrapped round the shins
  rollBall: { torso: [80, 0, 0], head: [110, 0, 0], shR: { d: [0.32, -0.65, 0.62] }, elR: [-132], shL: { d: [-0.32, -0.65, 0.62] }, elL: [-132], hipR: { d: [0.13, 0.25, 1] }, knR: [150], hipL: { d: [-0.13, 0.25, 1] }, knL: [150], crouch: 1 },
  // ...rolling backward (from standing): rounder over the hips, the chin less hard down (tucked as hard, it went over
  // the top of its head)
  rollBallBack: { torso: [50, 0, 0], head: [72, 0, 0], shR: { d: [0.32, -0.65, 0.62] }, elR: [-132], shL: { d: [-0.32, -0.65, 0.62] }, elL: [-132], hipR: { d: [0.13, 0.25, 1] }, knR: [150], hipL: { d: [-0.13, 0.25, 1] }, knL: [150], crouch: 1 },
  // ...its arms reaching out ahead for the floor as it tips over (the hands meet the floor before the head would)
  rollReach: { torso: [50, 0, 0], shR: { d: [0.25, -0.17, 0.98] }, elR: [-60], shL: { d: [-0.25, -0.17, 0.98] }, elL: [-60], crouch: 1 },
  // coming up out of the roll into a low crouch, skidding: the front boot flat under its knee, the back knee near the
  // floor, the free hand trailing by it, the sword arm out (the blade trails back and up: HeroRig.rollLayer)
  rollSkid: { torso: [34, 0, 0], head: [-22, 0, 0], shR: { d: [0.7, -0.6, -0.1], r: -20 }, elR: [-40], shL: { d: [-0.4, -0.8, 0.45] }, elL: [-25], hipR: { d: [0.14, -0.12, 0.98] }, knR: [88], hipL: { d: [-0.14, -0.98, -0.1] }, knL: [98], crouch: 0.9 },
  // a roll with a wall just ahead (item #25 round 3): a low rush at it, the chest over the front knee, the free arm up
  // to meet it, the sword arm low
  rollDive: { torso: [50, 0, 0], head: [-34, 0, 0], shR: { d: [0.62, -0.72, -0.15], r: -20 }, elR: [-35], shL: { d: [-0.35, -0.75, 0.5] }, elL: [-105], hipR: { d: [0.14, -0.3, 0.92] }, knR: [105], hipL: { d: [-0.14, -0.85, -0.5] }, knL: [70], crouch: 0.8 },
  // a roll stopped short (a wall): he takes it in a deep crouch, the free forearm up against it, the sword hand by the
  // hip (held up by the chin, its blade trailed at neck height)
  rollBrace: { torso: [6, 0, 0], head: [-4, 0, 0], shR: { d: [0.6, -0.75, -0.1], r: -20 }, elR: [-40], shL: { d: [-0.35, -0.75, 0.3] }, elL: [-118], hipR: { d: [0.14, -0.35, 0.9] }, knR: [112], hipL: { d: [-0.14, -0.92, 0.1] }, knL: [100], crouch: 0.85 },
  // quick run: a hard forward lean, both arms swept back (the legs cycle from the run layer)
  rush: { torso: [36, 0, 0], head: [-28, 0, 0], shR: { d: [0.3, -0.45, -0.85], r: -20 }, elR: [-15], shL: { d: [-0.3, -0.45, -0.85] }, elL: [-15], crouch: 0.16 },
  // ledge hang (field scene, round 9): both arms straight up gripping the edge, body hanging, knees bent
  hang: { torso: [-4, 0, 0], head: [8, 0, 0], shR: { d: [0.3, 0.85, 0.45], r: 10 }, elR: [-8], shL: { d: [-0.3, 0.85, 0.45] }, elL: [-8], hipR: { d: [0.1, -0.9, 0.25] }, knR: [45], hipL: { d: [-0.1, -0.95, 0.15] }, knL: [30], crouch: 0.1 },
  // ledge shimmy (round 11), hand over hand: the lead hand reaches along the edge, the other shuffles in
  // under the head, the body swings a little toward the move; the view alternates reach and `hang`
  shimmyR: { torso: [-4, 8, -7], head: [6, -14, 0], shR: { d: [0.6, 0.75, 0.4], r: 10 }, elR: [-4], shL: { d: [-0.1, 0.85, 0.45] }, elL: [-16], hipR: { d: [0.28, -0.88, 0.2] }, knR: [38], hipL: { d: [0.04, -0.95, 0.18] }, knL: [40], crouch: 0.1 },
  shimmyL: { torso: [-4, -8, 7], head: [6, 14, 0], shR: { d: [0.1, 0.85, 0.45], r: 10 }, elR: [-16], shL: { d: [-0.6, 0.75, 0.4] }, elL: [-4], hipR: { d: [-0.04, -0.95, 0.18] }, knR: [40], hipL: { d: [-0.28, -0.88, 0.2] }, knL: [38], crouch: 0.1 },
  // wall kick-jump: a compact push-off crouch, both arms and legs braced against the wall behind
  wallKick: { torso: [-10, 0, 0], head: [-4, 0, 0], shR: { d: [0.55, 0.15, -0.5], r: -10 }, elR: [-50], shL: { d: [-0.55, 0.15, -0.5] }, elL: [-50], hipR: { d: [0.16, -0.6, -0.5] }, knR: [120], hipL: { d: [-0.16, -0.65, -0.45] }, knL: [120], crouch: 0.05 },
} satisfies Record<string, PoseDef>;

export type PoseName = keyof typeof POSES;

/**
 * @param heroSpace arm directions (and edge hints) are given in the hips frame instead of the torso
 *   frame, so an attack key says where the blade points no matter how the torso twists. A missing
 *   head then counter-rotates the torso so the eyes stay on the target.
 */
export function toQuats(p: PoseDef, heroSpace = false): PoseQuats {
  const out = {} as PoseQuats;
  for (const s of SCALARS) out[s] = p[s] ?? 0;
  for (const j of JOINTS) {
    const v = p[j];
    if (!v) {
      out[j] = Quaternion.Identity();
    } else if (Array.isArray(v)) {
      out[j] = eulerQuat(v);
    } else if (heroSpace && (j === "shR" || j === "shL")) {
      const inv = Quaternion.Inverse(out.torso);
      const loc = (a: V3): V3 => { const r = new Vector3(...a).applyRotationQuaternion(inv); return [r.x, r.y, r.z]; };
      out[j] = aimQuat(loc(v.d), v.r ?? 0, v.e && loc(v.e));
    } else {
      out[j] = aimQuat(v.d, v.r ?? 0, v.e);
    }
  }
  if (heroSpace && !p.head && Array.isArray(p.torso)) {
    const [x, y = 0, z = 0] = p.torso;
    out.head = eulerQuat([-x * 0.55, -y * 0.8, -z * 0.6]);
  }
  return out;
}

export const POSE_QUATS = Object.fromEntries(Object.entries(POSES).map(([k, v]) => [k, toQuats(v)])) as Record<PoseName, PoseQuats>;

export function clonePose(p: PoseQuats): PoseQuats {
  const out = {} as PoseQuats;
  for (const s of SCALARS) out[s] = p[s];
  for (const j of JOINTS) out[j] = p[j].clone();
  return out;
}

/** `joints` limits the copy to those joints (scalars are always copied). */
export function copyPose(src: PoseQuats, dst: PoseQuats, joints: readonly Joint[] = JOINTS): void {
  for (const s of SCALARS) dst[s] = src[s];
  for (const j of joints) dst[j].copyFrom(src[j]);
}

/** Shortest signed difference between two angles in degrees. */
export function degDiff(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/**
 * out = a -> b at k. Track keys spin linearly (a 60 -> 1080 key pair is three turns); cross-fades
 * pass `shortSpin` so blending out of a finished 3-turn spin does not unwind it. `joints` limits the blend
 * to those joints (the others in `out` are left as they were; scalars are always blended).
 */
export function blendPose(a: PoseQuats, b: PoseQuats, k: number, out: PoseQuats, shortSpin = false, joints: readonly Joint[] = JOINTS): void {
  for (const j of joints) Quaternion.SlerpToRef(a[j], b[j], k, out[j]);
  for (const s of SCALARS) out[s] = s === "spin" && shortSpin ? a.spin + degDiff(a.spin, b.spin) * k : a[s] + (b[s] - a[s]) * k;
}
