import { A, IDLE_ARMS, STANCE, TRAIL_LEGS, TUCK, TUCK_HIGH, type Feet, type KeyDef, type TrackDef } from "./trackKit";

/**
 * Whip pose tracks and lash curves (round 9). Same anchor rules as moveAnims.ts: a key's `p` is a position
 * in the move's anchor space from its frame data (0..1 windup, 1..2 first active window, 2..3 gap or
 * recovery, ...), arms in hero space. The right arm carries the whip: its handle continues the forearm line.
 *
 * A whip is thrown from the elbow and the wrist, not swung like a blade: every lash cocks the arm with the
 * elbow folded (elR well past -60), leads with the elbow into the hit and snaps the forearm straight at the
 * active frame, so the handle's direction change is what drives the lash. Heavies wind up deeper and hold
 * the follow-through longer; the 360s turn the whole body (`spin`) with the arm straight out.
 *
 * LASH curves drive the whip itself (whipRig.ts): keys [p, angle, height, reach] give where the TIP is, in the
 * hero's root space (angle 0 = ahead, + = right, degrees; height m above the feet; reach = horizontal m from
 * the hero, negative = behind him, so an overhead crack passes straight over his head). Inside active windows
 * the tip travels along the move's hit arc at its radius, so the whip is where the hitbox is.
 */

export type LashKey = [p: number, ang: number, y: number, reach: number];

const legsUp = { ...TUCK } as const;
const legsHigh = { ...TUCK_HIGH } as const;

// ---------------------------------------------------------------------------------------------
// Pose builders

type Opts = { feet?: Feet; heavy?: number; y?: number };
const legs = (o: Opts, feet: Feet): Partial<KeyDef> => ({ feet: o.feet ?? feet });
const lk = (_o: Opts): Partial<KeyDef> => ({});

/** A ground track done in the air: tucked legs, no hip drop, settling into the fall pose. */
function airify(t: TrackDef): TrackDef {
  return {
    ...t,
    keys: t.keys.map(({ feet: _f, ...k }) => (k.loco ? { p: k.p, loco: "fall" as const, ...(k.spin !== undefined ? { spin: k.spin } : {}) } : { ...k, ...TUCK, crouch: 0, fwd: 0 })),
  };
}

/** Forehand lash: cocked high behind the right shoulder, the tip sweeps right to left (single window). */
function forehand(o: Opts = {}): TrackDef {
  const h = o.heavy ?? 0, y = o.y ?? 0, L = (f: Feet) => legs(o, f);
  return {
    trailFrom: "whip",
    keys: [
      { p: 0, torso: [8, 38 + h * 8, -3], shR: { d: A(95, 0.45 + y) }, elR: [-45], shL: { d: [-0.3, -0.5, 0.7] }, elL: [-45], crouch: 0.14 + h * 0.08, ...L(STANCE.wide) },
      { p: 0.75, torso: [2 - h * 4, 62 + h * 10, -7], shR: { d: A(128, 0.75 + y) }, elR: [-80 - h * 15], shL: { d: [-0.3, -0.35, 0.85] }, elL: [-40], crouch: 0.2 + h * 0.1, ...L(STANCE.wide) },
      { p: 1, torso: [1 - h * 4, 68 + h * 10, -8], shR: { d: A(134, 0.8 + y) }, elR: [-88 - h * 15], shL: { d: [-0.3, -0.35, 0.85] }, elL: [-40], crouch: 0.22 + h * 0.1, ...L(STANCE.wide) },
      { p: 1.3, torso: [8, 36, -3], shR: { d: A(78, 0.42 + y) }, elR: [-35], shL: { d: [-0.35, -0.5, 0.5] }, elL: [-40], crouch: 0.24 + h * 0.1, ...L(STANCE.wide) },
      { p: 1.6, torso: [14 + h * 6, -4, 1], shR: { d: A(8, 0.12 + y) }, elR: [-6], shL: { d: [-0.45, -0.6, 0.1] }, elL: [-35], crouch: 0.26 + h * 0.12, fwd: 0.04 + h * 0.06, ...L(h ? STANCE.lunge : STANCE.wide) },
      { p: 2, torso: [17 + h * 8, -40 - h * 8, 3], shR: { d: A(-58, -0.05 + y) }, elR: [0], shL: { d: [-0.35, -0.65, -0.4] }, elL: [-30], crouch: 0.28 + h * 0.14, fwd: 0.06 + h * 0.08, ...L(h ? STANCE.lunge : STANCE.wide) },
      { p: 2.35, ease: "out", torso: [18 + h * 8, -50 - h * 8, 3], shR: { d: A(-92, -0.22 + y) }, elR: [-10], shL: { d: [-0.25, -0.7, -0.6] }, elL: [-30], crouch: 0.3 + h * 0.14, fwd: 0.06 + h * 0.08, ...L(h ? STANCE.lunge : STANCE.wide) },
      { p: 2.7, torso: [12, -38, 2], shR: { d: A(-78, -0.35) }, elR: [-22], shL: { d: [-0.25, -0.75, -0.5] }, elL: [-30], crouch: 0.2, ...L(STANCE.wide) },
      { p: 3, loco: "idle", ...lk(o) },
    ],
  };
}

