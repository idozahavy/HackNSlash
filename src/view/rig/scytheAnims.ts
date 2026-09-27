import { Quaternion } from "@babylonjs/core";
import { POSES, toQuats, type PoseName, type PoseQuats, type V3 } from "./poses";
import { A, IDLE_ARMS, STANCE, TRAIL_LEGS, TUCK, TUCK_HIGH, type KeyDef, type TrackDef } from "./trackKit";

/**
 * Pose tracks for the scythe (round 9). Same rules as moveAnims.ts: `p` is a position in the move's
 * anchor space from its frame data (windup 0..1, active 1..2, gap / recovery 2..3, ...), arms in hero space.
 * The arm aims the shaft (the scythe continues the forearm line) and the rig's edge hints turn the blade
 * (local +x) along the swing, so the crescent leads every sweep; spins set the edge by hand (the arm barely
 * moves, the body turns), pointing it along the turn.
 *
 * The scythe is the heavy, wide weapon, and the poses say so: every swing is two-handed (`grip` 1: the left
 * hand rides up the shaft), wind-ups coil the torso 70-80 degrees and sink the hips, sweeps carry the
 * whole body through with a lunge step, the shaft dips so the blade crosses at waist height (not over the
 * imps' heads), and follow-throughs hang for a beat before recovering.
 */

type Opt = Omit<Partial<KeyDef>, "p" | "torso"> & { e?: V3 };
/** A two-handed scythe key: shaft direction `d`, torso Euler, grip 1, wide stance unless overridden. */
const K = (p: number, torso: V3, d: V3, o: Opt = {}): KeyDef => {
  const { e, ...rest } = o;
  // airborne keys (tucked legs given) skip the planted-feet IK
  const air = "hipR" in rest;
  return { p, torso, shR: e ? { d, e } : { d }, elR: [-10], grip: 1, crouch: air ? 0 : 0.2, ...(air ? {} : { feet: STANCE.wide }), ...rest };
};
const LOW = -0.2; // shaft pitch through a ground sweep: the blade crosses at the waist
const SPIN_E: V3 = [0, -0.15, -1]; // blade along a right-hand (positive) spin with the shaft held out to the right

// ---------------------------------------------------------------------------------------------
// Ground string

