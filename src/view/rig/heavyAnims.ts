import { BURST_MOVE } from "../../combat/burst";
import type { V3 } from "./poses";
import { A, STANCE, TUCK, TUCK_HIGH, type KeyDef, type TrackDef } from "./trackKit";

/**
 * Pose tracks for the round-9 heavy movesets (blade + gauntlets heavy strings, light/heavy mixes, the
 * heavy launcher, heavyToward and the air heavy) plus the weapon-agnostic burst escape. Same rules as
 * moveAnims.ts / arsenalAnims.ts: `p` is a position in the move's anchor space from its frame data
 * (windup 0..1, active 1..2, recovery 2..3; a two-hit 360 ender runs windup/active/gap/active/recovery,
 * 0..5), arms in hero space. Heavies read as heavier than the light strings: a longer, deeper wind-up
 * (more crouch, more `grip` on the blade), a harder weight shift into the swing (bigger `fwd` / lunge
 * stance), and a slower, held follow-through. The 360 enders visibly spin (the `spin` channel) through
 * two full turns like Crescent Sweep / Spinning Backfist, just bigger.
 */

// ---------------------------------------------------------------------------------------------
// Blade

const bh1: TrackDef = {
  // [0, 9, 14, 38] Dusk Hammer: a big right overhead-diagonal hammer strike, weight driving forward
  keys: [
    { p: 0, torso: [6, 42, -4], shR: { d: A(100, 0.5) }, elR: [-14], shL: { d: [-0.25, -0.35, 0.75] }, elL: [-45], grip: 0.3, crouch: 0.16, feet: STANCE.wide },
    { p: 0.75, torso: [-2, 62, -8], shR: { d: [0.62, 0.8, -0.5] }, elR: [-12], grip: 0.7, shL: { d: [-0.3, -0.25, 0.85] }, elL: [-40], crouch: 0.24, feet: STANCE.wide },
    { p: 1, torso: [-4, 66, -9], shR: { d: [0.58, 0.85, -0.55] }, elR: [-12], grip: 0.8, shL: { d: [-0.3, -0.25, 0.85] }, elL: [-40], crouch: 0.26, feet: STANCE.wide },
    { p: 1.4, torso: [12, 20, 0], shR: { d: A(35, 0.05) }, elR: [0], grip: 0.3, shL: { d: [-0.4, -0.5, 0.4] }, elL: [-35], crouch: 0.32, fwd: 0.06, feet: STANCE.lunge },
    { p: 1.75, torso: [26, -32, 4], shR: { d: A(-58, -0.3) }, elR: [0], shL: { d: [-0.45, -0.5, -0.4] }, elL: [-25], crouch: 0.4, fwd: 0.1, feet: STANCE.lunge },
    { p: 2, torso: [30, -50, 5], shR: { d: A(-96, -0.42) }, elR: [0], shL: { d: [-0.4, -0.5, -0.55] }, elL: [-20], crouch: 0.42, fwd: 0.12, feet: STANCE.lunge },
    { p: 2.4, ease: "out", torso: [32, -58, 5], shR: { d: A(-112, -0.5) }, elR: [-10], shL: { d: [-0.35, -0.55, -0.65] }, elL: [-20], crouch: 0.44, fwd: 0.12, feet: STANCE.lunge },
    { p: 2.75, torso: [22, -46, 3], shR: { d: A(-102, -0.5) }, elR: [-12], shL: { d: [-0.3, -0.65, -0.4] }, elL: [-30], crouch: 0.34, fwd: 0.06, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const bh2: TrackDef = {
  // [0, 9, 14, 40] Night Hammer: backhand from the left, the opposite arc from Dusk Hammer
  keys: [
    { p: 0, torso: [8, -40, -2], shR: { d: A(-96, -0.35) }, elR: [-14], shL: { d: [0.05, -0.7, 0.55] }, elL: [-55], grip: 0.3, crouch: 0.18, feet: STANCE.wideR },
    { p: 0.75, torso: [8, -60, -6], shR: { d: A(-120, -0.4) }, elR: [-12], grip: 0.7, shL: { d: [0.1, -0.6, 0.6] }, elL: [-60], crouch: 0.26, feet: STANCE.wideR },
    { p: 1, torso: [7, -64, -7], shR: { d: A(-126, -0.42) }, elR: [-12], grip: 0.8, shL: { d: [0.1, -0.6, 0.6] }, elL: [-60], crouch: 0.28, feet: STANCE.wideR },
    { p: 1.4, torso: [14, -20, 0], shR: { d: A(-30, -0.05) }, elR: [0], grip: 0.3, shL: { d: [-0.2, -0.6, 0.3] }, elL: [-40], crouch: 0.34, fwd: 0.06, feet: STANCE.lunge },
    { p: 1.75, torso: [26, 30, 4], shR: { d: A(52, 0.3) }, elR: [0], shL: { d: [-0.45, -0.5, -0.3] }, elL: [-25], crouch: 0.4, fwd: 0.1, feet: STANCE.lunge },
    { p: 2, torso: [30, 50, 5], shR: { d: A(92, 0.4) }, elR: [0], shL: { d: [-0.4, -0.5, -0.5] }, elL: [-20], crouch: 0.42, fwd: 0.12, feet: STANCE.lunge },
    { p: 2.4, ease: "out", torso: [32, 58, 5], shR: { d: A(110, 0.48) }, elR: [-10], shL: { d: [-0.35, -0.55, -0.6] }, elL: [-20], crouch: 0.44, fwd: 0.12, feet: STANCE.lunge },
    { p: 2.75, torso: [22, 46, 3], shR: { d: A(100, 0.48) }, elR: [-12], shL: { d: [-0.3, -0.65, -0.4] }, elL: [-30], crouch: 0.34, fwd: 0.06, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const bh3: TrackDef = {
  // [0, 10, 16, 24, 30, 54] Sunset Maelstrom: two full spins, bigger and more explosive than Crescent Sweep
  keys: [
    { p: 0, torso: [14, -50, 0], shR: { d: A(-85, -0.12) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.26, feet: STANCE.wide },
    { p: 0.8, torso: [16, -68, -3], shR: { d: A(-110, -0.14) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.34, feet: STANCE.wide },
    { p: 1, torso: [16, -72, -3], shR: { d: A(-116, -0.14) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.36, feet: STANCE.wide },
    { p: 1.3, torso: [18, -8, 0], shR: { d: A(4, -0.1) }, elR: [-5], shL: { d: [-0.85, -0.3, -0.1] }, elL: [-10], crouch: 0.38, spin: 70, feet: STANCE.low },
    { p: 1.6, torso: [18, 30, 0], shR: { d: A(80, -0.08) }, elR: [0], shL: { d: [-0.95, -0.2, -0.3] }, elL: [-10], crouch: 0.38, spin: 190, feet: STANCE.low },
    { p: 2, torso: [16, 34, 0], shR: { d: A(94, -0.08) }, elR: [0], shL: { d: [-0.95, -0.2, -0.3] }, elL: [-10], crouch: 0.36, spin: 380, feet: STANCE.low },
    { p: 2.5, torso: [12, -44, 0], shR: { d: A(-68, 0.05) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.28, spin: 380, feet: STANCE.wide },
    { p: 3, torso: [12, -64, 0], shR: { d: A(-104, 0.1) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.24, spin: 380, feet: STANCE.wide },
    { p: 3.3, torso: [10, -5, 0], shR: { d: A(0, 0.24) }, elR: [-5], shL: { d: [-0.85, -0.2, -0.1] }, elL: [-10], crouch: 0.16, spin: 450, feet: STANCE.square },
    { p: 3.6, torso: [6, 30, 0], shR: { d: A(80, 0.34) }, elR: [0], shL: { d: [-0.95, -0.1, -0.3] }, elL: [-10], crouch: 0.06, spin: 570, feet: STANCE.square },
    { p: 4, torso: [2, 34, 0], shR: { d: A(96, 0.38) }, elR: [0], shL: { d: [-0.95, -0.1, -0.3] }, elL: [-10], crouch: 0.02, spin: 760, feet: STANCE.square },
    { p: 4.4, ease: "out", torso: [14, 46, 0], shR: { d: A(126, 0.14) }, elR: [-12], shL: { d: [-0.6, -0.5, 0.2] }, elL: [-30], crouch: 0.28, spin: 785, feet: STANCE.wide },
    { p: 4.8, torso: [12, 36, 0], shR: { d: A(112, -0.1) }, elR: [-12], shL: { d: [-0.4, -0.7, 0.3] }, elL: [-30], crouch: 0.22, spin: 765, feet: STANCE.wide },
    { p: 5, loco: "idle", spin: 760 },
  ],
};

const bhl: TrackDef = {
  // [0, 7, 11, 30] Night Follow: a quick horizontal follow-up after a heavy swing (light weight, fast)
  keys: [
    { p: 0, torso: [8, 30, -2], shR: { d: A(60, 0.1) }, elR: [-10], shL: { d: [-0.3, -0.5, 0.6] }, elL: [-40], crouch: 0.16, feet: STANCE.wide },
    { p: 0.7, torso: [8, 44, -3], shR: { d: A(78, 0.16) }, elR: [-10], shL: { d: [-0.3, -0.5, 0.6] }, elL: [-40], crouch: 0.2, feet: STANCE.wide },
    { p: 1, torso: [8, 48, -3], shR: { d: A(84, 0.18) }, elR: [-10], shL: { d: [-0.3, -0.5, 0.6] }, elL: [-40], crouch: 0.21, feet: STANCE.wide },
    { p: 1.4, torso: [12, -10, 0], shR: { d: A(-30, 0) }, elR: [-4], shL: { d: [-0.4, -0.55, 0.2] }, elL: [-35], crouch: 0.2, feet: STANCE.wide },
    { p: 1.75, torso: [14, -44, 2], shR: { d: A(-84, -0.1) }, elR: [0], shL: { d: [-0.35, -0.65, -0.4] }, elL: [-30], crouch: 0.2, feet: STANCE.wide },
    { p: 2, torso: [14, -56, 3], shR: { d: A(-100, -0.16) }, elR: [0], shL: { d: [-0.3, -0.7, -0.5] }, elL: [-30], crouch: 0.2, feet: STANCE.wide },
    { p: 2.4, ease: "out", torso: [10, -50, 2], shR: { d: A(-92, -0.2) }, elR: [-12], shL: { d: [-0.25, -0.72, -0.4] }, elL: [-30], crouch: 0.18, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const blh: TrackDef = {
  // [0, 8, 13, 36] Dusk Reversal: a wide reversing cut, picking up power from the light hit before it
  keys: [
    { p: 0, torso: [10, -50, 0], shR: { d: A(-100, -0.1) }, elR: [-12], shL: { d: [0.1, -0.65, 0.55] }, elL: [-55], grip: 0.3, crouch: 0.22, feet: STANCE.wideR },
    { p: 0.75, torso: [10, -66, -3], shR: { d: A(-122, -0.14) }, elR: [-12], grip: 0.55, shL: { d: [0.15, -0.6, 0.6] }, elL: [-55], crouch: 0.28, feet: STANCE.wideR },
    { p: 1, torso: [9, -70, -3], shR: { d: A(-128, -0.16) }, elR: [-12], grip: 0.6, shL: { d: [0.15, -0.6, 0.6] }, elL: [-55], crouch: 0.3, feet: STANCE.wideR },
    { p: 1.4, torso: [14, -22, 0], shR: { d: A(-40, -0.06) }, elR: [-6], grip: 0.3, shL: { d: [-0.25, -0.6, 0.3] }, elL: [-40], crouch: 0.3, feet: STANCE.wideR },
    { p: 1.75, torso: [18, 32, 3], shR: { d: A(64, 0.14) }, elR: [0], shL: { d: [-0.4, -0.55, -0.3] }, elL: [-25], crouch: 0.3, feet: STANCE.wide },
    { p: 2, torso: [18, 62, 4], shR: { d: A(102, 0.24) }, elR: [0], shL: { d: [-0.4, -0.5, -0.55] }, elL: [-20], crouch: 0.3, feet: STANCE.wide },
    { p: 2.4, ease: "out", torso: [16, 76, 5], shR: { d: A(120, 0.3) }, elR: [-12], shL: { d: [-0.35, -0.55, -0.65] }, elL: [-20], crouch: 0.28, feet: STANCE.wide },
    { p: 2.75, torso: [12, 60, 3], shR: { d: A(112, 0.28) }, elR: [-12], shL: { d: [-0.3, -0.65, -0.4] }, elL: [-30], crouch: 0.22, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const bllh: TrackDef = {
  // [0, 9, 14, 40] Rising Star Cleave: a big rising cleave that launches the target, more torque than Rising Cut
  keys: [
    { p: 0, torso: [26, 24, 0], shR: { d: [0.45, -0.78, -0.32] }, elR: [-12], shL: { d: [-0.25, -0.35, 0.75] }, elL: [-40], grip: 0.3, crouch: 0.32, feet: STANCE.wide },
    { p: 0.75, torso: [34, 34, 0], shR: { d: [0.4, -0.85, -0.5] }, elR: [-6], grip: 0.55, shL: { d: [-0.3, -0.4, 0.75] }, elL: [-40], crouch: 0.42, feet: STANCE.wide },
    { p: 1, torso: [36, 36, 0], shR: { d: [0.36, -0.9, -0.54] }, elR: [-4], grip: 0.6, shL: { d: [-0.3, -0.4, 0.75] }, elL: [-40], crouch: 0.44, feet: STANCE.wide },
    { p: 1.4, torso: [18, 18, 0], shR: { d: [0.22, -0.4, 0.9] }, elR: [0], grip: 0.3, shL: { d: [-0.35, -0.55, 0.4] }, elL: [-40], crouch: 0.3, feet: STANCE.wide },
    { p: 1.75, torso: [-6, 0, 0], shR: { d: [0, 0.6, 0.8] }, elR: [0], shL: { d: [-0.45, -0.65, -0.1] }, elL: [-30], crouch: 0.1, feet: STANCE.wide },
    { p: 2, torso: [-18, -12, 0], shR: { d: [-0.22, 1, 0.15] }, elR: [0], shL: { d: [-0.5, -0.65, -0.35] }, elL: [-25], crouch: -0.05, feet: STANCE.wide },
    { p: 2.4, ease: "out", torso: [-22, -14, 0], shR: { d: [-0.28, 1, -0.1] }, elR: [-12], shL: { d: [-0.5, -0.65, -0.4] }, elL: [-25], crouch: -0.08, feet: STANCE.wide },
    { p: 2.8, torso: [-8, -10, 0], shR: { d: [-0.15, 0.9, 0.15] }, elR: [-12], shL: { d: [-0.45, -0.7, -0.2] }, elL: [-30], crouch: 0.02, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const blllh: TrackDef = {
  // [0, 10, 16, 46] Starfall Requiem: the mix's final blow, a huge descending cross-cut, both hands driving it home
  keys: [
    { p: 0, torso: [2, -48, -5], shR: { d: A(-118, -0.5) }, elR: [-12], shL: { d: [0.15, -0.35, 0.8] }, elL: [-45], grip: 0.4, crouch: 0.16, feet: STANCE.wideR },
    { p: 0.7, torso: [-4, -70, -8], shR: { d: [-0.62, 0.75, -0.6] }, elR: [-12], grip: 0.85, crouch: 0.24, feet: STANCE.wideR },
    { p: 1, torso: [-6, -76, -10], shR: { d: [-0.55, 0.85, -0.65] }, elR: [-12], grip: 1, crouch: 0.27, feet: STANCE.wideR },
    { p: 1.4, torso: [10, -46, -6], shR: { d: A(-96, 0.5) }, elR: [-12], grip: 0.6, shL: { d: [0.25, -0.4, 0.75] }, elL: [-40], crouch: 0.32, feet: STANCE.wideR },
    { p: 1.75, torso: [24, 0, 0], shR: { d: A(-26, 0) }, elR: [0], grip: 0.2, shL: { d: [-0.35, -0.5, 0.35] }, elL: [-35], crouch: 0.4, fwd: 0.1, feet: STANCE.lunge },
    { p: 2, torso: [34, 40, 6], shR: { d: A(50, -0.4) }, elR: [0], shL: { d: [-0.45, -0.5, -0.4] }, elL: [-20], crouch: 0.48, fwd: 0.16, feet: STANCE.lunge },
    { p: 2.4, ease: "out", torso: [36, 66, 6], shR: { d: A(110, -0.58) }, elR: [-10], shL: { d: [-0.4, -0.45, -0.65] }, elL: [-20], crouch: 0.5, fwd: 0.16, feet: STANCE.lunge },
    { p: 2.75, torso: [26, 54, 4], shR: { d: A(102, -0.6) }, elR: [-12], shL: { d: [-0.35, -0.6, -0.5] }, elL: [-30], crouch: 0.4, fwd: 0.1, feet: STANCE.lunge },
    { p: 3, loco: "idle" },
  ],
};

const bHeavyLauncher: TrackDef = {
  // [0, 9, 14, 44] Lunar Ascension: a deeper crouch than Rising Moon, the blade driven further overhead
  keys: [
    { p: 0, torso: [28, 10, 0], shR: { d: [0.32, -0.92, 0.28] }, elR: [-6], shL: { d: [-0.3, -0.4, 0.7] }, elL: [-40], grip: 0.3, crouch: 0.38, feet: STANCE.wide },
    { p: 0.8, torso: [40, 14, 0], shR: { d: [0.26, -0.95, 0.32] }, elR: [0], grip: 0.5, shL: { d: [-0.42, -0.5, 0.5] }, elL: [-30], crouch: 0.54, feet: STANCE.wide },
    { p: 1, torso: [42, 16, 0], shR: { d: [0.22, -0.97, 0.28] }, elR: [0], grip: 0.55, shL: { d: [-0.42, -0.5, 0.5] }, elL: [-30], crouch: 0.56, feet: STANCE.wide },
    { p: 1.4, torso: [16, 6, 0], shR: { d: [0.16, -0.15, 1] }, elR: [0], grip: 0.2, shL: { d: [-0.45, -0.6, 0.2] }, elL: [-30], crouch: 0.32, feet: STANCE.wide },
    { p: 1.75, torso: [-10, -6, 0], shR: { d: [0.08, 0.7, 0.75] }, elR: [0], shL: { d: [-0.5, -0.6, -0.2] }, elL: [-25], crouch: 0.02, feet: STANCE.wide },
    { p: 2, torso: [-24, -12, 0], shR: { d: [0.05, 1, 0.1] }, elR: [0], shL: { d: [-0.5, -0.6, -0.4] }, elL: [-20], crouch: -0.1, feet: STANCE.wide },
    { p: 2.4, ease: "out", torso: [-28, -14, 0], shR: { d: [0.03, 1, -0.05] }, elR: [-10], shL: { d: [-0.5, -0.6, -0.45] }, elL: [-20], crouch: -0.12, feet: STANCE.wide },
    { p: 2.8, torso: [-10, -10, 0], shR: { d: [0.14, 0.85, 0.2] }, elR: [-12], shL: { d: [-0.45, -0.7, -0.2] }, elL: [-25], crouch: 0.02, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const bHeavyToward: TrackDef = {
  // [0, 5, 24, 46] Dusk Charge: a longer chamber, a two-handed driving lunge held through the whole dash
  activeEase: "lin",
  keys: [
    { p: 0, torso: [22, 28, 0], shR: { d: [0.4, -0.62, -0.5] }, elR: [-118], shL: { d: [-0.28, -0.4, 0.75] }, elL: [-30], grip: 0.3, crouch: 0.34, feet: STANCE.wide },
    { p: 0.7, torso: [30, 36, 0], shR: { d: [0.45, -0.55, -0.62] }, elR: [-128], grip: 0.6, shL: { d: [-0.3, -0.32, 0.82] }, elL: [-20], crouch: 0.42, feet: STANCE.wide },
    { p: 1, torso: [32, 38, 0], shR: { d: [0.46, -0.54, -0.64] }, elR: [-130], grip: 0.65, shL: { d: [-0.3, -0.32, 0.82] }, elL: [-20], crouch: 0.44, feet: STANCE.wide },
    { p: 1.08, ease: "out", torso: [38, -8, 0], shR: { d: [0.05, 0.02, 1] }, elR: [0], grip: 0.4, shL: { d: [-0.45, -0.12, -0.88] }, elL: [-8], crouch: 0.48, fwd: 0.22, feet: STANCE.lunge },
    { p: 2, torso: [36, -10, 0], shR: { d: [0.04, 0.01, 1] }, elR: [0], grip: 0.4, shL: { d: [-0.45, -0.12, -0.88] }, elL: [-8], crouch: 0.46, fwd: 0.22, feet: STANCE.lunge },
    { p: 2.3, torso: [28, -4, 0], shR: { d: [0.1, -0.1, 1] }, elR: [-12], grip: 0.15, shL: { d: [-0.4, -0.4, -0.6] }, elL: [-20], crouch: 0.38, fwd: 0.14, feet: STANCE.lunge },
    { p: 2.7, torso: [16, -14, 0], shR: { d: [0.42, -0.5, 0.5] }, elR: [-12], shL: { d: [-0.3, -0.9, 0.35] }, elL: [-25], crouch: 0.22, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const bAirHeavy: TrackDef = {
  // [0, 8, 13, 36] Twilight Meteor: a bigger overhead two-handed smash, diving harder than Meteor Fall
  keys: [
    { p: 0, torso: [-8, 42, -6], shR: { d: [0.5, 0.85, -0.3] }, elR: [-12], grip: 0.6, ...TUCK, tip: 0 },
    { p: 0.8, torso: [-18, 54, -10], shR: { d: [0.45, 0.95, -0.5] }, elR: [-12], grip: 0.9, ...TUCK, tip: -18 },
    { p: 1, torso: [-21, 56, -10], shR: { d: [0.42, 0.98, -0.55] }, elR: [-12], grip: 1, ...TUCK, tip: -22 },
    { p: 1.35, torso: [6, 32, -4], shR: { d: A(84, 0.62) }, elR: [-10], grip: 0.6, ...TUCK, tip: 0 },
    { p: 1.7, torso: [26, -6, 0], shR: { d: A(8, -0.28) }, elR: [0], grip: 0.15, ...TUCK_HIGH, tip: 19 },
    { p: 2, torso: [32, -36, 5], shR: { d: A(-80, -0.82) }, elR: [0], grip: 0, shL: { d: [-0.4, -0.3, -0.8] }, elL: [-20], ...TUCK_HIGH, tip: 26 },
    { p: 2.4, ease: "out", torso: [29, -42, 5], shR: { d: A(-101, -0.87) }, elR: [-12], shL: { d: [-0.4, -0.35, -0.8] }, elL: [-20], ...TUCK, tip: 22 },
    { p: 2.8, torso: [16, -22, 0], shR: { d: [0.3, -0.6, 0.3] }, elR: [-12], shL: { d: [-0.5, -0.4, -0.3] }, elL: [-30], ...TUCK, tip: 10 },
    { p: 3, loco: "fall" },
  ],
};

const blade: Record<string, TrackDef> = {
  "blade.h1": bh1, "blade.h2": bh2, "blade.h3": bh3, "blade.hl": bhl, "blade.lh": blh, "blade.llh": bllh, "blade.lllh": blllh,
  "blade.heavyLauncher": bHeavyLauncher, "blade.heavyToward": bHeavyToward, "blade.airHeavy": bAirHeavy,
};

// ---------------------------------------------------------------------------------------------
// Gauntlets

// Boxer guard, same numbers as arsenalAnims.ts's private GUARD (not exported there).
const GUARD = {
  torso: [10, -15, 0] as V3,
  shR: { d: [0.35, -0.55, 0.75] as V3 }, elR: [-115] as [number],
  shL: { d: [-0.3, -0.5, 0.8] as V3 }, elL: [-120] as [number],
  crouch: 0.2, feet: STANCE.boxer,
};
const G = (p: number, extra: Partial<KeyDef> = {}): KeyDef => ({ p, ...GUARD, ...extra });

const gh1: TrackDef = {
  // [0, 8, 12, 34] Dawn Crusher: a big right overhand, more wind-up than Rising Knuckle
  trailFrom: "fistR",
  keys: [
    G(0, { shR: { d: [0.5, 0.15, -0.65] }, elR: [-85], torso: [-2, 45, -6], crouch: 0.22 }),
    G(0.8, { shR: { d: [0.46, 0.4, -0.6] }, elR: [-95], torso: [-8, 58, -8], crouch: 0.26 }),
    G(1, { shR: { d: [0.42, 0.45, -0.6] }, elR: [-96], torso: [-10, 60, -8], crouch: 0.27 }),
    G(1.4, { shR: { d: A(6, 0.12) }, elR: [-8], torso: [18, 4, 0], crouch: 0.3, fwd: 0.08, feet: STANCE.lunge }),
    G(2, { shR: { d: A(-8, -0.08) }, elR: [0], shL: { d: [-0.45, -0.35, -0.75] }, elL: [-20], torso: [30, -36, 5], crouch: 0.38, fwd: 0.14, feet: STANCE.lunge }),
    G(2.5, { shR: { d: A(-18, -0.18) }, elR: [-10], torso: [24, -32, 4], crouch: 0.32, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gh2: TrackDef = {
  // [0, 8, 12, 36] Dusk Crusher: a big left-to-right cross, opposite the first
  trailFrom: "fistR",
  keys: [
    G(0, { shR: { d: [-0.5, -0.15, 0.5] }, elR: [-120], torso: [-2, -45, -6], crouch: 0.22 }),
    G(0.8, { shR: { d: [-0.05, -0.2, 0.6] }, elR: [-125], torso: [-6, -58, -8], crouch: 0.26 }),
    G(1, { shR: { d: [0, -0.2, 0.6] }, elR: [-126], torso: [-8, -60, -8], crouch: 0.27 }),
    G(1.4, { shR: { d: A(-4, 0.12) }, elR: [-8], torso: [18, -6, 0], crouch: 0.3, fwd: 0.08, feet: STANCE.lunge }),
    G(2, { shR: { d: A(8, -0.08) }, elR: [0], shL: { d: [-0.45, -0.35, -0.75] }, elL: [-20], torso: [30, 36, 5], crouch: 0.38, fwd: 0.14, feet: STANCE.lunge }),
    G(2.5, { shR: { d: A(16, -0.18) }, elR: [-10], torso: [24, 32, 4], crouch: 0.32, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gh3: TrackDef = {
  // [0, 9, 14, 22, 27, 50] Solar Maelstrom: a full double-spin haymaker, bigger than Spinning Backfist
  activeEase: "lin",
  trailFrom: "fistR",
  keys: [
    G(0, { torso: [10, -48, 0], shR: { d: A(-84, 0) }, elR: [-40], spin: -18 }),
    G(0.8, { torso: [10, -62, 0], shR: { d: A(-104, 0) }, elR: [-30], spin: -26 }),
    G(1, { torso: [10, -66, 0], shR: { d: A(-110, 0) }, elR: [-25], spin: -30 }),
    G(1.3, { torso: [10, 20, 0], shR: { d: A(76, 0.08) }, elR: [-10], spin: 60, feet: STANCE.square }),
    G(1.6, { torso: [8, 32, 0], shR: { d: A(92, 0.1) }, elR: [-8], spin: 190, feet: STANCE.square }),
    G(2, { torso: [8, 36, 0], shR: { d: A(98, 0.1) }, elR: [-8], spin: 380, feet: STANCE.square }),
    G(2.5, { torso: [6, -46, 0], shR: { d: A(-70, 0) }, elR: [-30], spin: 380, feet: STANCE.wide }),
    G(3, { torso: [6, -60, 0], shR: { d: A(-100, 0) }, elR: [-25], spin: 380, feet: STANCE.wide }),
    G(3.3, { torso: [8, 0, 0], shR: { d: A(0, 0.2) }, elR: [-5], spin: 450, feet: STANCE.square }),
    G(3.6, { torso: [4, 34, 0], shR: { d: A(88, 0.28) }, elR: [0], spin: 570, feet: STANCE.square }),
    G(4, { torso: [0, 38, 0], shR: { d: A(100, 0.3) }, elR: [0], spin: 760, feet: STANCE.square }),
    G(4.4, { ease: "out", torso: [12, 48, 0], shR: { d: A(126, 0.1) }, elR: [-12], spin: 785, feet: STANCE.wide }),
    G(4.8, { torso: [10, 38, 0], shR: { d: A(114, -0.1) }, elR: [-12], spin: 765, feet: STANCE.wide }),
    { p: 5, loco: "idle", spin: 760 },
  ],
};

const ghl: TrackDef = {
  // [0, 6, 10, 28] Dawn Follow: a quick follow-up jab after a heavy
  trailFrom: "fistR",
  keys: [
    G(0),
    G(0.8, { shR: { d: [0.42, -0.5, 0.4] }, elR: [-120], torso: [10, 22, 0] }),
    G(1, { shR: { d: [0.4, -0.5, 0.42] }, elR: [-122], torso: [10, 24, 0] }),
    G(1.45, { shR: { d: A(2, 0.1) }, elR: [0], torso: [16, -20, 0], crouch: 0.22 }),
    G(2, { shR: { d: A(2, 0.1) }, elR: [0], torso: [16, -20, 0], crouch: 0.22 }),
    G(2.5),
    { p: 3, loco: "idle" },
  ],
};

const glh: TrackDef = {
  // [0, 7, 11, 34] Dusk Cross: a heavy cross thrown behind the light jab that opened it up
  trailFrom: "fistR",
  keys: [
    G(0),
    G(0.75, { shR: { d: [0.44, -0.35, 0.3] }, elR: [-128], torso: [12, 30, 0], crouch: 0.24 }),
    G(1, { shR: { d: [0.42, -0.3, 0.32] }, elR: [-130], torso: [12, 32, 0], crouch: 0.26 }),
    G(1.4, { shR: { d: A(4, 0.1) }, elR: [-4], torso: [20, -18, 0], crouch: 0.3, fwd: 0.06, feet: STANCE.lunge }),
    G(2, { shR: { d: A(0, 0.05) }, elR: [0], shL: { d: [-0.4, -0.4, -0.6] }, elL: [-20], torso: [28, -34, 4], crouch: 0.36, fwd: 0.1, feet: STANCE.lunge }),
    G(2.5, { shR: { d: A(-8, -0.1) }, elR: [-10], torso: [22, -28, 3], crouch: 0.3, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gllh: TrackDef = {
  // [0, 8, 12, 38] Rising Haymaker: a bigger rising uppercut that launches the target higher
  trailFrom: "fistR",
  keys: [
    G(0),
    G(0.9, { shR: { d: [0.32, -0.95, -0.2] }, elR: [-65], torso: [32, 28, 0], crouch: 0.5 }),
    G(1, { shR: { d: [0.3, -0.97, -0.18] }, elR: [-68], torso: [34, 30, 0], crouch: 0.52 }),
    G(1.35, { shR: { d: [0.12, 0.3, 0.94] }, elR: [-75], torso: [2, -12, 0], crouch: 0.14 }),
    G(1.7, { shR: { d: [0.08, 0.9, 0.4] }, elR: [-45], torso: [-16, -18, 0], crouch: -0.04 }),
    G(2, { shR: { d: [0.06, 1, 0.15] }, elR: [-15], torso: [-22, -20, 0], crouch: -0.08 }),
    G(2.5, { shR: { d: [0.1, 0.7, 0.5] }, elR: [-50], torso: [-8, -14, 0], crouch: 0.05 }),
    { p: 3, loco: "idle" },
  ],
};

const glllh: TrackDef = {
  // [0, 9, 14, 44] Horizon Crusher: the mix's final blow, both fists driving one huge straight
  trailFrom: "fistR",
  keys: [
    G(0, { shR: { d: [0.4, -0.5, -0.05] }, elR: [-130], torso: [16, 34, 0], crouch: 0.3 }),
    G(0.8, { shR: { d: [0.42, -0.45, -0.15] }, elR: [-132], torso: [20, 42, 0], crouch: 0.36 }),
    G(1, { shR: { d: [0.43, -0.44, -0.16] }, elR: [-133], torso: [21, 44, 0], crouch: 0.38 }),
    G(1.35, { ease: "out", shR: { d: A(2, 0.08) }, elR: [0], shL: { d: [-0.45, -0.3, -0.78] }, elL: [-20], torso: [30, -24, 0], crouch: 0.42, fwd: 0.18, feet: STANCE.lunge }),
    G(2, { shR: { d: A(0, 0.06) }, elR: [0], shL: { d: [-0.45, -0.3, -0.78] }, elL: [-20], torso: [30, -24, 0], crouch: 0.4, fwd: 0.18, feet: STANCE.lunge }),
    G(2.5, { shR: { d: A(-6, -0.05) }, elR: [-12], shL: { d: [-0.4, -0.4, -0.5] }, elL: [-20], torso: [22, -20, 0], crouch: 0.3, fwd: 0.1, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gHeavyLauncher: TrackDef = {
  // [0, 8, 12, 42] Solar Ascension: a deeper crouch than Rising Sun, driven further overhead
  trailFrom: "fistR",
  keys: [
    G(0),
    G(0.9, { shR: { d: [0.3, -0.97, -0.28] }, elR: [-55], torso: [36, 30, 0], crouch: 0.55 }),
    G(1, { shR: { d: [0.28, -1, -0.24] }, elR: [-58], torso: [38, 32, 0], crouch: 0.58 }),
    G(1.35, { shR: { d: [0.1, 0.4, 0.9] }, elR: [-65], torso: [0, -14, 0], crouch: 0.1 }),
    G(1.7, { shR: { d: [0.06, 0.92, 0.35] }, elR: [-35], torso: [-22, -20, 0], crouch: -0.08 }),
    G(2, { shR: { d: [0.04, 1, 0.08] }, elR: [-10], torso: [-28, -22, 0], crouch: -0.12 }),
    G(2.5, { shR: { d: [0.08, 0.75, 0.45] }, elR: [-45], torso: [-10, -16, 0], crouch: 0.02 }),
    { p: 3, loco: "idle" },
  ],
};

const gHeavyToward: TrackDef = {
  // [0, 4, 22, 44] Comet Crusher: a longer chamber than Comet Straight, driven the whole dash
  activeEase: "lin",
  trailFrom: "fistR",
  keys: [
    G(0, { shR: { d: [0.42, -0.55, -0.15] }, elR: [-134], torso: [22, 44, 0], crouch: 0.4 }),
    G(1, { shR: { d: [0.44, -0.5, -0.2] }, elR: [-136], torso: [24, 48, 0], crouch: 0.44 }),
    G(1.1, { ease: "out", shR: { d: A(0, 0.06) }, elR: [0], shL: { d: [-0.48, -0.28, -0.82] }, elL: [-18], torso: [32, -32, 0], crouch: 0.46, fwd: 0.22, feet: STANCE.lunge }),
    G(2, { shR: { d: A(0, 0.06) }, elR: [0], shL: { d: [-0.48, -0.28, -0.82] }, elL: [-18], torso: [32, -32, 0], crouch: 0.44, fwd: 0.22, feet: STANCE.lunge }),
    G(2.5, { shR: { d: A(-6, -0.05) }, elR: [-12], shL: { d: [-0.4, -0.4, -0.5] }, elL: [-20], torso: [22, -22, 0], crouch: 0.32, fwd: 0.1, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gAirHeavy: TrackDef = {
  // [0, 9, 14, 34] Sky Crusher: both fists driven down together, bigger than Sky Hammer
  trailFrom: "fistR",
  keys: [
    { p: 0, ...GUARD, feet: undefined, ...TUCK },
    { p: 0.9, shR: { d: [0.22, 1, -0.28] }, elR: [-35], shL: { d: [-0.22, 1, -0.28] }, elL: [-35], torso: [-22, 0, 0], ...TUCK, tip: -12 },
    { p: 1, shR: { d: [0.2, 1, -0.3] }, elR: [-35], shL: { d: [-0.2, 1, -0.3] }, elL: [-35], torso: [-24, 0, 0], ...TUCK, tip: -14 },
    { p: 1.4, shR: { d: [0.14, 0.15, 0.98] }, elR: [-5], shL: { d: [-0.14, 0.15, 0.98] }, elL: [-5], torso: [24, 0, 0], ...TUCK_HIGH, tip: 24 },
    { p: 2, shR: { d: [0.12, -0.75, 0.65] }, elR: [0], shL: { d: [-0.12, -0.75, 0.65] }, elL: [0], torso: [40, 0, 0], ...TUCK_HIGH, tip: 34 },
    { p: 2.5, shR: { d: [0.2, -0.5, 0.4] }, elR: [-15], shL: { d: [-0.2, -0.5, 0.4] }, elL: [-15], torso: [24, 0, 0], ...TUCK, tip: 15 },
    { p: 3, loco: "fall" },
  ],
};

const gauntlets: Record<string, TrackDef> = {
  "gauntlets.h1": gh1, "gauntlets.h2": gh2, "gauntlets.h3": gh3, "gauntlets.hl": ghl, "gauntlets.lh": glh, "gauntlets.llh": gllh, "gauntlets.lllh": glllh,
  "gauntlets.heavyLauncher": gHeavyLauncher, "gauntlets.heavyToward": gHeavyToward, "gauntlets.airHeavy": gAirHeavy,
};

// ---------------------------------------------------------------------------------------------
// Burst escape (weapon-agnostic)

const burstEscape: TrackDef = {
  // [0, 3, 8, 30] Trigger Burst: a hard inward flinch (gathering the meter), then both arms thrown wide
  // as the shockwave fires; symmetric so it reads the same whatever is in the hero's hands.
  trail: false,
  activeEase: "lin",
  keys: [
    { p: 0, torso: [10, 0, 0], shR: { d: [0.35, -0.6, 0.55] }, elR: [-70], shL: { d: [-0.35, -0.6, 0.55] }, elL: [-70], crouch: 0.22, feet: STANCE.square },
    { p: 0.6, torso: [22, 0, 0], shR: { d: [0.3, -0.85, 0.3] }, elR: [-100], shL: { d: [-0.3, -0.85, 0.3] }, elL: [-100], crouch: 0.4, feet: STANCE.square },
    { p: 1, torso: [26, 0, 0], shR: { d: [0.28, -0.9, 0.2] }, elR: [-110], shL: { d: [-0.28, -0.9, 0.2] }, elL: [-110], crouch: 0.46, feet: STANCE.square },
    { p: 1.3, ease: "out", torso: [-14, 0, 0], shR: { d: [0.9, 0.2, -0.2] }, elR: [-5], shL: { d: [-0.9, 0.2, -0.2] }, elL: [-5], crouch: -0.05, feet: STANCE.low },
    { p: 2, torso: [-10, 0, 0], shR: { d: [0.92, 0.25, -0.15] }, elR: [-5], shL: { d: [-0.92, 0.25, -0.15] }, elL: [-5], crouch: 0, feet: STANCE.low },
    { p: 2.6, torso: [4, 0, 0], shR: { d: [0.5, -0.4, 0.5] }, elR: [-40], shL: { d: [-0.5, -0.4, 0.5] }, elL: [-40], crouch: 0.15, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

export const HEAVY_TRACKS: Record<string, TrackDef> = { ...blade, ...gauntlets, [BURST_MOVE.anim]: burstEscape };