/** Backhand lash: the arm folded across the chest, the tip sweeps left to right (single window). */
function backhand(o: Opts = {}): TrackDef {
  const h = o.heavy ?? 0, y = o.y ?? 0, L = (f: Feet) => legs(o, f);
  return {
    trailFrom: "whip",
    keys: [
      { p: 0, torso: [10, -38 - h * 8, 0], shR: { d: A(-70, 0.25 + y) }, elR: [-70], shL: { d: [0.05, -0.75, 0.5] }, elL: [-60], crouch: 0.16 + h * 0.08, ...L(STANCE.wideR) },
      { p: 0.75, torso: [8, -60 - h * 10, 3], shR: { d: A(-112, 0.45 + y) }, elR: [-95 - h * 10], shL: { d: [0.1, -0.7, 0.55] }, elL: [-70], crouch: 0.2 + h * 0.1, ...L(STANCE.wideR) },
      { p: 1, torso: [7, -66 - h * 10, 3], shR: { d: A(-120, 0.5 + y) }, elR: [-100 - h * 10], shL: { d: [0.1, -0.7, 0.55] }, elL: [-70], crouch: 0.22 + h * 0.1, ...L(STANCE.wideR) },
      { p: 1.3, torso: [12, -30, 0], shR: { d: A(-48, 0.3 + y) }, elR: [-40], shL: { d: [-0.2, -0.7, 0.3] }, elL: [-50], crouch: 0.24 + h * 0.1, ...L(STANCE.wideR) },
      { p: 1.6, torso: [14 + h * 6, 12, -2], shR: { d: A(22, 0.12 + y) }, elR: [-6], shL: { d: [-0.45, -0.6, -0.2] }, elL: [-35], crouch: 0.24 + h * 0.12, ...L(STANCE.wideR) },
      { p: 2, torso: [14 + h * 8, 46 + h * 8, -3], shR: { d: A(72, 0.02 + y) }, elR: [0], shL: { d: [-0.45, -0.55, -0.5] }, elL: [-30], crouch: 0.26 + h * 0.14, fwd: h * 0.08, ...L(STANCE.wideR) },
      { p: 2.35, ease: "out", torso: [12 + h * 8, 58 + h * 8, -4], shR: { d: A(104, -0.08 + y) }, elR: [-10], shL: { d: [-0.4, -0.6, -0.55] }, elL: [-30], crouch: 0.26 + h * 0.14, fwd: h * 0.08, ...L(STANCE.wideR) },
      { p: 2.7, torso: [10, 46, -3], shR: { d: A(96, -0.22) }, elR: [-22], shL: { d: [-0.4, -0.65, -0.45] }, elL: [-30], crouch: 0.2, ...L(STANCE.wideR) },
      { p: 3, loco: "idle", ...lk(o) },
    ],
  };
}

/** Overhead crack: the arm drawn up and back behind the head, snapped forward and down to full extension. */
function overhead(o: Opts & { low?: number } = {}): TrackDef {
  const h = o.heavy ?? 0, lo = o.low ?? 0, L = (f: Feet) => legs(o, f);
  return {
    trailFrom: "whip",
    keys: [
      { p: 0, torso: [0, 20, 0], shR: { d: [0.35, 0.55, -0.35] }, elR: [-60], shL: { d: [-0.3, -0.4, 0.8] }, elL: [-40], crouch: 0.12 + h * 0.06, ...L(STANCE.wide) },
      { p: 0.75, torso: [-12 - h * 6, 18, 0], shR: { d: [0.25, 0.95, -0.3] }, elR: [-100 - h * 10], shL: { d: [-0.3, -0.25, 0.9] }, elL: [-35], crouch: 0.16 + h * 0.1, ...L(STANCE.wide) },
      { p: 1, torso: [-14 - h * 6, 16, 0], shR: { d: [0.22, 0.97, -0.22] }, elR: [-108 - h * 10], shL: { d: [-0.3, -0.25, 0.9] }, elL: [-35], crouch: 0.18 + h * 0.1, ...L(STANCE.wide) },
      { p: 1.3, torso: [4, 10, 0], shR: { d: [0.16, 0.88, 0.45] }, elR: [-45], shL: { d: [-0.35, -0.45, 0.6] }, elL: [-40], crouch: 0.2 + h * 0.1, ...L(STANCE.wide) },
      { p: 1.6, torso: [16 + h * 6, 4, 0], shR: { d: [0.1, 0.28 - lo, 0.96] }, elR: [-6], shL: { d: [-0.45, -0.55, 0.1] }, elL: [-35], crouch: 0.24 + h * 0.12, fwd: 0.05 + h * 0.06, ...L(STANCE.lunge) },
      { p: 2, torso: [22 + h * 8, 0, 0], shR: { d: [0.1, -0.12 - lo, 1] }, elR: [0], shL: { d: [-0.45, -0.6, -0.3] }, elL: [-30], crouch: 0.28 + h * 0.14, fwd: 0.08 + h * 0.08, ...L(STANCE.lunge) },
      { p: 2.35, ease: "out", torso: [25 + h * 8, -4, 0], shR: { d: [0.12, -0.45 - lo, 0.88] }, elR: [-6], shL: { d: [-0.4, -0.6, -0.45] }, elL: [-30], crouch: 0.3 + h * 0.14, fwd: 0.08 + h * 0.08, ...L(STANCE.lunge) },
      { p: 2.7, torso: [16, 0, 0], shR: { d: [0.2, -0.6, 0.72] }, elR: [-18], shL: { d: [-0.35, -0.65, -0.3] }, elL: [-30], crouch: 0.2, ...L(STANCE.wide) },
      { p: 3, loco: "idle", ...lk(o) },
    ],
  };
}