const s1: TrackDef = { // [0, 8, 13, 30] Dusk Reap: coiled right, a flat reap across the front, right to left
  keys: [
    K(0, [6, 48, -4], A(100, 0.05), { crouch: 0.14, grip: 0.8 }),
    K(0.7, [4, 72, -8], A(130, 0.1), { crouch: 0.26 }),
    K(1, [3, 78, -9], A(136, 0.08), { crouch: 0.28 }),
    K(1.35, [12, 36, -2], A(66, LOW), { crouch: 0.32, fwd: 0.06, feet: STANCE.lunge }),
    K(1.7, [18, -18, 2], A(-14, LOW), { crouch: 0.36, fwd: 0.1, feet: STANCE.lunge }),
    K(2, [22, -56, 5], A(-86, LOW), { crouch: 0.38, fwd: 0.12, feet: STANCE.lunge }),
    K(2.35, [24, -74, 6], A(-128, -0.12), { ease: "out", crouch: 0.38, fwd: 0.12, feet: STANCE.lunge }),
    K(2.7, [18, -66, 4], A(-122, -0.2), { crouch: 0.3, fwd: 0.06, grip: 0.8, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const s2: TrackDef = { // [0, 8, 13, 30] Night Reap: the backhand return, left to right, slightly rising
  keys: [
    K(0, [8, -46, 0], A(-104, -0.1), { crouch: 0.2, feet: STANCE.wideR }),
    K(0.7, [8, -70, -2], A(-132, -0.08), { crouch: 0.28, feet: STANCE.wideR }),
    K(1, [7, -76, -3], A(-138, -0.06), { crouch: 0.3, feet: STANCE.wideR }),
    K(1.35, [12, -34, 0], A(-62, LOW), { crouch: 0.32, fwd: 0.06, feet: STANCE.lungeR }),
    K(1.7, [16, 16, -2], A(16, LOW + 0.04), { crouch: 0.34, fwd: 0.1, feet: STANCE.lungeR }),
    K(2, [18, 54, -4], A(88, -0.08), { crouch: 0.34, fwd: 0.12, feet: STANCE.lungeR }),
    K(2.35, [18, 72, -5], A(128, 0.02), { ease: "out", crouch: 0.33, fwd: 0.1, feet: STANCE.lungeR }),
    K(2.7, [14, 64, -4], A(122, -0.06), { crouch: 0.26, fwd: 0.05, grip: 0.8, feet: STANCE.wideR }),
    { p: 3, loco: "idle" },
  ],
};

const s3: TrackDef = { // [0, 9, 14, 34] Harvest Moon: from low behind the right hip, a rising crescent up to the left
  keys: [
    K(0, [22, 30, 0], [0.6, -0.4, -0.6], { crouch: 0.3 }),
    K(0.75, [32, 44, 0], [0.62, -0.42, -0.64], { crouch: 0.44 }),
    K(1, [34, 48, 0], [0.62, -0.42, -0.66], { crouch: 0.46 }),
    K(1.35, [22, 26, 0], [0.55, -0.45, 0.7], { crouch: 0.36, fwd: 0.06, feet: STANCE.lunge }),
    K(1.7, [4, -4, 0], [0.05, 0.35, 0.95], { crouch: 0.16, fwd: 0.08, feet: STANCE.lunge }),
    K(2, [-12, -26, 0], [-0.5, 0.8, 0.35], { crouch: 0.02, fwd: 0.06, feet: STANCE.lunge }),
    K(2.35, [-16, -34, 0], [-0.62, 0.78, -0.05], { ease: "out", crouch: -0.02, feet: STANCE.wide }),
    K(2.7, [-8, -28, 0], [-0.55, 0.72, 0.1], { crouch: 0.04, grip: 0.8 }),
    { p: 3, loco: "idle" },
  ],
};

const s4: TrackDef = { // [0, 12, 19, 50] Sunset Requiem: raised high behind the right shoulder, a huge descending 220 degree reap
  keys: [
    K(0, [2, 50, -6], [0.6, 0.6, -0.45], { crouch: 0.16 }),
    K(0.65, [-8, 76, -10], [0.5, 0.85, -0.55], { crouch: 0.24 }),
    K(1, [-10, 82, -11], [0.46, 0.88, -0.6], { crouch: 0.28 }),
    K(1.25, [4, 58, -6], A(118, 0.4), { crouch: 0.34, fwd: 0.04, feet: STANCE.lunge }),
    K(1.5, [18, 20, 0], A(48, 0.02), { crouch: 0.42, fwd: 0.1, feet: STANCE.lunge }),
    K(1.75, [28, -28, 4], A(-30, LOW - 0.06), { crouch: 0.48, fwd: 0.16, feet: STANCE.lunge }),
    K(2, [34, -64, 7], A(-104, -0.26), { crouch: 0.52, fwd: 0.2, feet: STANCE.lunge }),
    K(2.4, [36, -78, 8], A(-134, -0.3), { ease: "out", crouch: 0.54, fwd: 0.2, feet: STANCE.lunge }),
    K(2.75, [28, -70, 6], A(-126, -0.32), { crouch: 0.46, fwd: 0.14, feet: STANCE.lunge }),
    K(2.9, [22, -60, 4], A(-116, -0.3), { crouch: 0.36, fwd: 0.08, grip: 0.8, feet: STANCE.wide }),
    { p: 3, loco: "idle" },
  ],
};

// ---------------------------------------------------------------------------------------------
// Gap-closer, pause branches, lock-on commands

const lunge: TrackDef = { // [0, 5, 18, 19, 25, 42] Comet Reap: dash with the scythe trailing low, a wide reap on arrival
  keys: [
    K(0, [24, 40, 0], A(140, -0.3), { crouch: 0.28, feet: STANCE.lunge }),
    K(0.7, [36, 56, 0], A(154, -0.34), { crouch: 0.4, fwd: 0.1, feet: STANCE.lunge }),
    K(1, [38, 60, 0], A(156, -0.34), { crouch: 0.42, fwd: 0.12, feet: STANCE.lunge }),
    K(2, [38, 62, 0], A(158, -0.32), { crouch: 0.42, fwd: 0.12, feet: STANCE.lunge }),
    K(3, [30, 66, -4], A(146, -0.2), { crouch: 0.38, fwd: 0.1, feet: STANCE.lunge }),
    K(3.3, [24, 20, 0], A(60, LOW), { crouch: 0.36, fwd: 0.12, feet: STANCE.lunge }),
    K(3.65, [22, -30, 3], A(-30, LOW), { crouch: 0.36, fwd: 0.14, feet: STANCE.lunge }),
    K(4, [22, -62, 5], A(-100, -0.16), { crouch: 0.36, fwd: 0.14, feet: STANCE.lunge }),
    K(4.4, [20, -72, 5], A(-128, -0.14), { ease: "out", crouch: 0.32, fwd: 0.1, feet: STANCE.wide }),
    K(4.75, [14, -64, 3], A(-120, -0.2), { crouch: 0.24, grip: 0.8 }),
    { p: 5, loco: "idle" },
  ],
};

const reap: TrackDef = { // [0, 9, 15, 22, 29, 52] Eclipse Reap: the scythe out wide, two full turns (low, then rising)
  activeEase: "lin",
  keys: [
    K(0, [12, -40, 0], A(-60, -0.1), { crouch: 0.24, e: SPIN_E }),
    K(0.8, [14, -60, -2], A(-80, -0.12), { crouch: 0.34, spin: -20, e: SPIN_E }),
    K(1, [14, -64, -2], A(-86, -0.12), { crouch: 0.36, spin: -24, e: SPIN_E }),
    K(1.25, [18, 10, 0], A(60, -0.22), { crouch: 0.4, spin: 60, feet: STANCE.low, e: SPIN_E }),
    K(1.6, [20, 26, 0], A(84, -0.24), { crouch: 0.42, spin: 200, feet: STANCE.low, e: SPIN_E }),
    K(2, [20, 28, 0], A(86, -0.24), { crouch: 0.42, spin: 360, feet: STANCE.low, e: SPIN_E }),
    K(2.5, [16, 20, 0], A(80, -0.16), { crouch: 0.34, spin: 380, feet: STANCE.low, e: SPIN_E }),
    K(3, [14, 22, 0], A(82, -0.12), { crouch: 0.3, spin: 400, feet: STANCE.low, e: SPIN_E }),
    K(3.35, [8, 26, 0], A(84, 0), { crouch: 0.2, spin: 520, feet: STANCE.square, e: SPIN_E }),
    K(3.7, [4, 28, 0], A(86, 0.1), { crouch: 0.1, spin: 640, feet: STANCE.square, e: SPIN_E }),
    K(4, [2, 30, 0], A(88, 0.14), { crouch: 0.06, spin: 760, feet: STANCE.square, e: SPIN_E }),
    K(4.4, [14, 44, 0], A(118, -0.12), { ease: "out", crouch: 0.3, spin: 790, feet: STANCE.wide }),
    K(4.8, [12, 36, 0], A(110, -0.22), { crouch: 0.24, spin: 770, grip: 0.8 }),
    { p: 5, loco: "idle", spin: 760 },
  ],
};

const hook: TrackDef = { // [0, 10, 15, 28, 33, 54] Harvest Hook: overhead reach, hook down behind the group, yank it in, cut
  keys: [
    // raised high and back over the head, leaning away: the reach is coming
    K(0, [-6, 10, 0], [0.2, 0.8, -0.2], { crouch: 0.16, e: [0, 0, 1] }),
    K(0.55, [-18, 16, 0], [0.18, 0.92, -0.38], { crouch: 0.22, e: [0, 0, 1] }),
    // flung forward over the group: at the first active frame the blade is already at full reach
    K(0.85, [0, 10, 0], [0.14, 0.62, 0.78], { crouch: 0.26, fwd: 0.06, feet: STANCE.lunge, e: [0, -0.3, 1] }),
    K(1, [10, 6, 0], [0.1, 0.22, 0.97], { crouch: 0.32, fwd: 0.12, feet: STANCE.lunge, e: [0, -1, 0.3] }),
    // and dropped: the crescent comes down over the far side of the group
    K(1.5, [26, 0, 0], [0.06, -0.26, 0.96], { crouch: 0.42, fwd: 0.2, feet: STANCE.lunge, e: [0, -1, -0.2] }),
    K(2, [30, 0, 0], [0.06, -0.32, 0.95], { crouch: 0.44, fwd: 0.2, feet: STANCE.lunge, e: [0, -1, -0.2] }),
    // the yank: weight thrown back onto the rear foot, the hands hauled in (bent elbows, the wrists keep
    // the shaft pointing down at the pile so the blade drags it along the floor)
    K(2.25, [10, 6, 0], [0.1, -0.36, 0.93], { elR: [-30], wrR: [30], crouch: 0.44, fwd: 0.06, feet: STANCE.lunge, e: [0, -1, -0.3] }),
    K(2.6, [-16, 14, 0], [0.28, -0.44, 0.85], { elR: [-65], wrR: [62], crouch: 0.4, fwd: -0.12, feet: STANCE.wide, e: [0, -1, -0.4] }),
    // coil right for the cut
    K(3, [4, 64, -6], A(126, 0), { crouch: 0.3, feet: STANCE.wide }),
    // the cut through the pile, close and flat
    K(3.35, [16, 20, 0], A(50, LOW - 0.08), { crouch: 0.36, fwd: 0.08, feet: STANCE.lunge }),
    K(3.7, [22, -34, 3], A(-40, LOW - 0.08), { crouch: 0.4, fwd: 0.12, feet: STANCE.lunge }),
    K(4, [24, -62, 5], A(-104, -0.2), { crouch: 0.42, fwd: 0.14, feet: STANCE.lunge }),
    K(4.4, [24, -74, 6], A(-130, -0.2), { ease: "out", crouch: 0.4, fwd: 0.12, feet: STANCE.lunge }),
    K(4.75, [16, -64, 4], A(-122, -0.24), { crouch: 0.3, grip: 0.8, feet: STANCE.wide }),
    { p: 5, loco: "idle" },
  ],
};

const launcher: TrackDef = { // [0, 8, 13, 42] Rising Crescent: hips dropped, blade low in front, ripped straight up
  keys: [
    K(0, [24, 12, 0], [0.25, -0.42, 0.87], { crouch: 0.32, e: [0, 0, 1] }),
    K(0.8, [36, 16, 0], [0.22, -0.44, 0.87], { crouch: 0.5, e: [0, 0, 1] }),
    K(1, [37, 17, 0], [0.2, -0.45, 0.87], { crouch: 0.52, e: [0, 0, 1] }),
    K(1.35, [16, 6, 0], [0.14, -0.1, 1], { crouch: 0.32 }),
    K(1.7, [-8, -4, 0], [0.06, 0.66, 0.75], { crouch: 0.06 }),
    K(2, [-20, -8, 0], [0.04, 1, 0.15], { crouch: -0.06 }),
    K(2.35, [-24, -10, 0], [0.03, 1, -0.05], { ease: "out", crouch: -0.08 }),
    K(2.8, [-10, -8, 0], [0.1, 0.9, 0.15], { crouch: 0.04, grip: 0.8 }),
    { p: 3, loco: "idle" },
  ],
};

const throwT: TrackDef = { // [0, 11, 14, 34] Orbit Reaper: a full body wind to the right, the scythe whipped out flat to the left
  trail: false,
  keys: [
    K(0, [8, 40, 0], A(110, -0.02), { crouch: 0.2, e: [0, 0, -1] }),
    K(0.8, [6, 80, -4], A(150, 0), { crouch: 0.28, spin: 15, e: [0, 0, -1] }),
    K(1, [6, 84, -4], A(156, 0), { crouch: 0.3, spin: 18, e: [0, 0, -1] }),
    K(1.5, [16, 10, 0], A(30, -0.02), { crouch: 0.28, fwd: 0.06, grip: 0.4, feet: STANCE.lunge }),
    K(2, [20, -40, 2], A(-60, 0), { crouch: 0.26, fwd: 0.08, grip: 0, shL: { d: [-0.45, -0.55, -0.4] }, elL: [-30], feet: STANCE.lunge }),
    K(2.4, [16, -52, 2], A(-86, -0.12), { ease: "out", elR: [-20], crouch: 0.22, grip: 0, shL: { d: [-0.4, -0.6, -0.3] }, elL: [-30], feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const charge: TrackDef = { // [0, 13, 19, 50] Eclipse Harvest: raised overhead behind, a crushing 200 degree slam into the floor
  keys: [
    K(0, [-6, 20, -2], [0.2, 0.85, -0.3], { crouch: 0.22, e: [0, 0, 1] }),
    K(0.7, [-18, 12, 0], [0.08, 0.95, -0.5], { crouch: 0.18, e: [0, 0, 1] }),
    K(0.82, [-21, 12, 0], [0.06, 0.94, -0.58], { crouch: 0.2, e: [0, 0, 1] }),
    K(1, [2, 8, 0], [0.1, 0.85, 0.45], { crouch: 0.26, e: [0, 0, 1] }),
    K(1.65, [28, 2, 0], [0.08, 0.05, 1], { crouch: 0.4, fwd: 0.1, feet: STANCE.lunge, e: [0, -1, 0.3] }),
    K(2, [46, 0, 0], [0.05, -0.46, 0.89], { crouch: 0.56, fwd: 0.2, feet: STANCE.lunge, e: [0, -1, -0.3] }),
    K(2.4, [48, 0, 0], [0.05, -0.5, 0.86], { ease: "out", crouch: 0.58, fwd: 0.2, feet: STANCE.lunge, e: [0, -1, -0.3] }),
    K(2.75, [34, -4, 0], [0.18, -0.46, 0.84], { crouch: 0.42, fwd: 0.12, feet: STANCE.lunge, e: [0, -1, -0.3] }),
    { p: 3, loco: "idle" },
  ],
};

const charge2: TrackDef = { // [0, 12, 18, 26, 33, 62] Grim Eclipse: two huge turns, the second rising into a raised finish
  activeEase: "lin",
  keys: [
    K(0, [18, -30, 0], A(-50, -0.16), { crouch: 0.3, e: SPIN_E }),
    K(0.8, [22, -60, -2], A(-80, -0.16), { crouch: 0.46, spin: -30, e: SPIN_E }),
    K(1, [22, -64, -2], A(-86, -0.16), { crouch: 0.48, spin: -36, e: SPIN_E }),
    K(1.25, [22, 14, 0], A(66, -0.22), { crouch: 0.5, spin: 70, feet: STANCE.low, e: SPIN_E }),
    K(1.6, [22, 28, 0], A(86, -0.22), { crouch: 0.5, spin: 210, feet: STANCE.low, e: SPIN_E }),
    K(2, [22, 30, 0], A(88, -0.22), { crouch: 0.5, spin: 370, feet: STANCE.low, e: SPIN_E }),
    K(3, [14, 24, 0], A(84, -0.1), { crouch: 0.36, spin: 420, feet: STANCE.low, e: SPIN_E }),
    K(3.35, [6, 28, 0], A(86, 0.05), { crouch: 0.2, spin: 560, feet: STANCE.square, e: SPIN_E }),
    K(3.7, [0, 30, 0], A(88, 0.2), { crouch: 0.06, spin: 680, feet: STANCE.square, e: SPIN_E }),
    K(4, [-4, 30, 0], A(88, 0.3), { crouch: 0, spin: 780, feet: STANCE.square, e: SPIN_E }),
    K(4.4, [-10, 10, 0], [0.3, 0.9, -0.1], { ease: "out", crouch: 0.1, spin: 800, e: [0, 0, 1] }),
    K(4.8, [0, 14, 0], [0.4, 0.8, 0], { crouch: 0.16, spin: 790, grip: 0.8, e: [0, 0, 1] }),
    { p: 5, loco: "idle", spin: 780 },
  ],
};

// ---------------------------------------------------------------------------------------------
// Air

/** Air copies of the ground reaps: same arm arcs, legs tucked, the body pitching into the swing. */
function airOf(t: TrackDef, tipAt: (p: number) => number): TrackDef {
  return {
    ...t,
    keys: t.keys.map(({ feet: _f, ...k }) => (k.loco ? { ...k, loco: "fall" as const } : { ...k, ...TUCK, crouch: 0, fwd: 0, tip: tipAt(k.p) })),
  };
}

const a1 = airOf(s1, (p) => (p < 1 ? -6 : p <= 2 ? 10 : 5));
const a2 = airOf(s2, (p) => (p < 1 ? -4 : p <= 2 ? 8 : 4));

const a3: TrackDef = { // [0, 8, 13, 34] Falling Crescent: overhead, the crescent brought down diagonally, body diving after it
  keys: [
    K(0, [-6, 42, -5], [0.5, 0.8, -0.35], { ...TUCK, tip: 0 }),
    K(0.8, [-16, 56, -8], [0.45, 0.9, -0.5], { ...TUCK, tip: -14 }),
    K(1, [-18, 58, -8], [0.44, 0.9, -0.55], { ...TUCK, tip: -18 }),
    K(1.35, [6, 32, -4], A(84, 0.5), { ...TUCK, tip: 2 }),
    K(1.7, [24, -6, 0], A(8, -0.3), { ...TUCK_HIGH, tip: 20 }),
    K(2, [32, -40, 4], A(-86, -0.75), { ...TUCK_HIGH, tip: 30 }),
    K(2.4, [30, -46, 4], A(-106, -0.8), { ease: "out", ...TUCK, tip: 26 }),
    K(2.8, [14, -26, 0], A(-96, -0.6), { ...TUCK, tip: 10, grip: 0.8 }),
    { p: 3, loco: "fall" },
  ],
};

const airSpin: TrackDef = { // [0, 6, 36, 44] Star Wheel: the scythe held out flat, three and a half turns
  activeEase: "lin",
  keys: [
    K(0, [10, -40, 0], A(-70, -0.05), { ...TUCK, tip: 0, e: SPIN_E }),
    K(0.8, [12, -56, 0], A(-92, -0.05), { ...TUCK, spin: -12, tip: 4, e: SPIN_E }),
    K(1, [12, -58, 0], A(-96, -0.04), { ...TUCK, spin: -16, tip: 6, e: SPIN_E }),
    K(1.1, [10, 22, 0], A(80, -0.12), { ...TUCK_HIGH, spin: 50, tip: 10, e: SPIN_E }),
    K(2, [10, 26, 0], A(84, -0.12), { ...TUCK_HIGH, spin: 1260, tip: 10, e: SPIN_E }),
    K(2.4, [10, 40, 0], A(112, -0.16), { ease: "out", ...TUCK, spin: 1290, tip: 6 }),
    { p: 3, loco: "fall", spin: 1260 },
  ],
};

const plunge: TrackDef = { // [0, 6, 90, 90] Reaper's Fall: hop, scythe overhead, then ridden straight down, blade first
  activeEase: "lin",
  keys: [
    K(0, [-8, 0, 0], [0.15, 1, -0.2], { ...TUCK, tip: -6, e: [0, 0, 1] }),
    K(0.8, [-16, 0, 0], [0.08, 1, -0.4], { ...TUCK, tip: -14, e: [0, 0, 1] }),
    K(1, [-17, 0, 0], [0.07, 1, -0.44], { ...TUCK, tip: -15, e: [0, 0, 1] }),
    K(1.04, [26, 0, 0], [0.05, -0.85, 0.52], { ease: "out", ...TRAIL_LEGS, tip: 16, e: [0, 0, 1] }),
    K(2, [28, 0, 0], [0.05, -0.86, 0.5], { ...TRAIL_LEGS, tip: 18, e: [0, 0, 1] }),
  ],
};

// ---------------------------------------------------------------------------------------------
// Heavy set

const h1: TrackDef = { // [0, 10, 16, 40] Dusk Harvest: raised high on the right, a heavy diagonal reap down across the front
  keys: [
    K(0, [4, 46, -4], [0.62, 0.55, -0.3], { crouch: 0.18 }),
    K(0.75, [-4, 70, -9], [0.55, 0.82, -0.5], { crouch: 0.28 }),
    K(1, [-6, 74, -10], [0.52, 0.85, -0.55], { crouch: 0.3 }),
    K(1.35, [12, 30, -2], A(60, 0.08), { crouch: 0.38, fwd: 0.08, feet: STANCE.lunge }),
    K(1.7, [26, -26, 4], A(-30, -0.3), { crouch: 0.46, fwd: 0.14, feet: STANCE.lunge }),
    K(2, [32, -58, 6], A(-98, -0.3), { crouch: 0.48, fwd: 0.16, feet: STANCE.lunge }),
    K(2.4, [34, -68, 6], A(-120, -0.32), { ease: "out", crouch: 0.5, fwd: 0.16, feet: STANCE.lunge }),
    K(2.75, [24, -58, 4], A(-110, -0.32), { crouch: 0.38, fwd: 0.08, grip: 0.8, feet: STANCE.wide }),
    { p: 3, loco: "idle" },
  ],
};

const h2: TrackDef = { // [0, 10, 16, 42] Night Harvest: raised high on the left, the mirror diagonal down to the right
  keys: [
    K(0, [6, -48, -2], [-0.55, 0.5, -0.3], { crouch: 0.2, feet: STANCE.wideR }),
    K(0.75, [0, -70, -6], [-0.5, 0.8, -0.45], { crouch: 0.3, feet: STANCE.wideR }),
    K(1, [-2, -74, -7], [-0.48, 0.83, -0.5], { crouch: 0.32, feet: STANCE.wideR }),
    K(1.35, [14, -28, 0], A(-56, 0.06), { crouch: 0.38, fwd: 0.08, feet: STANCE.lungeR }),
    K(1.7, [26, 26, -4], A(34, -0.3), { crouch: 0.46, fwd: 0.14, feet: STANCE.lungeR }),
    K(2, [32, 56, -6], A(98, -0.3), { crouch: 0.48, fwd: 0.16, feet: STANCE.lungeR }),
    K(2.4, [34, 66, -6], A(122, -0.32), { ease: "out", crouch: 0.5, fwd: 0.16, feet: STANCE.lungeR }),
    K(2.75, [24, 56, -4], A(112, -0.32), { crouch: 0.38, fwd: 0.08, grip: 0.8, feet: STANCE.wideR }),
    { p: 3, loco: "idle" },
  ],
};

const h3: TrackDef = { // [0, 11, 17, 25, 32, 58] Twilight Reaping: two full turns, low then high, a planted finish
  activeEase: "lin",
  keys: [
    K(0, [16, -48, 0], A(-70, -0.1), { crouch: 0.3, e: SPIN_E }),
    K(0.8, [18, -68, -3], A(-96, -0.1), { crouch: 0.42, spin: -24, e: SPIN_E }),
    K(1, [18, -72, -3], A(-100, -0.1), { crouch: 0.44, spin: -30, e: SPIN_E }),
    K(1.25, [22, 14, 0], A(64, -0.22), { crouch: 0.48, spin: 70, feet: STANCE.low, e: SPIN_E }),
    K(1.6, [22, 28, 0], A(86, -0.22), { crouch: 0.48, spin: 210, feet: STANCE.low, e: SPIN_E }),
    K(2, [22, 30, 0], A(88, -0.22), { crouch: 0.48, spin: 380, feet: STANCE.low, e: SPIN_E }),
    K(2.5, [16, 24, 0], A(84, -0.16), { crouch: 0.36, spin: 400, feet: STANCE.low, e: SPIN_E }),
    K(3, [12, 26, 0], A(86, -0.08), { crouch: 0.3, spin: 420, feet: STANCE.low, e: SPIN_E }),
    K(3.35, [6, 28, 0], A(86, 0.06), { crouch: 0.18, spin: 550, feet: STANCE.square, e: SPIN_E }),
    K(3.7, [2, 30, 0], A(88, 0.14), { crouch: 0.08, spin: 670, feet: STANCE.square, e: SPIN_E }),
    K(4, [0, 30, 0], A(88, 0.18), { crouch: 0.04, spin: 780, feet: STANCE.square, e: SPIN_E }),
    K(4.35, [30, 40, 4], A(110, -0.3), { ease: "out", crouch: 0.5, spin: 800, feet: STANCE.wide }),
    K(4.8, [24, 34, 3], A(104, -0.3), { crouch: 0.4, spin: 790, grip: 0.8 }),
    { p: 5, loco: "idle", spin: 780 },
  ],
};

const hl: TrackDef = { // [0, 8, 12, 32] Night Sickle: a quick flat backhand after the heavy
  keys: [
    K(0, [8, -30, 0], A(-70, -0.06), { crouch: 0.18, feet: STANCE.wideR }),
    K(0.7, [8, -50, -2], A(-100, -0.06), { crouch: 0.24, feet: STANCE.wideR }),
    K(1, [8, -54, -2], A(-106, -0.06), { crouch: 0.25, feet: STANCE.wideR }),
    K(1.4, [12, 0, 0], A(0, LOW), { crouch: 0.26, fwd: 0.06, feet: STANCE.wideR }),
    K(1.75, [14, 40, -2], A(70, LOW), { crouch: 0.26, fwd: 0.08, feet: STANCE.wideR }),
    K(2, [14, 54, -3], A(100, -0.12), { crouch: 0.26, fwd: 0.08, feet: STANCE.wideR }),
    K(2.4, [12, 60, -3], A(116, -0.1), { ease: "out", crouch: 0.24, feet: STANCE.wideR }),
    { p: 3, loco: "idle" },
  ],
};

const lh: TrackDef = { // [0, 9, 14, 38] Crescent Reversal: a half turn away, then the scythe comes round the other way
  keys: [
    K(0, [10, -50, 0], A(-100, -0.1), { crouch: 0.22, feet: STANCE.wideR }),
    K(0.75, [10, -70, -3], A(-128, -0.08), { crouch: 0.3, spin: -40, feet: STANCE.wideR }),
    K(1, [9, -74, -3], A(-134, -0.08), { crouch: 0.32, spin: -50, feet: STANCE.wideR }),
    K(1.4, [16, -24, 0], A(-40, LOW), { crouch: 0.36, spin: -10, fwd: 0.06, feet: STANCE.lungeR }),
    K(1.75, [20, 30, -3], A(56, LOW), { crouch: 0.38, spin: 10, fwd: 0.1, feet: STANCE.lungeR }),
    K(2, [22, 62, -5], A(106, -0.12), { crouch: 0.38, spin: 16, fwd: 0.12, feet: STANCE.lungeR }),
    K(2.4, [22, 76, -6], A(132, -0.1), { ease: "out", crouch: 0.36, spin: 18, fwd: 0.1, feet: STANCE.lungeR }),
    K(2.75, [16, 64, -4], A(124, -0.16), { crouch: 0.28, spin: 10, grip: 0.8, feet: STANCE.wide }),
    { p: 3, loco: "idle" },
  ],
};

const llh: TrackDef = { // [0, 10, 15, 42] Rising Harvest: planted deep, the blade hooked under and hauled up overhead
  keys: [
    K(0, [26, 24, 0], [0.42, -0.42, 0.8], { crouch: 0.34, e: [0, 0, 1] }),
    K(0.75, [36, 34, 0], [0.4, -0.45, 0.8], { crouch: 0.5, e: [0, 0, 1] }),
    K(1, [38, 36, 0], [0.38, -0.46, 0.8], { crouch: 0.52, e: [0, 0, 1] }),
    K(1.35, [20, 18, 0], [0.24, -0.25, 0.95], { crouch: 0.34, fwd: 0.06, feet: STANCE.lunge }),
    K(1.7, [-6, 0, 0], [0.04, 0.62, 0.78], { crouch: 0.1, fwd: 0.06, feet: STANCE.lunge }),
    K(2, [-20, -10, 0], [-0.14, 1, 0.12], { crouch: -0.06, feet: STANCE.wide }),
    K(2.4, [-24, -12, 0], [-0.2, 1, -0.1], { ease: "out", crouch: -0.08 }),
    K(2.8, [-10, -10, 0], [-0.1, 0.9, 0.12], { crouch: 0.04, grip: 0.8 }),
    { p: 3, loco: "idle" },
  ],
};

const lllh: TrackDef = { // [0, 11, 17, 48] Requiem Cleave: straight overhead and straight down, the blade buried in the floor
  keys: [
    K(0, [-4, 10, 0], [0.1, 0.9, -0.2], { crouch: 0.2, e: [0, 0, 1] }),
    K(0.75, [-20, 8, 0], [0.06, 0.94, -0.5], { crouch: 0.2, e: [0, 0, 1] }),
    K(0.82, [-22, 8, 0], [0.05, 0.93, -0.56], { crouch: 0.22, e: [0, 0, 1] }),
    K(1, [6, 4, 0], [0.06, 0.75, 0.65], { crouch: 0.3, fwd: 0.06, feet: STANCE.lunge, e: [0, 0, 1] }),
    K(1.7, [30, 0, 0], [0.04, -0.05, 1], { crouch: 0.46, fwd: 0.14, feet: STANCE.lunge, e: [0, -1, 0.2] }),
    K(2, [44, 0, 0], [0.04, -0.46, 0.89], { crouch: 0.58, fwd: 0.2, feet: STANCE.lunge, e: [0, -1, -0.3] }),
    K(2.4, [46, 0, 0], [0.04, -0.5, 0.86], { ease: "out", crouch: 0.6, fwd: 0.2, feet: STANCE.lunge, e: [0, -1, -0.3] }),
    K(2.8, [32, -4, 0], [0.16, -0.46, 0.84], { crouch: 0.42, fwd: 0.1, grip: 0.8, feet: STANCE.lunge, e: [0, -1, -0.3] }),
    { p: 3, loco: "idle" },
  ],
};

const heavyLauncher: TrackDef = { // [0, 9, 14, 46] Moonrise Harvest: a deeper Rising Crescent, the whole body rising behind the blade
  keys: [
    K(0, [28, 16, 0], [0.22, -0.44, 0.87], { crouch: 0.38, e: [0, 0, 1] }),
    K(0.8, [40, 20, 0], [0.2, -0.46, 0.86], { crouch: 0.58, e: [0, 0, 1] }),
    K(1, [41, 21, 0], [0.18, -0.47, 0.86], { crouch: 0.6, e: [0, 0, 1] }),
    K(1.35, [16, 6, 0], [0.12, -0.05, 1], { crouch: 0.34 }),
    K(1.7, [-12, -6, 0], [0.05, 0.72, 0.68], { crouch: 0.02 }),
    K(2, [-24, -10, 0], [0.03, 1, 0.1], { crouch: -0.1 }),
    K(2.4, [-28, -12, 0], [0.02, 1, -0.08], { ease: "out", crouch: -0.12 }),
    K(2.8, [-12, -8, 0], [0.1, 0.9, 0.12], { crouch: 0.02, grip: 0.8 }),
    { p: 3, loco: "idle" },
  ],
};

const heavyToward: TrackDef = { // [0, 5, 24, 48] Comet Harvest: the scythe levelled like a lance, a charging reap
  activeEase: "lin",
  keys: [
    K(0, [26, 46, 0], A(120, -0.12), { crouch: 0.3, feet: STANCE.lunge }),
    K(0.7, [36, 60, 0], A(140, -0.14), { crouch: 0.42, fwd: 0.1, feet: STANCE.lunge }),
    K(1, [38, 62, 0], A(142, -0.14), { crouch: 0.44, fwd: 0.12, feet: STANCE.lunge }),
    K(1.15, [36, 20, 0], A(46, -0.12), { ease: "out", crouch: 0.44, fwd: 0.16, feet: STANCE.lunge }),
    K(2, [34, 14, 0], A(34, -0.14), { crouch: 0.42, fwd: 0.16, feet: STANCE.lunge }),
    K(2.3, [26, -40, 3], A(-70, -0.2), { crouch: 0.38, fwd: 0.12, feet: STANCE.lunge }),
    K(2.7, [18, -60, 4], A(-114, -0.2), { crouch: 0.28, fwd: 0.06, grip: 0.8, feet: STANCE.wide }),
    { p: 3, loco: "idle" },
  ],
};

const airHeavy: TrackDef = { // [0, 9, 14, 38] Eclipse Fall: raised overhead, the crescent driven straight down under the body
  keys: [
    K(0, [-8, 20, -3], [0.3, 0.9, -0.3], { ...TUCK, tip: -4, e: [0, 0, 1] }),
    K(0.8, [-20, 26, -5], [0.25, 0.94, -0.45], { ...TUCK, tip: -16, e: [0, 0, 1] }),
    K(1, [-22, 26, -5], [0.24, 0.94, -0.5], { ...TUCK, tip: -20, e: [0, 0, 1] }),
    K(1.35, [6, 14, -2], [0.16, 0.6, 0.8], { ...TUCK, tip: 4, e: [0, 0, 1] }),
    K(1.7, [26, 4, 0], [0.1, -0.2, 0.98], { ...TUCK_HIGH, tip: 20, e: [0, -1, 0.2] }),
    K(2, [34, 0, 0], [0.08, -0.72, 0.68], { ...TUCK_HIGH, tip: 30, e: [0, -1, -0.3] }),
    K(2.4, [32, 0, 0], [0.08, -0.8, 0.58], { ease: "out", ...TUCK, tip: 26, e: [0, -1, -0.3] }),
    K(2.8, [16, -6, 0], [0.2, -0.6, 0.5], { ...TUCK, tip: 10, grip: 0.8, e: [0, -1, -0.3] }),
    { p: 3, loco: "fall" },
  ],
};

const sweep: TrackDef = { // [0, 10, 17, 40] Horizon Reap (round 11, lock + side): coiled deep right, one flat 260 degree reap right to left
  keys: [
    K(0, [6, 52, -4], A(112, 0.05), { crouch: 0.16, grip: 0.8 }),
    K(0.7, [4, 82, -8], A(146, 0.08), { crouch: 0.3 }),
    K(1, [3, 88, -9], A(154, 0.06), { crouch: 0.32 }),
    K(1.3, [12, 50, -2], A(92, LOW), { crouch: 0.36, fwd: 0.06, feet: STANCE.lunge }),
    K(1.65, [18, -4, 2], A(0, LOW), { crouch: 0.4, fwd: 0.1, feet: STANCE.lunge }),
    K(2, [22, -66, 5], A(-124, LOW), { crouch: 0.4, fwd: 0.12, feet: STANCE.lunge }),
    K(2.35, [24, -82, 6], A(-148, -0.12), { ease: "out", crouch: 0.4, fwd: 0.12, feet: STANCE.lunge }),
    K(2.7, [18, -72, 4], A(-138, -0.2), { crouch: 0.3, fwd: 0.06, grip: 0.8, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

export const SCYTHE_TRACKS: Record<string, TrackDef> = Object.fromEntries(
  Object.entries({
    "scythe.s1": s1, "scythe.s2": s2, "scythe.s3": s3, "scythe.s4": s4, "scythe.lunge": lunge, "scythe.reap": reap, "scythe.hook": hook, "scythe.sweep": sweep,
    "scythe.launcher": launcher, "scythe.throw": throwT, "scythe.charge": charge, "scythe.charge2": charge2,
    "scythe.a1": a1, "scythe.a2": a2, "scythe.a3": a3, "scythe.airSpin": airSpin, "scythe.plunge": plunge,
    "scythe.h1": h1, "scythe.h2": h2, "scythe.h3": h3, "scythe.hl": hl, "scythe.lh": lh, "scythe.llh": llh, "scythe.lllh": lllh,
    "scythe.heavyLauncher": heavyLauncher, "scythe.heavyToward": heavyToward, "scythe.airHeavy": airHeavy,
  }).map(([k, t]) => [k, { ...t, trailFrom: "scythe" as const }]),
);

/** Trail history (frames) per scythe move: long sweeps leave a long crescent, spins a short one, dashes stretch. */
export const SCYTHE_TRAIL_HIST: Record<string, number> = {
  "scythe.s1": 5.5, "scythe.s2": 5.5, "scythe.s3": 5.5, "scythe.s4": 6.5, "scythe.hook": 5, "scythe.lunge": 6, "scythe.sweep": 6.5,
  "scythe.reap": 3.2, "scythe.h3": 3.2, "scythe.charge2": 3.2, "scythe.airSpin": 3,
  "scythe.h1": 6, "scythe.h2": 6, "scythe.lh": 6, "scythe.lllh": 6, "scythe.heavyToward": 7, "scythe.plunge": 7,
};

// ---------------------------------------------------------------------------------------------
// Carry: how the reaper holds the scythe outside moves

/**
 * Standing (idle / strafe): upright at the right side, shaft vertical, the crescent above the head (the
 * iconic reaper silhouette). Moving or airborne: trailed low behind at arm's length, blade up.
 */
const CARRY_UPRIGHT: Pick<KeyDef, "shR" | "elR" | "wrR"> = { shR: { d: [0.6, -0.9, -0.2], e: [1, 0, 0] }, elR: [-105], wrR: [-80, 30, 0] };
const CARRY_TRAIL: Pick<KeyDef, "shR" | "elR" | "wrR"> = { shR: { d: [0.45, -0.42, -0.78], e: [0, 1, 0] }, elR: [-8], wrR: [0, 0, 0] };
const UPRIGHT_POSES = new Set<PoseName>(["idle", "strafe"]);
const carryCache = new Map<PoseName, PoseQuats>();
const CARRY_JOINTS = ["shR", "elR", "wrR"] as const;

/** Replaces the right arm of a locomotion pose with the scythe carry (hero space, so it follows the pose's torso). */
export function scytheCarry(out: PoseQuats, pose: PoseName): void {
  let q = carryCache.get(pose);
  if (!q) {
    const base = POSES[pose];
    q = toQuats({ torso: base.torso, ...(UPRIGHT_POSES.has(pose) ? CARRY_UPRIGHT : CARRY_TRAIL), ...IDLE_ARMS }, true);
    carryCache.set(pose, q);
  }
  for (const j of CARRY_JOINTS) (out[j] as Quaternion).copyFrom(q[j]);
  out.grip = 0;
}

/** Round 11: the scythe on the back leaves the right hand free: standing, it hangs relaxed instead of the sword carry held out. */
const STOWED_ARM: Pick<KeyDef, "shR" | "elR" | "wrR"> = { shR: { d: [0.28, -0.95, 0.12] }, elR: [-28], wrR: [0, 0, 0] };
const stowCache = new Map<PoseName, PoseQuats>();

/** Replaces the right arm of a standing pose (idle / strafe) with a relaxed empty hand; other poses keep their arm swing. */
export function scytheStowedArm(out: PoseQuats, pose: PoseName): void {
  if (!UPRIGHT_POSES.has(pose)) return;
  let q = stowCache.get(pose);
  if (!q) {
    q = toQuats({ torso: POSES[pose].torso, ...STOWED_ARM }, true);
    stowCache.set(pose, q);
  }
  for (const j of CARRY_JOINTS) (out[j] as Quaternion).copyFrom(q[j]);
}
