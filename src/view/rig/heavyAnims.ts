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
 * three turns in one unbroken motion (still turning through the gap, overspinning into the finish).
 *
 * Opus pass, impact timing: heavies carry an impact stop (HitDef.stop) that freezes the hero on the hit's
 * first active frame, so the CONTACT pose has to be there: the cocked hold ends at p 0.65 and the contact
 * key sits on p 0.85 (the view draws the hero one frame behind the sim, frame - 1 + alpha, so that is what the
 * frozen frame shows); before, the stop froze the blade / fist still cocked behind the head.
 */

// ---------------------------------------------------------------------------------------------
// Blade

const bh1: TrackDef = {
  // [0, 9, 14, 38] Dusk Hammer: a big right overhead-diagonal hammer strike. Opus pass: a deeper coil (torso
  // wound back and leaning away, weight on the back foot), then the whole body drives through into a low
  // lunge that HOLDS on impact (p 2 -> 2.45 barely moves: the hit stop reads in the pose too) before recovering.
  keys: [
    { p: 0, torso: [0, 50, -6], shR: { d: A(104, 0.6) }, elR: [-16], shL: { d: [-0.25, -0.35, 0.75] }, elL: [-45], grip: 0.35, crouch: 0.2, fwd: -0.04, feet: STANCE.wide },
    { p: 0.455, torso: [-12, 78, -12], shR: { d: [0.6, 0.82, -0.62] }, elR: [-14], grip: 0.8, shL: { d: [-0.3, -0.25, 0.85] }, elL: [-40], crouch: 0.3, fwd: -0.08, feet: STANCE.wide },
    { p: 0.65, torso: [-14, 82, -13], shR: { d: [0.56, 0.86, -0.66] }, elR: [-14], grip: 0.9, shL: { d: [-0.3, -0.25, 0.85] }, elL: [-40], crouch: 0.32, fwd: -0.08, feet: STANCE.wide },
    { p: 0.85, torso: [10, 30, -2], shR: { d: A(40, 0.1) }, elR: [0], grip: 0.4, shL: { d: [-0.4, -0.5, 0.4] }, elL: [-35], crouch: 0.36, fwd: 0.08, feet: STANCE.lunge },
    { p: 1.7, torso: [32, -34, 5], shR: { d: A(-60, -0.34) }, elR: [0], shL: { d: [-0.45, -0.5, -0.4] }, elL: [-25], crouch: 0.48, fwd: 0.18, feet: STANCE.lunge },
    { p: 2, torso: [38, -54, 6], shR: { d: A(-98, -0.5) }, elR: [0], shL: { d: [-0.4, -0.5, -0.55] }, elL: [-20], crouch: 0.52, fwd: 0.2, feet: STANCE.lunge },
    { p: 2.45, ease: "out", torso: [40, -60, 6], shR: { d: A(-110, -0.56) }, elR: [-8], shL: { d: [-0.35, -0.55, -0.65] }, elL: [-20], crouch: 0.54, fwd: 0.2, feet: STANCE.lunge },
    { p: 2.8, torso: [24, -46, 3], shR: { d: A(-100, -0.5) }, elR: [-12], shL: { d: [-0.3, -0.65, -0.4] }, elL: [-30], crouch: 0.36, fwd: 0.08, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const bh2: TrackDef = {
  // [0, 9, 14, 40] Night Hammer: backhand from the left, the opposite arc from Dusk Hammer; same coil / drive /
  // held-impact rhythm (Opus pass), weight thrown the other way.
  keys: [
    { p: 0, torso: [4, -48, -2], shR: { d: A(-100, -0.3) }, elR: [-14], shL: { d: [0.05, -0.7, 0.55] }, elL: [-55], grip: 0.35, crouch: 0.22, fwd: -0.04, feet: STANCE.wideR },
    { p: 0.455, torso: [-8, -78, -8], shR: { d: A(-128, -0.34) }, elR: [-12], grip: 0.8, shL: { d: [0.1, -0.6, 0.6] }, elL: [-60], crouch: 0.32, fwd: -0.08, feet: STANCE.wideR },
    { p: 0.65, torso: [-10, -82, -9], shR: { d: A(-134, -0.36) }, elR: [-12], grip: 0.9, shL: { d: [0.1, -0.6, 0.6] }, elL: [-60], crouch: 0.34, fwd: -0.08, feet: STANCE.wideR },
    { p: 0.85, torso: [12, -28, 0], shR: { d: A(-36, -0.02) }, elR: [0], grip: 0.4, shL: { d: [-0.2, -0.6, 0.3] }, elL: [-40], crouch: 0.38, fwd: 0.08, feet: STANCE.lunge },
    { p: 1.7, torso: [30, 32, 5], shR: { d: A(56, 0.32) }, elR: [0], shL: { d: [-0.45, -0.5, -0.3] }, elL: [-25], crouch: 0.48, fwd: 0.18, feet: STANCE.lunge },
    { p: 2, torso: [36, 54, 6], shR: { d: A(96, 0.42) }, elR: [0], shL: { d: [-0.4, -0.5, -0.5] }, elL: [-20], crouch: 0.52, fwd: 0.2, feet: STANCE.lunge },
    { p: 2.45, ease: "out", torso: [38, 60, 6], shR: { d: A(108, 0.46) }, elR: [-8], shL: { d: [-0.35, -0.55, -0.6] }, elL: [-20], crouch: 0.54, fwd: 0.2, feet: STANCE.lunge },
    { p: 2.8, torso: [24, 46, 3], shR: { d: A(100, 0.46) }, elR: [-12], shL: { d: [-0.3, -0.65, -0.4] }, elL: [-30], crouch: 0.36, fwd: 0.08, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const bh3: TrackDef = {
  // [0, 10, 16, 24, 30, 54] Sunset Maelstrom: three turns in one unbroken maelstrom (Opus pass). A deep coil,
  // the first low sweep (one turn in 6 frames), then the body KEEPS turning slowly through the gap while the
  // torso winds back against it, a rising second sweep, and an overspin that decelerates through the
  // recovery into a low, planted finish (1080 degrees in all, so it ends facing forward).
  keys: [
    { p: 0, torso: [16, -58, 4], shR: { d: A(-90, -0.14) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.3, feet: STANCE.wide },
    { p: 0.5, torso: [20, -80, 6], shR: { d: A(-118, -0.18) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.44, spin: -12, feet: STANCE.low },
    { p: 0.65, torso: [20, -84, 6], shR: { d: A(-122, -0.18) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.46, spin: -16, feet: STANCE.low },
    { p: 1.3, torso: [22, -10, -10], shR: { d: A(4, -0.14) }, elR: [-4], shL: { d: [-0.9, -0.25, -0.1] }, elL: [-10], crouch: 0.5, spin: 90, feet: STANCE.low },
    { p: 1.6, torso: [22, 30, -12], shR: { d: A(84, -0.12) }, elR: [0], shL: { d: [-0.95, -0.2, -0.3] }, elL: [-10], crouch: 0.5, spin: 215, feet: STANCE.low },
    { p: 2, torso: [20, 36, -12], shR: { d: A(96, -0.12) }, elR: [0], shL: { d: [-0.95, -0.2, -0.3] }, elL: [-10], crouch: 0.48, spin: 380, feet: STANCE.low },
    { p: 2.5, ease: "out", torso: [18, -36, -4], shR: { d: A(-60, 0) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], crouch: 0.44, spin: 455, feet: STANCE.low },
    { p: 2.75, torso: [16, -74, 0], shR: { d: A(-112, 0.08) }, elR: [-12], shL: { d: [0.12, -0.7, 0.5] }, elL: [-60], crouch: 0.4, spin: 490, feet: STANCE.low },
    { p: 3.3, torso: [12, -6, -10], shR: { d: A(0, 0.26) }, elR: [-4], shL: { d: [-0.88, -0.1, -0.1] }, elL: [-10], crouch: 0.26, spin: 590, feet: STANCE.square },
    { p: 3.6, torso: [6, 32, -14], shR: { d: A(84, 0.4) }, elR: [0], shL: { d: [-0.95, 0, -0.3] }, elL: [-10], crouch: 0.12, spin: 720, feet: STANCE.square },
    { p: 4, torso: [2, 36, -14], shR: { d: A(98, 0.44) }, elR: [0], shL: { d: [-0.95, 0, -0.3] }, elL: [-10], crouch: 0.08, spin: 870, feet: STANCE.square },
    { p: 4.35, ease: "out", torso: [26, 50, -4], shR: { d: A(128, -0.2) }, elR: [-10], shL: { d: [-0.6, -0.5, 0.2] }, elL: [-30], crouch: 0.46, spin: 1040, feet: STANCE.low },
    { p: 4.75, torso: [28, 44, -2], shR: { d: A(122, -0.34) }, elR: [-12], shL: { d: [-0.45, -0.7, 0.3] }, elL: [-30], crouch: 0.48, spin: 1072, feet: STANCE.low },
    { p: 5, loco: "idle", spin: 1080 },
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
    { p: 0.487, torso: [10, -66, -3], shR: { d: A(-122, -0.14) }, elR: [-12], grip: 0.55, shL: { d: [0.15, -0.6, 0.6] }, elL: [-55], crouch: 0.28, feet: STANCE.wideR },
    { p: 0.65, torso: [9, -70, -3], shR: { d: A(-128, -0.16) }, elR: [-12], grip: 0.6, shL: { d: [0.15, -0.6, 0.6] }, elL: [-55], crouch: 0.3, feet: STANCE.wideR },
    { p: 0.85, torso: [14, -22, 0], shR: { d: A(-40, -0.06) }, elR: [-6], grip: 0.3, shL: { d: [-0.25, -0.6, 0.3] }, elL: [-40], crouch: 0.3, feet: STANCE.wideR },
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
    { p: 0.487, torso: [34, 34, 0], shR: { d: [0.4, -0.85, -0.5] }, elR: [-6], grip: 0.55, shL: { d: [-0.3, -0.4, 0.75] }, elL: [-40], crouch: 0.42, feet: STANCE.wide },
    { p: 0.65, torso: [36, 36, 0], shR: { d: [0.36, -0.9, -0.54] }, elR: [-4], grip: 0.6, shL: { d: [-0.3, -0.4, 0.75] }, elL: [-40], crouch: 0.44, feet: STANCE.wide },
    { p: 0.85, torso: [18, 18, 0], shR: { d: [0.22, -0.4, 0.9] }, elR: [0], grip: 0.3, shL: { d: [-0.35, -0.55, 0.4] }, elL: [-40], crouch: 0.3, feet: STANCE.wide },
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
    { p: 0.455, torso: [-4, -70, -8], shR: { d: [-0.62, 0.75, -0.6] }, elR: [-12], grip: 0.85, crouch: 0.24, feet: STANCE.wideR },
    { p: 0.65, torso: [-6, -76, -10], shR: { d: [-0.55, 0.85, -0.65] }, elR: [-12], grip: 1, crouch: 0.27, feet: STANCE.wideR },
    { p: 0.85, torso: [10, -46, -6], shR: { d: A(-96, 0.5) }, elR: [-12], grip: 0.6, shL: { d: [0.25, -0.4, 0.75] }, elL: [-40], crouch: 0.32, feet: STANCE.wideR },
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
    { p: 0.52, torso: [40, 14, 0], shR: { d: [0.26, -0.95, 0.32] }, elR: [0], grip: 0.5, shL: { d: [-0.42, -0.5, 0.5] }, elL: [-30], crouch: 0.54, feet: STANCE.wide },
    { p: 0.65, torso: [42, 16, 0], shR: { d: [0.22, -0.97, 0.28] }, elR: [0], grip: 0.55, shL: { d: [-0.42, -0.5, 0.5] }, elL: [-30], crouch: 0.56, feet: STANCE.wide },
    { p: 0.85, torso: [16, 6, 0], shR: { d: [0.16, -0.15, 1] }, elR: [0], grip: 0.2, shL: { d: [-0.45, -0.6, 0.2] }, elL: [-30], crouch: 0.32, feet: STANCE.wide },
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
    { p: 0.52, torso: [-18, 54, -10], shR: { d: [0.45, 0.95, -0.5] }, elR: [-12], grip: 0.9, ...TUCK, tip: -18 },
    { p: 0.65, torso: [-21, 56, -10], shR: { d: [0.42, 0.98, -0.55] }, elR: [-12], grip: 1, ...TUCK, tip: -22 },
    { p: 0.85, torso: [6, 32, -4], shR: { d: A(84, 0.62) }, elR: [-10], grip: 0.6, ...TUCK, tip: 0 },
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
  // [0, 8, 12, 34] Dawn Crusher: a big right overhand. Opus pass: the fist cocks behind the ear with the
  // shoulder rolled back and weight on the back foot, then the whole body falls into it and holds the impact.
  trailFrom: "armR",
  keys: [
    G(0, { shR: { d: [0.52, 0.2, -0.66] }, elR: [-88], torso: [-6, 52, -8], crouch: 0.24, fwd: -0.04 }),
    G(0.487, { shR: { d: [0.46, 0.5, -0.66] }, elR: [-100], torso: [-14, 72, -10], crouch: 0.32, fwd: -0.08 }),
    G(0.65, { shR: { d: [0.42, 0.55, -0.66] }, elR: [-102], torso: [-16, 76, -10], crouch: 0.33, fwd: -0.08 }),
    G(0.85, { shR: { d: A(8, 0.16) }, elR: [-8], torso: [18, 8, 0], crouch: 0.38, fwd: 0.1, feet: STANCE.lunge }),
    G(2, { shR: { d: A(-6, -0.1) }, elR: [0], shL: { d: [-0.45, -0.35, -0.75] }, elL: [-20], torso: [38, -40, 6], crouch: 0.5, fwd: 0.2, feet: STANCE.lunge }),
    G(2.45, { ease: "out", shR: { d: A(-12, -0.16) }, elR: [-4], shL: { d: [-0.45, -0.35, -0.75] }, elL: [-20], torso: [40, -44, 6], crouch: 0.52, fwd: 0.2, feet: STANCE.lunge }),
    G(2.8, { shR: { d: A(-18, -0.18) }, elR: [-10], torso: [24, -32, 4], crouch: 0.34, fwd: 0.08, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gh2: TrackDef = {
  // [0, 8, 12, 36] Dusk Crusher: a big cross from the other side, same coil / drive / held impact (Opus pass).
  trailFrom: "armR",
  keys: [
    G(0, { shR: { d: [-0.5, -0.15, 0.5] }, elR: [-120], torso: [-4, -52, -6], crouch: 0.24, fwd: -0.04 }),
    G(0.487, { shR: { d: [-0.1, -0.2, 0.6] }, elR: [-128], torso: [-12, -72, -8], crouch: 0.32, fwd: -0.08 }),
    G(0.65, { shR: { d: [-0.05, -0.2, 0.6] }, elR: [-130], torso: [-14, -76, -8], crouch: 0.33, fwd: -0.08 }),
    G(0.85, { shR: { d: A(-4, 0.14) }, elR: [-8], torso: [18, -8, 0], crouch: 0.38, fwd: 0.1, feet: STANCE.lunge }),
    G(2, { shR: { d: A(10, -0.1) }, elR: [0], shL: { d: [-0.45, -0.35, -0.75] }, elL: [-20], torso: [38, 40, 6], crouch: 0.5, fwd: 0.2, feet: STANCE.lunge }),
    G(2.45, { ease: "out", shR: { d: A(14, -0.16) }, elR: [-4], shL: { d: [-0.45, -0.35, -0.75] }, elL: [-20], torso: [40, 44, 6], crouch: 0.52, fwd: 0.2, feet: STANCE.lunge }),
    G(2.8, { shR: { d: A(16, -0.18) }, elR: [-10], torso: [24, 32, 4], crouch: 0.34, fwd: 0.08, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gh3: TrackDef = {
  // [0, 9, 14, 22, 27, 50] Solar Maelstrom: a double-fisted lariat (Opus pass). The guard opens into both arms
  // flung wide so both fists sweep the circle, the body sinks low and leans into the turn, keeps turning
  // through the gap, rises through the second sweep and overspins into a low planted finish (1080 degrees).
  activeEase: "lin",
  trailFrom: "armR",
  keys: [
    G(0, { torso: [12, -54, 4], shR: { d: A(-88, 0) }, elR: [-40], crouch: 0.28, spin: -10 }),
    G(0.5, { torso: [16, -76, 6], shR: { d: A(-112, -0.05) }, elR: [-30], shL: { d: [-0.35, -0.2, 0.9] }, elL: [-60], crouch: 0.44, spin: -22, feet: STANCE.low }),
    G(0.65, { torso: [16, -80, 6], shR: { d: A(-116, -0.05) }, elR: [-26], shL: { d: [-0.35, -0.2, 0.9] }, elL: [-60], crouch: 0.46, spin: -26, feet: STANCE.low }),
    { p: 1.3, torso: [18, 18, -12], shR: { d: [0.96, 0.05, 0.2] }, elR: [-6], shL: { d: [-0.96, 0.05, -0.2] }, elL: [-6], crouch: 0.5, spin: 90, feet: STANCE.low },
    { p: 1.6, torso: [18, 26, -14], shR: { d: [0.97, 0.08, 0.15] }, elR: [-4], shL: { d: [-0.97, 0.08, -0.15] }, elL: [-4], crouch: 0.5, spin: 215, feet: STANCE.low },
    { p: 2, torso: [16, 28, -14], shR: { d: [0.97, 0.08, 0.1] }, elR: [-4], shL: { d: [-0.97, 0.08, -0.1] }, elL: [-4], crouch: 0.48, spin: 380, feet: STANCE.low },
    { p: 2.5, ease: "out", torso: [16, -30, -4], shR: { d: [0.6, -0.3, -0.6] }, elR: [-40], shL: { d: [-0.8, -0.2, 0.5] }, elL: [-30], crouch: 0.44, spin: 455, feet: STANCE.low },
    { p: 2.75, torso: [14, -66, 0], shR: { d: A(-104, 0) }, elR: [-30], shL: { d: [-0.7, -0.2, 0.6] }, elL: [-40], crouch: 0.4, spin: 490, feet: STANCE.low },
    { p: 3.3, torso: [10, 16, -12], shR: { d: [0.95, 0.25, 0.2] }, elR: [-6], shL: { d: [-0.95, 0.25, -0.2] }, elL: [-6], crouch: 0.26, spin: 590, feet: STANCE.square },
    { p: 3.6, torso: [4, 26, -14], shR: { d: [0.93, 0.34, 0.12] }, elR: [-4], shL: { d: [-0.93, 0.34, -0.12] }, elL: [-4], crouch: 0.12, spin: 720, feet: STANCE.square },
    { p: 4, torso: [0, 28, -14], shR: { d: [0.92, 0.38, 0.08] }, elR: [-4], shL: { d: [-0.92, 0.38, -0.08] }, elL: [-4], crouch: 0.08, spin: 870, feet: STANCE.square },
    G(4.35, { ease: "out", torso: [26, 44, -4], shR: { d: A(118, -0.25) }, elR: [-14], shL: { d: [-0.6, -0.4, 0.3] }, elL: [-40], crouch: 0.46, spin: 1040, feet: STANCE.low }),
    G(4.75, { torso: [26, 38, -2], shR: { d: A(110, -0.3) }, elR: [-18], crouch: 0.46, spin: 1072, feet: STANCE.low }),
    { p: 5, loco: "idle", spin: 1080 },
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
  trailFrom: "armR",
  keys: [
    G(0),
    G(0.487, { shR: { d: [0.44, -0.35, 0.3] }, elR: [-128], torso: [12, 30, 0], crouch: 0.24 }),
    G(0.65, { shR: { d: [0.42, -0.3, 0.32] }, elR: [-130], torso: [12, 32, 0], crouch: 0.26 }),
    G(0.85, { shR: { d: A(4, 0.1) }, elR: [-4], torso: [20, -18, 0], crouch: 0.3, fwd: 0.06, feet: STANCE.lunge }),
    G(2, { shR: { d: A(0, 0.05) }, elR: [0], shL: { d: [-0.4, -0.4, -0.6] }, elL: [-20], torso: [28, -34, 4], crouch: 0.36, fwd: 0.1, feet: STANCE.lunge }),
    G(2.5, { shR: { d: A(-8, -0.1) }, elR: [-10], torso: [22, -28, 3], crouch: 0.3, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gllh: TrackDef = {
  // [0, 8, 12, 38] Rising Haymaker: a bigger rising uppercut that launches the target higher
  trailFrom: "armR",
  keys: [
    G(0),
    G(0.585, { shR: { d: [0.32, -0.95, -0.2] }, elR: [-65], torso: [32, 28, 0], crouch: 0.5 }),
    G(0.65, { shR: { d: [0.3, -0.97, -0.18] }, elR: [-68], torso: [34, 30, 0], crouch: 0.52 }),
    G(0.85, { shR: { d: [0.12, 0.3, 0.94] }, elR: [-75], torso: [2, -12, 0], crouch: 0.14 }),
    G(1.7, { shR: { d: [0.08, 0.9, 0.4] }, elR: [-45], torso: [-16, -18, 0], crouch: -0.04 }),
    G(2, { shR: { d: [0.06, 1, 0.15] }, elR: [-15], torso: [-22, -20, 0], crouch: -0.08 }),
    G(2.5, { shR: { d: [0.1, 0.7, 0.5] }, elR: [-50], torso: [-8, -14, 0], crouch: 0.05 }),
    { p: 3, loco: "idle" },
  ],
};

const glllh: TrackDef = {
  // [0, 9, 14, 44] Horizon Crusher: the mix's final blow, both fists driving one huge straight
  trailFrom: "armR",
  keys: [
    G(0, { shR: { d: [0.4, -0.5, -0.05] }, elR: [-130], torso: [16, 34, 0], crouch: 0.3 }),
    G(0.52, { shR: { d: [0.42, -0.45, -0.15] }, elR: [-132], torso: [20, 42, 0], crouch: 0.36 }),
    G(0.65, { shR: { d: [0.43, -0.44, -0.16] }, elR: [-133], torso: [21, 44, 0], crouch: 0.38 }),
    G(0.85, { ease: "out", shR: { d: A(2, 0.08) }, elR: [0], shL: { d: [-0.45, -0.3, -0.78] }, elL: [-20], torso: [30, -24, 0], crouch: 0.42, fwd: 0.18, feet: STANCE.lunge }),
    G(2, { shR: { d: A(0, 0.06) }, elR: [0], shL: { d: [-0.45, -0.3, -0.78] }, elL: [-20], torso: [30, -24, 0], crouch: 0.4, fwd: 0.18, feet: STANCE.lunge }),
    G(2.5, { shR: { d: A(-6, -0.05) }, elR: [-12], shL: { d: [-0.4, -0.4, -0.5] }, elL: [-20], torso: [22, -20, 0], crouch: 0.3, fwd: 0.1, feet: STANCE.lunge }),
    { p: 3, loco: "idle" },
  ],
};

const gHeavyLauncher: TrackDef = {
  // [0, 8, 12, 42] Solar Ascension: a deeper crouch than Rising Sun, driven further overhead
  trailFrom: "armR",
  keys: [
    G(0),
    G(0.585, { shR: { d: [0.3, -0.97, -0.28] }, elR: [-55], torso: [36, 30, 0], crouch: 0.55 }),
    G(0.65, { shR: { d: [0.28, -1, -0.24] }, elR: [-58], torso: [38, 32, 0], crouch: 0.58 }),
    G(0.85, { shR: { d: [0.1, 0.4, 0.9] }, elR: [-65], torso: [0, -14, 0], crouch: 0.1 }),
    G(1.7, { shR: { d: [0.06, 0.92, 0.35] }, elR: [-35], torso: [-22, -20, 0], crouch: -0.08 }),
    G(2, { shR: { d: [0.04, 1, 0.08] }, elR: [-10], torso: [-28, -22, 0], crouch: -0.12 }),
    G(2.5, { shR: { d: [0.08, 0.75, 0.45] }, elR: [-45], torso: [-10, -16, 0], crouch: 0.02 }),
    { p: 3, loco: "idle" },
  ],
};

const gHeavyToward: TrackDef = {
  // [0, 4, 22, 44] Comet Crusher: a longer chamber than Comet Straight, driven the whole dash
  activeEase: "lin",
  trailFrom: "armR",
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
  trailFrom: "armR",
  keys: [
    { p: 0, ...GUARD, feet: undefined, ...TUCK },
    { p: 0.585, shR: { d: [0.22, 1, -0.28] }, elR: [-35], shL: { d: [-0.22, 1, -0.28] }, elL: [-35], torso: [-22, 0, 0], ...TUCK, tip: -12 },
    { p: 0.65, shR: { d: [0.2, 1, -0.3] }, elR: [-35], shL: { d: [-0.2, 1, -0.3] }, elL: [-35], torso: [-24, 0, 0], ...TUCK, tip: -14 },
    { p: 0.85, shR: { d: [0.14, 0.15, 0.98] }, elR: [-5], shL: { d: [-0.14, 0.15, 0.98] }, elL: [-5], torso: [24, 0, 0], ...TUCK_HIGH, tip: 24 },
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
  // [0, 3, 8, 30] Trigger Burst: a hard inward crunch (gathering the meter: knees bent, fists to the chest),
  // then the body EXPLODES open as the shockwave fires - up on the toes, chest and chin thrown back, both arms
  // flung wide and high - and hangs there before settling. Symmetric so it reads the same with any weapon.
  trail: false,
  activeEase: "lin",
  keys: [
    { p: 0, torso: [14, 0, 0], shR: { d: [0.3, -0.55, 0.65] }, elR: [-90], shL: { d: [-0.3, -0.55, 0.65] }, elL: [-90], crouch: 0.26, feet: STANCE.square },
    { p: 0.6, torso: [30, 0, 0], shR: { d: [0.22, -0.8, 0.5] }, elR: [-128], shL: { d: [-0.22, -0.8, 0.5] }, elL: [-128], crouch: 0.46, feet: STANCE.low },
    { p: 1, torso: [34, 0, 0], shR: { d: [0.2, -0.85, 0.45] }, elR: [-135], shL: { d: [-0.2, -0.85, 0.45] }, elL: [-135], crouch: 0.5, feet: STANCE.low },
    { p: 1.25, ease: "out", torso: [-22, 0, 0], shR: { d: [0.85, 0.5, -0.2] }, elR: [-4], shL: { d: [-0.85, 0.5, -0.2] }, elL: [-4], crouch: -0.12, feet: STANCE.low },
    { p: 2, torso: [-18, 0, 0], shR: { d: [0.82, 0.55, -0.15] }, elR: [-4], shL: { d: [-0.82, 0.55, -0.15] }, elL: [-4], crouch: -0.1, feet: STANCE.low },
    { p: 2.5, torso: [-4, 0, 0], shR: { d: [0.7, 0.1, 0.2] }, elR: [-20], shL: { d: [-0.7, 0.1, 0.2] }, elL: [-20], crouch: 0.08, feet: STANCE.wide },
    { p: 2.8, torso: [6, 0, 0], shR: { d: [0.45, -0.5, 0.5] }, elR: [-45], shL: { d: [-0.45, -0.5, 0.5] }, elL: [-45], crouch: 0.2, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

export const HEAVY_TRACKS: Record<string, TrackDef> = { ...blade, ...gauntlets, [BURST_MOVE.anim]: burstEscape };