/** Rising yank (launchers): a low forehand hook, then the arm hauls up over the head. */
function rising(o: Opts = {}): TrackDef {
  const h = o.heavy ?? 0, L = (f: Feet) => legs(o, f);
  return {
    trailFrom: "whip",
    keys: [
      { p: 0, torso: [20, 26, 0], shR: { d: [0.5, -0.6, -0.45] }, elR: [-40], ...IDLE_ARMS, crouch: 0.26 + h * 0.08, ...L(STANCE.wide) },
      { p: 0.75, torso: [28 + h * 4, 36, 0], shR: { d: [0.55, -0.55, -0.62] }, elR: [-70], shL: { d: [-0.3, -0.4, 0.75] }, elL: [-40], crouch: 0.36 + h * 0.08, ...L(STANCE.wide) },
      { p: 1, torso: [30 + h * 4, 38, 0], shR: { d: [0.55, -0.6, -0.6] }, elR: [-75], shL: { d: [-0.3, -0.4, 0.75] }, elL: [-40], crouch: 0.38 + h * 0.08, ...L(STANCE.wide) },
      { p: 1.35, torso: [18, 16, 0], shR: { d: [0.25, -0.4, 0.88] }, elR: [-10], shL: { d: [-0.35, -0.55, 0.4] }, elL: [-40], crouch: 0.3, ...L(STANCE.wide) },
      { p: 1.7, torso: [-2, 0, 0], shR: { d: [0.08, 0.55, 0.83] }, elR: [-20], shL: { d: [-0.45, -0.65, -0.1] }, elL: [-30], crouch: 0.12, ...L(STANCE.wide) },
      { p: 2, torso: [-16 - h * 4, -8, 0], shR: { d: [-0.05, 0.95, 0.25] }, elR: [-55], shL: { d: [-0.5, -0.65, -0.35] }, elL: [-25], crouch: 0.02, ...L(STANCE.wide) },
      { p: 2.4, ease: "out", torso: [-20 - h * 4, -10, 0], shR: { d: [-0.1, 1, -0.15] }, elR: [-80], shL: { d: [-0.5, -0.65, -0.4] }, elL: [-25], crouch: -0.03, ...L(STANCE.wide) },
      { p: 2.75, torso: [-8, -8, 0], shR: { d: [0.05, 0.85, 0.2] }, elR: [-60], shL: { d: [-0.45, -0.7, -0.2] }, elL: [-30], crouch: 0.04, ...L(STANCE.wide) },
      { p: 3, loco: "idle", ...lk(o) },
    ],
  };
}

/** Throw and yank: a straight crack at the target, then the arm hauls the line back to the hip (pulls). */
function yank(o: Opts = {}): TrackDef {
  const L = (f: Feet) => legs(o, f);
  return {
    trailFrom: "whip",
    keys: [
      { p: 0, torso: [4, 34, -2], shR: { d: A(110, 0.45) }, elR: [-70], shL: { d: [-0.3, -0.45, 0.75] }, elL: [-45], crouch: 0.14, ...L(STANCE.wide) },
      { p: 0.8, torso: [-2, 50, -4], shR: { d: A(130, 0.7) }, elR: [-100], shL: { d: [-0.25, -0.3, 0.9] }, elL: [-35], crouch: 0.18, ...L(STANCE.wide) },
      { p: 1, torso: [-3, 54, -4], shR: { d: A(128, 0.72) }, elR: [-104], shL: { d: [-0.25, -0.3, 0.9] }, elL: [-35], crouch: 0.2, ...L(STANCE.wide) },
      { p: 1.4, torso: [14, 10, 0], shR: { d: [0.12, 0.3, 0.95] }, elR: [-8], shL: { d: [-0.45, -0.55, 0.2] }, elL: [-35], crouch: 0.24, fwd: 0.06, ...L(STANCE.lunge) },
      { p: 2, torso: [18, 4, 0], shR: { d: [0.08, 0.12, 1] }, elR: [0], shL: { d: [-0.45, -0.6, -0.2] }, elL: [-30], crouch: 0.26, fwd: 0.08, ...L(STANCE.lunge) },
      // the haul: lean back, fist to the hip, the free hand braced forward
      { p: 2.3, ease: "out", torso: [-14, -18, 0], shR: { d: [0.45, -0.55, -0.7] }, elR: [-95], shL: { d: [-0.2, -0.25, 0.95] }, elL: [-20], crouch: 0.3, fwd: -0.08, ...L(STANCE.wideR) },
      { p: 2.65, torso: [-10, -14, 0], shR: { d: [0.45, -0.65, -0.6] }, elR: [-90], shL: { d: [-0.25, -0.35, 0.85] }, elL: [-25], crouch: 0.26, fwd: -0.06, ...L(STANCE.wideR) },
      { p: 3, loco: "idle", ...lk(o) },
    ],
  };
}

/** Whole-body spin with the arm straight out: `turns` degrees of `spin` through the active window(s). */
function spinTrack(keys: KeyDef[]): TrackDef {
  return { trailFrom: "whip", activeEase: "lin", keys };
}

const armOut = (deg: number, y = 0.05): KeyDef["shR"] => ({ d: A(deg, y) });

// ---------------------------------------------------------------------------------------------
// Tracks

const figure: TrackDef = {
  // [0, 7, 10, 14, 17, 32] Twilight Figure: a forehand, then straight back as a backhand (a figure eight)
  trailFrom: "whip",
  keys: [
    { p: 0, torso: [8, 40, -3], shR: { d: A(100, 0.55) }, elR: [-70], shL: { d: [-0.3, -0.5, 0.7] }, elL: [-45], crouch: 0.16, feet: STANCE.wide },
    { p: 1, torso: [4, 58, -6], shR: { d: A(128, 0.72) }, elR: [-90], shL: { d: [-0.3, -0.4, 0.8] }, elL: [-40], crouch: 0.2, feet: STANCE.wide },
    { p: 1.5, torso: [12, 10, -1], shR: { d: A(30, 0.2) }, elR: [-12], shL: { d: [-0.4, -0.55, 0.3] }, elL: [-35], crouch: 0.24, feet: STANCE.wide },
    { p: 2, torso: [14, -30, 2], shR: { d: A(-50, 0.05) }, elR: [-30], shL: { d: [-0.35, -0.65, -0.3] }, elL: [-30], crouch: 0.24, feet: STANCE.wide },
    { p: 2.5, torso: [10, -50, 3], shR: { d: A(-100, 0.4) }, elR: [-95], shL: { d: [-0.2, -0.65, 0.2] }, elL: [-40], crouch: 0.22, feet: STANCE.wide },
    { p: 3, torso: [9, -56, 3], shR: { d: A(-112, 0.45) }, elR: [-100], shL: { d: [0.05, -0.7, 0.5] }, elL: [-60], crouch: 0.22, feet: STANCE.wide },
    { p: 3.5, torso: [13, 4, 0], shR: { d: A(8, 0.15) }, elR: [-10], shL: { d: [-0.3, -0.65, 0.1] }, elL: [-40], crouch: 0.24, feet: STANCE.wideR },
    { p: 4, torso: [14, 44, -3], shR: { d: A(74, 0.02) }, elR: [0], shL: { d: [-0.45, -0.55, -0.5] }, elL: [-30], crouch: 0.26, feet: STANCE.wideR },
    { p: 4.35, ease: "out", torso: [12, 56, -4], shR: { d: A(104, -0.1) }, elR: [-10], shL: { d: [-0.4, -0.6, -0.55] }, elL: [-30], crouch: 0.26, feet: STANCE.wideR },
    { p: 4.7, torso: [10, 44, -3], shR: { d: A(96, -0.22) }, elR: [-22], shL: { d: [-0.4, -0.65, -0.45] }, elL: [-30], crouch: 0.2, feet: STANCE.wideR },
    { p: 5, loco: "idle" },
  ],
};

const spin = spinTrack([
  // [0, 10, 30, 32, 36, 56] Orbit Lash: two full turns with the arm straight out, then a last crack all round
  { p: 0, torso: [10, -40, 0], shR: armOut(-60, 0.3), elR: [-60], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], crouch: 0.2, feet: STANCE.wide },
  { p: 1, torso: [12, -62, -2], shR: armOut(-100, 0.35), elR: [-80], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], crouch: 0.28, feet: STANCE.wide },
  { p: 1.25, torso: [12, 10, 0], shR: armOut(80, 0.12), elR: [-6], shL: { d: [-0.85, -0.3, -0.1] }, elL: [-10], crouch: 0.3, spin: 180, feet: STANCE.low },
  { p: 1.5, torso: [12, 16, 0], shR: armOut(88, 0.1), elR: [-4], shL: { d: [-0.9, -0.25, -0.2] }, elL: [-10], crouch: 0.3, spin: 360, feet: STANCE.low },
  { p: 1.75, torso: [12, 16, 0], shR: armOut(88, 0.1), elR: [-4], shL: { d: [-0.9, -0.25, -0.2] }, elL: [-10], crouch: 0.3, spin: 540, feet: STANCE.low },
  { p: 2, torso: [12, 16, 0], shR: armOut(88, 0.12), elR: [-4], shL: { d: [-0.9, -0.25, -0.2] }, elL: [-10], crouch: 0.3, spin: 720, feet: STANCE.low },
  { p: 3, torso: [10, 20, 0], shR: armOut(92, 0.2), elR: [-8], shL: { d: [-0.9, -0.2, -0.2] }, elL: [-10], crouch: 0.26, spin: 800, feet: STANCE.low },
  { p: 4, torso: [14, 26, 0], shR: armOut(96, 0.05), elR: [0], shL: { d: [-0.9, -0.2, -0.3] }, elL: [-10], crouch: 0.32, spin: 900, feet: STANCE.low },
  { p: 4.4, ease: "out", torso: [14, 40, 0], shR: armOut(120, -0.15), elR: [-12], shL: { d: [-0.6, -0.5, 0.2] }, elL: [-30], crouch: 0.3, spin: 920, feet: STANCE.wide },
  { p: 4.8, torso: [10, 30, 0], shR: armOut(110, -0.3), elR: [-24], shL: { d: [-0.4, -0.7, 0.3] }, elL: [-30], crouch: 0.2, spin: 900, feet: STANCE.wide },
  { p: 5, loco: "idle", spin: 900 },
]);

const gather: TrackDef = {
  // [0, 12, 16, 30, 34, 52] Nightfall Gather: a huge flat forehand that catches the group, a two-handed haul
  // that drags it in, then an overhead crack on the pile
  trailFrom: "whip",
  keys: [
    { p: 0, torso: [6, 44, -4], shR: { d: A(105, 0.4) }, elR: [-60], shL: { d: [-0.3, -0.45, 0.75] }, elL: [-45], crouch: 0.2, feet: STANCE.wide },
    { p: 0.8, torso: [2, 76, -8], shR: { d: A(150, 0.55) }, elR: [-85], shL: { d: [-0.3, -0.3, 0.9] }, elL: [-35], crouch: 0.3, feet: STANCE.wide },
    { p: 1, torso: [1, 80, -8], shR: { d: A(156, 0.55) }, elR: [-88], shL: { d: [-0.3, -0.3, 0.9] }, elL: [-35], crouch: 0.32, feet: STANCE.wide },
    { p: 1.4, torso: [12, 20, -1], shR: { d: A(60, 0.25) }, elR: [-15], shL: { d: [-0.45, -0.5, 0.4] }, elL: [-35], crouch: 0.34, feet: STANCE.low },
    { p: 2, torso: [16, -54, 3], shR: { d: A(-88, 0.05) }, elR: [0], shL: { d: [-0.35, -0.6, -0.4] }, elL: [-30], crouch: 0.34, feet: STANCE.low },
    // the haul: both fists yank the line back to the hip, leaning away
    { p: 2.25, ease: "out", torso: [-16, -20, 0], shR: { d: [0.4, -0.6, -0.7] }, elR: [-95], shL: { d: [0.25, -0.55, -0.4] }, elL: [-80], crouch: 0.36, fwd: -0.1, feet: STANCE.wideR },
    { p: 2.6, torso: [-10, -8, 0], shR: { d: [0.35, -0.6, -0.6] }, elR: [-90], shL: { d: [0.2, -0.6, -0.3] }, elL: [-80], crouch: 0.3, fwd: -0.06, feet: STANCE.wideR },
    { p: 3, torso: [-14, 16, 0], shR: { d: [0.22, 0.97, -0.22] }, elR: [-108], shL: { d: [-0.3, -0.25, 0.9] }, elL: [-35], crouch: 0.2, feet: STANCE.wide },
    { p: 3.5, torso: [16, 4, 0], shR: { d: [0.1, 0.2, 0.97] }, elR: [-6], shL: { d: [-0.45, -0.55, 0.1] }, elL: [-35], crouch: 0.28, fwd: 0.06, feet: STANCE.lunge },
    { p: 4, torso: [24, 0, 0], shR: { d: [0.1, -0.35, 0.93] }, elR: [0], shL: { d: [-0.45, -0.6, -0.3] }, elL: [-30], crouch: 0.34, fwd: 0.1, feet: STANCE.lunge },
    { p: 4.4, ease: "out", torso: [26, -4, 0], shR: { d: [0.12, -0.62, 0.78] }, elR: [-6], shL: { d: [-0.4, -0.6, -0.45] }, elL: [-30], crouch: 0.36, fwd: 0.1, feet: STANCE.lunge },
    { p: 4.75, torso: [16, 0, 0], shR: { d: [0.2, -0.65, 0.7] }, elR: [-18], shL: { d: [-0.35, -0.65, -0.3] }, elL: [-30], crouch: 0.22, feet: STANCE.wide },
    { p: 5, loco: "idle" },
  ],
};

/** Reel (zip): throw the line, hang on it while flying, then an arrival strike. [0, latch, latch end, strike, strike end, frames] */
function reelTrack(o: { heavy?: number } = {}): TrackDef {
  const h = o.heavy ?? 0;
  const fly: Partial<KeyDef> = { hipR: { d: [0.12, -0.75, -0.55] }, knR: [80], hipL: { d: [-0.12, -0.7, 0.6] }, knL: [95] };
  const L = (f: Feet) => ({ feet: f });
  return {
    trailFrom: "whip",
    keys: [
      { p: 0, torso: [6, 34, -2], shR: { d: A(112, 0.5) }, elR: [-80], shL: { d: [-0.3, -0.45, 0.75] }, elL: [-45], crouch: 0.16, ...L(STANCE.wide) },
      { p: 1, torso: [-2, 50, -4], shR: { d: A(128, 0.72) }, elR: [-104], shL: { d: [-0.25, -0.3, 0.9] }, elL: [-35], crouch: 0.2, ...L(STANCE.wide) },
      // the line is out and caught: arm straight at the target, the body pitched after it (held while reeling)
      { p: 1.4, torso: [18, 6, 0], shR: { d: [0.06, 0.3, 0.95] }, elR: [-4], shL: { d: [-0.5, -0.3, -0.5] }, elL: [-20], crouch: 0.1, tip: 14, ...fly },
      { p: 2, torso: [20, 4, 0], shR: { d: [0.05, 0.26, 0.97] }, elR: [0], shL: { d: [-0.55, -0.25, -0.55] }, elL: [-20], crouch: 0.08, tip: 18, ...fly },
      // arrival: coil for the strike
      { p: 3, torso: [8, -48 - h * 8, 3], shR: { d: A(-110, 0.4) }, elR: [-95], shL: { d: [0.1, -0.65, 0.5] }, elL: [-60], crouch: 0.26 + h * 0.08, ...L(STANCE.wideR) },
      { p: 3.5, torso: [14, 10, -2], shR: { d: A(20, 0.15) }, elR: [-8], shL: { d: [-0.4, -0.6, -0.2] }, elL: [-35], crouch: 0.3 + h * 0.08, fwd: 0.06, ...L(STANCE.lunge) },
      { p: 4, torso: [16 + h * 6, 50 + h * 8, -3], shR: { d: A(84, 0) }, elR: [0], shL: { d: [-0.45, -0.55, -0.5] }, elL: [-30], crouch: 0.32 + h * 0.1, fwd: 0.08, ...L(STANCE.lunge) },
      { p: 4.35, ease: "out", torso: [14, 60, -4], shR: { d: A(112, -0.12) }, elR: [-10], shL: { d: [-0.4, -0.6, -0.55] }, elL: [-30], crouch: 0.3, fwd: 0.08, ...L(STANCE.lunge) },
      { p: 4.7, torso: [10, 46, -3], shR: { d: A(100, -0.25) }, elR: [-22], shL: { d: [-0.4, -0.65, -0.45] }, elL: [-30], crouch: 0.2, ...L(STANCE.wideR) },
      { p: 5, loco: "idle" },
    ],
  };
}

const cyclone = spinTrack([
  // [0, 11, 17, 25, 31, 56] Twilight Cyclone: a deep coil, two fast full turns, both at full reach
  { p: 0, torso: [12, -46, 0], shR: armOut(-70, 0.35), elR: [-70], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.26, feet: STANCE.wide },
  { p: 0.8, torso: [14, -70, -3], shR: armOut(-112, 0.45), elR: [-95], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.36, feet: STANCE.wide },
  { p: 1, torso: [14, -74, -3], shR: armOut(-118, 0.45), elR: [-100], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.38, feet: STANCE.wide },
  { p: 1.35, torso: [16, 12, 0], shR: armOut(84, 0.1), elR: [-6], shL: { d: [-0.85, -0.3, -0.1] }, elL: [-10], crouch: 0.4, spin: 150, feet: STANCE.low },
  { p: 2, torso: [16, 18, 0], shR: armOut(90, 0.08), elR: [0], shL: { d: [-0.95, -0.2, -0.3] }, elL: [-10], crouch: 0.4, spin: 380, feet: STANCE.low },
  { p: 2.5, torso: [12, -40, 0], shR: armOut(-40, 0.3), elR: [-70], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.3, spin: 380, feet: STANCE.wide },
  { p: 3, torso: [12, -60, 0], shR: armOut(-100, 0.4), elR: [-95], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.26, spin: 380, feet: STANCE.wide },
  { p: 3.35, torso: [8, 12, 0], shR: armOut(84, 0.25), elR: [-6], shL: { d: [-0.85, -0.2, -0.1] }, elL: [-10], crouch: 0.14, spin: 520, feet: STANCE.square },
  { p: 4, torso: [2, 18, 0], shR: armOut(92, 0.3), elR: [0], shL: { d: [-0.95, -0.1, -0.3] }, elL: [-10], crouch: 0.04, spin: 760, feet: STANCE.square },
  { p: 4.4, ease: "out", torso: [16, 40, 0], shR: armOut(124, 0.05), elR: [-12], shL: { d: [-0.6, -0.5, 0.2] }, elL: [-30], crouch: 0.3, spin: 785, feet: STANCE.wide },
  { p: 4.8, torso: [12, 32, 0], shR: armOut(112, -0.2), elR: [-24], shL: { d: [-0.4, -0.7, 0.3] }, elL: [-30], crouch: 0.22, spin: 765, feet: STANCE.wide },
  { p: 5, loco: "idle", spin: 760 },
]);

const tempest = spinTrack([
  // [0, 13, 19, 56] Eclipse Tempest (charge 2): one explosive full turn at full reach
  { p: 0, torso: [14, -56, 0], shR: armOut(-90, 0.4), elR: [-90], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.34, feet: STANCE.wide },
  { p: 1, torso: [16, -76, -3], shR: armOut(-122, 0.5), elR: [-105], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.42, feet: STANCE.wide },
  { p: 1.3, torso: [16, 12, 0], shR: armOut(84, 0.12), elR: [-6], shL: { d: [-0.85, -0.3, -0.1] }, elL: [-10], crouch: 0.42, spin: 160, feet: STANCE.low },
  { p: 2, torso: [16, 22, 0], shR: armOut(94, 0.06), elR: [0], shL: { d: [-0.95, -0.2, -0.3] }, elL: [-10], crouch: 0.42, spin: 400, feet: STANCE.low },
  { p: 2.35, ease: "out", torso: [18, 40, 0], shR: armOut(124, -0.1), elR: [-12], shL: { d: [-0.6, -0.5, 0.2] }, elL: [-30], crouch: 0.4, spin: 420, feet: STANCE.low },
  { p: 2.7, torso: [12, 30, 0], shR: armOut(112, -0.25), elR: [-24], shL: { d: [-0.4, -0.7, 0.3] }, elL: [-30], crouch: 0.26, spin: 400, feet: STANCE.wide },
  { p: 3, loco: "idle", spin: 400 },
]);

const airSpin = spinTrack([
  // [0, 6, 30, 40] Nebula Whirl: tucked, the body turns two and a half times with the arm out
  { p: 0, torso: [8, -40, 0], shR: armOut(-80, 0.3), elR: [-70], shL: { d: [0.1, -0.6, 0.5] }, elL: [-60], ...legsUp },
  { p: 1, torso: [8, -56, 0], shR: armOut(-100, 0.3), elR: [-85], shL: { d: [0.1, -0.6, 0.5] }, elL: [-60], ...legsUp },
  { p: 1.25, torso: [10, 12, 0], shR: armOut(88, -0.1), elR: [-4], shL: { d: [-0.85, -0.2, -0.2] }, elL: [-10], spin: 225, ...legsHigh },
  { p: 1.5, torso: [10, 14, 0], shR: armOut(90, -0.12), elR: [-4], shL: { d: [-0.85, -0.2, -0.2] }, elL: [-10], spin: 450, ...legsHigh },
  { p: 1.75, torso: [10, 14, 0], shR: armOut(90, -0.12), elR: [-4], shL: { d: [-0.85, -0.2, -0.2] }, elL: [-10], spin: 675, ...legsHigh },
  { p: 2, torso: [10, 14, 0], shR: armOut(90, -0.1), elR: [-4], shL: { d: [-0.85, -0.2, -0.2] }, elL: [-10], spin: 900, ...legsHigh },
  { p: 2.5, ease: "out", torso: [8, 30, 0], shR: armOut(110, -0.3), elR: [-20], shL: { d: [-0.5, -0.6, 0.2] }, elL: [-30], spin: 920, ...legsUp },
  { p: 3, loco: "fall", spin: 900 },
]);

const airHook = (o: { heavy?: number } = {}): TrackDef => {
  // air downward crack: cocked high over the head, whipped down under the hero
  const h = o.heavy ?? 0;
  return {
    trailFrom: "whip",
    keys: [
      { p: 0, torso: [-4, 20, 0], shR: { d: [0.3, 0.7, -0.3] }, elR: [-70], shL: { d: [-0.3, -0.35, 0.8] }, elL: [-40], ...legsUp },
      { p: 1, torso: [-16 - h * 6, 16, 0], shR: { d: [0.22, 0.97, -0.25] }, elR: [-108 - h * 10], shL: { d: [-0.3, -0.2, 0.9] }, elL: [-35], ...legsUp },
      { p: 1.4, torso: [12, 8, 0], shR: { d: [0.14, 0.5, 0.85] }, elR: [-20], shL: { d: [-0.4, -0.5, 0.4] }, elL: [-35], tip: 8, ...legsHigh },
      { p: 2, torso: [30 + h * 8, 0, 0], shR: { d: [0.1, -0.6, 0.8] }, elR: [0], shL: { d: [-0.45, -0.3, -0.6] }, elL: [-25], tip: 16 + h * 6, ...TRAIL_LEGS },
      { p: 2.4, ease: "out", torso: [32 + h * 8, -4, 0], shR: { d: [0.12, -0.85, 0.5] }, elR: [-6], shL: { d: [-0.4, -0.3, -0.6] }, elL: [-25], tip: 18 + h * 6, ...TRAIL_LEGS },
      { p: 2.75, torso: [16, 0, 0], shR: { d: [0.2, -0.75, 0.55] }, elR: [-20], shL: { d: [-0.35, -0.5, -0.3] }, elL: [-30], tip: 8, ...legsUp },
      { p: 3, loco: "fall" },
    ],
  };
};


export const WHIP_TRACKS: Record<string, TrackDef> = {
  "whip.l1": forehand(),
  "whip.l2": backhand(),
  "whip.l3": overhead(),
  "whip.l4": figure,
  "whip.l5": forehand({ heavy: 1, y: -0.05 }),
  "whip.spin": spin,
  "whip.gather": gather,
  "whip.zip": reelTrack(),
  "whip.snatch": yank(),
  "whip.lunge": overhead({ heavy: 0.6, feet: STANCE.lunge }),
  "whip.sweep": forehand({ heavy: 0.6 }),
  "whip.launcher": rising(),
  "whip.charge": overhead({ heavy: 1.2 }),
  "whip.charge2": tempest,
  "whip.a1": airify(forehand({ y: -0.25 })),
  "whip.a2": airify(backhand({ y: -0.25 })),
  "whip.a3": airHook(),
  "whip.airSpin": airSpin,
  "whip.airZip": airify(reelTrack()),
  "whip.airSnatch": airify(yank()),
  "whip.h1": overhead({ heavy: 1 }),
  "whip.h2": forehand({ heavy: 1 }),
  "whip.h3": cyclone,
  "whip.lh": yank(),
  "whip.llh": rising({ heavy: 1 }),
  "whip.lllh": overhead({ heavy: 1.4 }),
  "whip.hl": backhand({ y: -0.05 }),
  "whip.heavyLauncher": rising({ heavy: 1.4 }),
  "whip.airHeavy": airHook({ heavy: 1 }),
};

// ---------------------------------------------------------------------------------------------
// Lash curves (tip path). Helpers build the common shapes from the hit arc they must cover.
/**
 * Where the tip rests between moves (round 11 chain, decided look): under the right hand (held out front-right at
 * rest), just off the floor, so the chain hangs from the fist in a loop that dips to the floor and rises to the
 * dart, all of it within ~2 m of the hand (whipRig REST_LEN). Round 9's leather lash trailed 3.2 m across the floor.
 */
export const REST_LASH: LashKey = [0, 50, 0.35, 0.85];
const restFor = (ang: number): number => (ang < 0 ? -115 : 115);

/** Horizontal sweep through one window: the tip runs `start` -> `end` at reach `r`, height `y`. */
function sweep(start: number, end: number, y: number, r: number, o: { at?: number; wind?: number; y0?: number } = {}): LashKey[] {
  const d = Math.sign(start - end) || 1, w = o.wind ?? 1, p = o.at ?? 1;
  const after = end - d * 70;
  return [
    // windup: the lash lies out behind the hero, lifts, and is hauled round into the sweep
    // (round 11 chain: gathered close at the start, 2.6 m, not lying 4-5 m out across the floor)
    // (round 11 chain: gathered and held up beside the hero for the windup, not lying out behind him)
    ...(p === 1 ? [[0, start + d * 60 * w, 0.9, 1.4], [0.7, start + d * 40 * w, Math.max(0.9, y), r * 0.55]] as LashKey[] : []),
    [p, start, y, r],
    [p + 1, end, y - 0.1, r],
    [p + 1.35, end - d * 32, y - 0.45, r * 0.86],
    [p + 1.75, end - d * 55, 0.2, r * 0.55],
    [p + 2, restFor(after), 0, 2.4],
  ];
}

/** Overhead crack straight out along `ang`: behind the head, over the top, cracking at full reach. */
function crackLash(ang: number, yHit: number, r: number): LashKey[] {
  return [
    [0, ang, 0.4, -2.6],
    [0.75, ang, 2.6, -2.8],
    [1, ang, 3.9, 0.6],
    [1.45, ang, yHit + 0.7, r * 1.02],
    [2, ang, yHit, r],
    [2.4, ang, 0.15, r * 0.92],
    [2.8, ang + 22, 0.02, r * 0.62],
    [3, 150, 0, 2.4],
  ];
}

/** Straight throw at the target (reels, pulls): the tip flies out to `r` at chest height. */
function throwLash(r: number, y = 1.2): LashKey[] {
  return [
    [0, 150, 0.4, 2.6],
    [1, 95, 1.8, 3.4],
    [1.4, 4, y + 0.2, r * 0.9],
    [2, 0, y, r],
  ];
}

/** A full-body spin: the tip leads the arm by `lead` degrees and turns `turns` x 360 through [p0, p1]. */
function spinLash(p0: number, p1: number, turns: number, y: number, r: number, from = -150): LashKey[] {
  return [
    [p0, from, y, r],
    [p1, from + turns * 360, y, r],
  ];
}

export const WHIP_LASH: Record<string, LashKey[]> = {
  "whip.l1": sweep(70, -40, 1.1, 5.3),
  "whip.l2": sweep(-70, 40, 1.0, 5.3),
  "whip.l3": crackLash(0, 0.9, 6),
  "whip.l4": [
    [0, 170, 0.2, 4.4], [0.7, 130, 0.9, 4.4],
    [1, 80, 1.1, 4.8], [2, 20, 1.0, 4.8],
    [2.5, -40, 1.5, 3.4], [3, -20, 1.1, 4.8],
    [4, 80, 1.0, 4.8], [4.35, 110, 0.6, 4.1], [4.75, 135, 0.2, 2.6], [5, 165, 0, 2.4],
  ],
  "whip.l5": sweep(120, -120, 1.0, 5.8, { wind: 0.7 }),
  "whip.spin": [
    [0, -100, 0.2, 4.2], [0.8, -140, 0.8, 4.4],
    ...spinLash(1, 2, 2, 1.0, 4.8, -120),
    [3, 690, 1.1, 5.1], [4, 960, 1.0, 5.3],
    [4.4, 1000, 0.5, 4.4], [4.8, 1030, 0.1, 3], [5, 1060, 0, 2.4],
  ],
  "whip.gather": [
    [0, 175, 0.2, 4.6], [0.8, 160, 0.9, 5],
    [1, 100, 1.0, 5.8], [2, -100, 0.9, 5.8],
    [2.3, -60, 0.6, 3.6], [2.6, -20, 0.4, 2.6],
    [3, 0, 3.6, -1.6],
    [3.4, 0, 1.2, 3.4], [4, 0, 0.3, 3.3],
    [4.4, 0, 0.05, 3.0], [4.8, 30, 0, 2.4], [5, 150, 0, 2.4],
  ],
  "whip.zip": [...throwLash(8.2), [3, -110, 1.4, 1.6], [4, 80, 1.0, 2.3], [4.4, 110, 0.4, 1.9], [4.8, 140, 0.05, 2.2], [5, 165, 0, 2.4]],
  "whip.snatch": [...throwLash(7.4), [2.3, 0, 0.8, 4], [2.7, 10, 0.3, 2.6], [3, 150, 0, 2.4]],
  // round 11: Comet Lash cracks straight ahead through the dash (held at full reach until it lands), Horizon Lash is one wide flat sweep
  // the chain is flung straight out ahead and held there, taut, through the dash (an overhead roll-out smeared a
  // bright arc across the whole dash)
  "whip.lunge": [[0, 150, 0.2, 2.6], [0.8, 60, 1.4, 3.4], [1, 8, 1.2, 4.0], [2, 0, 1.0, 4.2], [2.4, 0, 0.4, 3.9], [2.8, 25, 0.05, 2.6], [3, 150, 0, 2.4]],
  "whip.sweep": sweep(110, -110, 1.0, 5.6, { wind: 0.8 }),
  "whip.launcher": [
    [0, 130, 0.1, 4.2], [0.8, 60, 0.2, 4],
    [1, 20, 0.5, 4.3], [2, -5, 2.8, 4.1],
    [2.4, 0, 3.2, 0.8], [2.75, 0, 1.6, -2.4], [3, 170, 0, 2.4],
  ],
  "whip.charge": crackLash(0, 0.9, 6.8),
  "whip.charge2": [[0, -110, 0.2, 4.4], [1, -160, 0.9, 5], ...spinLash(1, 2, 1, 1.0, 6.2, -130), [2.35, 250, 0.6, 5.4], [2.7, 280, 0.15, 3.4], [3, 300, 0, 2.4]],
  "whip.a1": sweep(60, -40, -0.3, 4.8),
  "whip.a2": sweep(-60, 40, -0.3, 4.8),
  "whip.a3": crackLash(0, -1.4, 5.3),
  "whip.airSpin": [[0, -100, -0.6, 3.8], [1, -130, -0.2, 4.2], ...spinLash(1, 2, 2.5, -0.4, 4.6, -120), [2.5, 820, -0.8, 3.6], [3, 840, -1.2, 3]],
  "whip.airZip": [...throwLash(7.8, 0.4), [3, -110, 0.6, 1.6], [4, 70, 0.4, 2.2], [4.5, 110, -0.2, 1.8], [5, 150, -1, 2.6]],
  "whip.airSnatch": [...throwLash(6.8, 0.2), [2.3, 0, -0.2, 3.8], [2.7, 10, -0.8, 2.4], [3, 150, -1, 2.6]],
  "whip.h1": crackLash(0, 0.9, 6),
  "whip.h2": sweep(90, -90, 1.0, 5.6, { wind: 0.8 }),
  "whip.h3": [
    [0, -100, 0.2, 4.4], [0.8, -150, 0.8, 4.8],
    ...spinLash(1, 2, 1, 1.0, 5.3, -130),
    [2.5, 300, 1.4, 3.6], [3, 250, 1.2, 4.2],
    ...spinLash(3, 4, 1, 1.0, 5.8, 250),
    [4.4, 650, 0.5, 4.6], [4.8, 680, 0.1, 3], [5, 700, 0, 2.4],
  ],
  "whip.lh": [...throwLash(5.3, 1.0), [2.3, 0, 0.3, 3.2], [2.7, 10, 0.05, 2.2], [3, 150, 0, 2.4]],
  "whip.llh": [
    [0, 130, 0.1, 4.4], [0.8, 50, 0.2, 4.2],
    [1, 20, 0.5, 4.8], [2, -5, 3.2, 4.4],
    [2.4, 0, 3.3, 0.8], [2.75, 0, 1.6, -2.4], [3, 170, 0, 2.4],
  ],
  "whip.lllh": crackLash(0, 0.8, 6.3),
  "whip.hl": sweep(-45, 45, 0.9, 5.2),
  "whip.heavyLauncher": [
    [0, 130, 0.1, 4.4], [0.8, 50, 0.2, 4.2],
    [1, 20, 0.5, 4.8], [2, -5, 3.4, 4.2],
    [2.4, 0, 3.4, 0.8], [2.75, 0, 1.7, -2.4], [3, 170, 0, 2.4],
  ],
  "whip.airHeavy": crackLash(0, -1.8, 5.3),
};

/** Tip lag (frames): points along the whip follow the tip path this much later toward the tip (handle leads). */
export const LASH_LAG = 3;

/** Every whip track and lash exists for the same keys (checked at load, like moveAnims' T-pose guard). */
for (const k of Object.keys(WHIP_TRACKS)) if (!WHIP_LASH[k]) throw new Error(`no lash curve for "${k}"`);
