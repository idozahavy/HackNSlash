import { Vector3 } from "@babylonjs/core";
import type { MoveDef } from "../../combat/types";
import { ITEMS, SPELLS } from "../../combat/decks";
import { BLADE_MOVES } from "../../combat/moves/blade";
import { GAUNTLET_MOVES } from "../../combat/moves/gauntlets";
import { REACTIONS } from "../../combat/reactions";
import { ARSENAL_TRACKS } from "./arsenalAnims";
import { HEAVY_TRACKS } from "./heavyAnims";
import { WHIP_TRACKS } from "./whipAnims";
import { WHIP_MOVES } from "../../combat/moves/whip";
import { GRAPPLE_TRACKS } from "./grappleAnims";
import { SCYTHE_TRACKS } from "./scytheAnims";
import { SCYTHE_MOVES } from "../../combat/moves/scythe";
import { BURST_MOVE } from "../../combat/burst";
import { JOINTS, POSE_QUATS, SCALARS, blendPose, clonePose, copyPose, toQuats, type Aim, type Joint, type PoseDef, type PoseQuats, type V3 } from "./poses";
import { A, EASE, IDLE_ARMS, STANCE, TRAIL_LEGS, TUCK, TUCK_HIGH, type KeyDef, type TrackDef } from "./trackKit";

/**
 * Attack pose tracks, one per MoveDef `anim` key.
 *
 * Timing comes from the move's frame data, never from seconds: a move's frames are cut at its hit
 * windows into anchors [0, hit0.from, hit0.to, hit1.from, ..., frames] and a key's `p` is a
 * position in that anchor space (0..1 windup, 1..2 first active window, 2..3 the gap or recovery,
 * ...). Retuning frame data in blade.ts therefore keeps swings on their active frames.
 * Active segments are time-remapped with a fast-out curve so the blade snaps into the hit and
 * slows through the follow-through; windup keys hold near the cocked pose (anticipation).
 *
 * Arm keys are in the hips frame ("hero space": x right, y up, z forward), so a key says where the
 * blade points regardless of torso twist. `feet` plants both feet with a two-bone leg IK.
 */

interface BuiltKey { p: number; ease: (t: number) => number; q: PoseQuats }
export interface Track {
  keys: BuiltKey[];
  activeEase: (t: number) => number;
  trail: boolean;
  trailFrom: "blade" | "fistR" | "fistL" | "armR" | "armL" | "whip" | "scythe";
  stabs: { seg: number; chamber: PoseQuats; extend: PoseQuats[]; alt: PoseQuats[] | null } | null;
}

const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------------------------
// Tracks. Comments give the anchor layout; p = 1 is the first hit's `from`.

const s1: TrackDef = { // [0, 6, 10, 26] right-to-left descending cut
  keys: [
    { p: 0, torso: [8, 40, -3], shR: { d: A(85, 0.2) }, elR: [-12], ...IDLE_ARMS, crouch: 0.12, feet: STANCE.wide },
    { p: 0.75, torso: [6, 58, -5], shR: { d: A(108, 0.38) }, elR: [-12], shL: { d: [-0.3, -0.45, 0.8] }, elL: [-50], crouch: 0.17, feet: STANCE.wide },
    { p: 1, torso: [5, 64, -6], shR: { d: A(116, 0.44) }, elR: [-12], shL: { d: [-0.3, -0.45, 0.8] }, elL: [-50], crouch: 0.18, feet: STANCE.wide },
    { p: 1.4, torso: [12, 28, 0], shR: { d: A(50, 0.14) }, elR: [-10], shL: { d: [-0.35, -0.5, 0.6] }, elL: [-45], crouch: 0.2, feet: STANCE.wide },
    { p: 1.75, torso: [16, -18, 2], shR: { d: A(-25, -0.08) }, elR: [-2], shL: { d: [-0.4, -0.6, 0.1] }, elL: [-40], crouch: 0.22, feet: STANCE.wide },
    { p: 2, torso: [18, -46, 4], shR: { d: A(-78, -0.2) }, elR: [0], shL: { d: [-0.35, -0.65, -0.4] }, elL: [-35], crouch: 0.23, feet: STANCE.wide },
    { p: 2.35, ease: "out", torso: [20, -60, 4], shR: { d: A(-118, -0.34) }, elR: [-12], shL: { d: [-0.25, -0.7, -0.6] }, elL: [-30], crouch: 0.25, feet: STANCE.wide },
    { p: 2.65, torso: [16, -54, 2], shR: { d: A(-112, -0.42) }, elR: [-12], shL: { d: [-0.25, -0.75, -0.5] }, elL: [-30], crouch: 0.22, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const s2: TrackDef = { // [0, 6, 10, 26] left-to-right backhand, flat and slightly rising
  keys: [
    { p: 0, torso: [10, -42, 0], shR: { d: A(-95, -0.08) }, elR: [-12], shL: { d: [0.05, -0.75, 0.5] }, elL: [-60], crouch: 0.17, feet: STANCE.wideR },
    { p: 0.75, torso: [10, -58, 2], shR: { d: A(-118, -0.14) }, elR: [-12], shL: { d: [0.1, -0.7, 0.55] }, elL: [-70], crouch: 0.2, feet: STANCE.wideR },
    { p: 1, torso: [8, -64, 3], shR: { d: A(-126, -0.16) }, elR: [-12], shL: { d: [0.1, -0.7, 0.55] }, elL: [-70], crouch: 0.21, feet: STANCE.wideR },
    { p: 1.4, torso: [12, -25, 0], shR: { d: A(-48, -0.08) }, elR: [-12], shL: { d: [-0.2, -0.7, 0.3] }, elL: [-50], crouch: 0.22, feet: STANCE.wideR },
    { p: 1.75, torso: [14, 20, -2], shR: { d: A(32, 0.02) }, elR: [-2], shL: { d: [-0.45, -0.6, -0.2] }, elL: [-35], crouch: 0.22, feet: STANCE.wideR },
    { p: 2, torso: [14, 48, -3], shR: { d: A(84, 0.1) }, elR: [0], shL: { d: [-0.45, -0.55, -0.5] }, elL: [-30], crouch: 0.22, feet: STANCE.wideR },
    { p: 2.35, ease: "out", torso: [12, 60, -4], shR: { d: A(120, 0.22) }, elR: [-12], shL: { d: [-0.4, -0.6, -0.55] }, elL: [-30], crouch: 0.22, feet: STANCE.wideR },
    { p: 2.65, torso: [10, 54, -3], shR: { d: A(112, 0.08) }, elR: [-12], shL: { d: [-0.4, -0.65, -0.45] }, elL: [-30], crouch: 0.2, feet: STANCE.wideR },
    { p: 3, loco: "idle" },
  ],
};

const s3: TrackDef = { // [0, 7, 11, 28] rising cut from low right to high left
  keys: [
    { p: 0, torso: [22, 22, 0], shR: { d: [0.45, -0.75, -0.3] }, elR: [-12], ...IDLE_ARMS, crouch: 0.28, feet: STANCE.wide },
    { p: 0.75, torso: [30, 32, 0], shR: { d: [0.42, -0.8, -0.48] }, elR: [-6], shL: { d: [-0.3, -0.4, 0.75] }, elL: [-40], crouch: 0.38, feet: STANCE.wide },
    { p: 1, torso: [32, 34, 0], shR: { d: [0.38, -0.85, -0.5] }, elR: [-4], shL: { d: [-0.3, -0.4, 0.75] }, elL: [-40], crouch: 0.4, feet: STANCE.wide },
    { p: 1.4, torso: [16, 16, 0], shR: { d: [0.25, -0.42, 0.88] }, elR: [0], shL: { d: [-0.35, -0.55, 0.4] }, elL: [-40], crouch: 0.26, feet: STANCE.wide },
    { p: 1.75, torso: [-4, 0, 0], shR: { d: [0.02, 0.5, 0.88] }, elR: [0], shL: { d: [-0.45, -0.65, -0.1] }, elL: [-30], crouch: 0.1, feet: STANCE.wide },
    { p: 2, torso: [-14, -10, 0], shR: { d: [-0.2, 0.95, 0.3] }, elR: [0], shL: { d: [-0.5, -0.65, -0.35] }, elL: [-25], crouch: 0, feet: STANCE.wide },
    { p: 2.35, ease: "out", torso: [-18, -12, 0], shR: { d: [-0.25, 1, -0.08] }, elR: [-12], shL: { d: [-0.5, -0.65, -0.4] }, elL: [-25], crouch: -0.03, feet: STANCE.wide },
    { p: 2.65, torso: [-10, -8, 0], shR: { d: [-0.2, 0.9, 0.1] }, elR: [-12], shL: { d: [-0.45, -0.7, -0.2] }, elL: [-30], crouch: 0.02, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const s4: TrackDef = { // [0, 10, 15, 44] big descending cleave across 240 degrees, stepping in
  keys: [
    { p: 0, torso: [4, 45, -5], shR: { d: A(118, 0.55) }, elR: [-12], shL: { d: [-0.2, -0.3, 0.8] }, elL: [-50], grip: 0.5, crouch: 0.14, feet: STANCE.wide },
    { p: 0.7, torso: [-2, 68, -8], shR: { d: [0.68, 0.78, -0.55] }, elR: [-12], grip: 1, crouch: 0.22, feet: STANCE.wide },
    { p: 1, torso: [-5, 74, -10], shR: { d: [0.6, 0.88, -0.62] }, elR: [-12], grip: 1, crouch: 0.25, feet: STANCE.wide },
    { p: 1.3, torso: [8, 46, -6], shR: { d: A(96, 0.55) }, elR: [-12], grip: 0.6, shL: { d: [-0.3, -0.4, 0.8] }, elL: [-40], crouch: 0.3, feet: STANCE.wide },
    { p: 1.6, torso: [22, 2, 0], shR: { d: A(28, 0.02) }, elR: [0], grip: 0.2, shL: { d: [-0.45, -0.55, 0.3] }, elL: [-35], crouch: 0.38, fwd: 0.08, feet: STANCE.lunge },
    { p: 1.85, torso: [30, -38, 4], shR: { d: A(-52, -0.34) }, elR: [0], grip: 0, shL: { d: [-0.5, -0.5, -0.4] }, elL: [-25], crouch: 0.44, fwd: 0.14, feet: STANCE.lunge },
    { p: 2, torso: [34, -58, 6], shR: { d: A(-108, -0.52) }, elR: [0], shL: { d: [-0.45, -0.45, -0.6] }, elL: [-20], crouch: 0.46, fwd: 0.16, feet: STANCE.lunge },
    { p: 2.4, ease: "out", torso: [36, -66, 6], shR: { d: A(-124, -0.6) }, elR: [-10], shL: { d: [-0.4, -0.45, -0.7] }, elL: [-20], crouch: 0.48, fwd: 0.16, feet: STANCE.lunge },
    { p: 2.75, torso: [26, -52, 4], shR: { d: A(-112, -0.62) }, elR: [-12], shL: { d: [-0.35, -0.6, -0.5] }, elL: [-30], crouch: 0.4, fwd: 0.1, feet: STANCE.lunge },
    { p: 3, loco: "idle" },
  ],
};

const lunge: TrackDef = { // [0, 6, 14, 30] dash in with the blade trailing low, then a rising cut
  keys: [
    { p: 0, torso: [26, 24, 0], shR: { d: [0.5, -0.55, -0.5] }, elR: [-10], shL: { d: [-0.3, -0.45, 0.7] }, elL: [-35], crouch: 0.28, feet: STANCE.lunge },
    { p: 0.6, torso: [38, 34, 0], shR: { d: [0.55, -0.5, -0.62] }, elR: [-5], shL: { d: [-0.35, -0.35, 0.8] }, elL: [-30], crouch: 0.38, fwd: 0.1, feet: STANCE.lunge },
    { p: 1, torso: [40, 38, 0], shR: { d: [0.6, -0.45, -0.58] }, elR: [-4], shL: { d: [-0.35, -0.35, 0.8] }, elL: [-30], crouch: 0.4, fwd: 0.12, feet: STANCE.lunge },
    { p: 1.35, torso: [32, 10, 0], shR: { d: A(62, -0.22) }, elR: [0], shL: { d: [-0.4, -0.5, 0.2] }, elL: [-30], crouch: 0.36, fwd: 0.1, feet: STANCE.lunge },
    { p: 1.7, torso: [24, -24, 0], shR: { d: A(-18, 0.12) }, elR: [0], shL: { d: [-0.45, -0.55, -0.3] }, elL: [-25], crouch: 0.3, fwd: 0.06, feet: STANCE.lunge },
    { p: 2, torso: [18, -44, 0], shR: { d: A(-70, 0.36) }, elR: [0], shL: { d: [-0.4, -0.55, -0.5] }, elL: [-25], crouch: 0.26, feet: STANCE.lunge },
    { p: 2.4, ease: "out", torso: [14, -50, 0], shR: { d: A(-96, 0.46) }, elR: [-12], shL: { d: [-0.35, -0.6, -0.5] }, elL: [-30], crouch: 0.24, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const sweep: TrackDef = { // [0, 8, 14, 20, 26, 46] two full spins: a low one, then a higher rising one
  keys: [
    { p: 0, torso: [12, -45, 0], shR: { d: A(-75, -0.1) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], crouch: 0.22, feet: STANCE.wide },
    { p: 0.8, torso: [14, -62, -2], shR: { d: A(-102, -0.12) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], crouch: 0.3, feet: STANCE.wide },
    { p: 1, torso: [14, -65, -2], shR: { d: A(-106, -0.12) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], crouch: 0.32, feet: STANCE.wide },
    { p: 1.3, torso: [16, -10, 0], shR: { d: A(0, -0.1) }, elR: [-5], shL: { d: [-0.8, -0.3, -0.1] }, elL: [-10], crouch: 0.34, spin: 60, feet: STANCE.low },
    { p: 1.6, torso: [16, 25, 0], shR: { d: A(72, -0.08) }, elR: [0], shL: { d: [-0.9, -0.2, -0.3] }, elL: [-10], crouch: 0.34, spin: 175, feet: STANCE.low },
    { p: 2, torso: [14, 30, 0], shR: { d: A(86, -0.08) }, elR: [0], shL: { d: [-0.9, -0.2, -0.3] }, elL: [-10], crouch: 0.32, spin: 360, feet: STANCE.low },
    { p: 2.5, torso: [10, -40, 0], shR: { d: A(-62, 0.05) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], crouch: 0.25, spin: 360, feet: STANCE.wide },
    { p: 3, torso: [10, -58, 0], shR: { d: A(-96, 0.1) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], crouch: 0.22, spin: 360, feet: STANCE.wide },
    { p: 3.3, torso: [8, -5, 0], shR: { d: A(0, 0.22) }, elR: [-5], shL: { d: [-0.8, -0.2, -0.1] }, elL: [-10], crouch: 0.15, spin: 430, feet: STANCE.square },
    { p: 3.6, torso: [4, 25, 0], shR: { d: A(72, 0.32) }, elR: [0], shL: { d: [-0.9, -0.1, -0.3] }, elL: [-10], crouch: 0.06, spin: 545, feet: STANCE.square },
    { p: 4, torso: [0, 30, 0], shR: { d: A(88, 0.36) }, elR: [0], shL: { d: [-0.9, -0.1, -0.3] }, elL: [-10], crouch: 0.02, spin: 720, feet: STANCE.square },
    { p: 4.4, ease: "out", torso: [12, 42, 0], shR: { d: A(118, 0.12) }, elR: [-12], shL: { d: [-0.6, -0.5, 0.2] }, elL: [-30], crouch: 0.26, spin: 742, feet: STANCE.wide },
    { p: 4.8, torso: [10, 32, 0], shR: { d: A(104, -0.1) }, elR: [-12], shL: { d: [-0.4, -0.7, 0.3] }, elL: [-30], crouch: 0.2, spin: 725, feet: STANCE.wide },
    { p: 5, loco: "idle", spin: 720 },
  ],
};

const flurry: TrackDef = { // [0, 8, 44, 48, 52, 64] rapid stabs (every 4 frames), then a lunging finisher thrust
  activeEase: "lin",
  stabs: {
    seg: 1,
    chamber: { p: 0, torso: [16, 26, 0], shR: { d: [0.38, -0.68, -0.55], e: [1, 0, 0] }, elR: [-128], shL: { d: [-0.3, -0.4, 0.8] }, elL: [-30], crouch: 0.26, feet: STANCE.wide },
    extend: { p: 0, torso: [22, -12, 0], shR: { d: [0.06, 0.04, 1], e: [1, 0, 0] }, elR: [0], shL: { d: [-0.4, -0.45, -0.6] }, elL: [-20], crouch: 0.3, fwd: 0.06, feet: STANCE.wide },
    star: [[0.1, 0.14], [0.26, -0.04], [-0.14, 0.02], [0.18, 0.24], [-0.02, -0.12], [0.3, 0.1], [-0.1, 0.2], [0.14, -0.14], [0.04, 0.06]],
  },
  keys: [
    { p: 0, torso: [14, 20, 0], shR: { d: [0.4, -0.6, -0.45], e: [1, 0, 0] }, elR: [-115], ...IDLE_ARMS, crouch: 0.2, feet: STANCE.wide },
    { p: 0.8, torso: [16, 28, 0], shR: { d: [0.38, -0.68, -0.55], e: [1, 0, 0] }, elR: [-128], shL: { d: [-0.3, -0.4, 0.8] }, elL: [-30], crouch: 0.26, feet: STANCE.wide },
    { p: 1, torso: [16, 26, 0], shR: { d: [0.38, -0.68, -0.55], e: [1, 0, 0] }, elR: [-128], shL: { d: [-0.3, -0.4, 0.8] }, elL: [-30], crouch: 0.26, feet: STANCE.wide },
    { p: 2, torso: [16, 26, 0], shR: { d: [0.38, -0.68, -0.55], e: [1, 0, 0] }, elR: [-128], shL: { d: [-0.3, -0.4, 0.8] }, elL: [-30], crouch: 0.26, feet: STANCE.wide },
    { p: 2.6, torso: [10, 48, 0], shR: { d: [0.5, -0.45, -0.75], e: [1, 0, 0] }, elR: [-130], shL: { d: [-0.3, -0.3, 0.85] }, elL: [-25], crouch: 0.32, feet: STANCE.wide },
    { p: 3, torso: [9, 52, 0], shR: { d: [0.52, -0.42, -0.78], e: [1, 0, 0] }, elR: [-132], shL: { d: [-0.3, -0.3, 0.85] }, elL: [-25], crouch: 0.34, feet: STANCE.wide },
    { p: 3.4, torso: [32, -12, 0], shR: { d: [0.04, 0.08, 1], e: [1, 0, 0] }, elR: [0], shL: { d: [-0.45, -0.3, -0.8] }, elL: [-10], crouch: 0.44, fwd: 0.2, feet: STANCE.lunge },
    { p: 4, torso: [34, -15, 0], shR: { d: [0.02, 0.05, 1], e: [1, 0, 0] }, elR: [0], shL: { d: [-0.45, -0.3, -0.8] }, elL: [-10], crouch: 0.46, fwd: 0.24, feet: STANCE.lunge },
    { p: 4.5, torso: [24, -10, 0], shR: { d: [0.1, -0.05, 1], e: [1, 0, 0] }, elR: [-12], shL: { d: [-0.4, -0.5, -0.5] }, elL: [-20], crouch: 0.34, fwd: 0.12, feet: STANCE.lunge },
    { p: 5, loco: "idle" },
  ],
};

const thrust: TrackDef = { // [0, 4, 17, 38] Comet Thrust: chamber, then a full-length lunge held through the dash
  activeEase: "lin",
  keys: [
    { p: 0, torso: [24, 30, 0], shR: { d: [0.42, -0.6, -0.55], e: [1, 0, 0] }, elR: [-122], shL: { d: [-0.3, -0.35, 0.8] }, elL: [-30], crouch: 0.3, feet: STANCE.wide },
    { p: 0.7, torso: [32, 38, 0], shR: { d: [0.46, -0.55, -0.66], e: [1, 0, 0] }, elR: [-130], shL: { d: [-0.3, -0.3, 0.85] }, elL: [-20], crouch: 0.38, feet: STANCE.wide },
    { p: 1, torso: [33, 39, 0], shR: { d: [0.47, -0.54, -0.68], e: [1, 0, 0] }, elR: [-131], shL: { d: [-0.3, -0.3, 0.85] }, elL: [-20], crouch: 0.4, feet: STANCE.wide },
    { p: 1.12, ease: "out", torso: [36, -6, 0], shR: { d: [0.05, 0.03, 1], e: [1, 0, 0] }, elR: [0], shL: { d: [-0.45, -0.15, -0.88] }, elL: [-8], crouch: 0.44, fwd: 0.2, feet: STANCE.lunge },
    { p: 2, torso: [34, -8, 0], shR: { d: [0.04, 0.02, 1], e: [1, 0, 0] }, elR: [0], shL: { d: [-0.45, -0.15, -0.88] }, elL: [-8], crouch: 0.42, fwd: 0.2, feet: STANCE.lunge },
    { p: 2.3, torso: [26, -2, 0], shR: { d: [0.1, -0.08, 1], e: [1, 0, 0] }, elR: [-14], shL: { d: [-0.4, -0.4, -0.6] }, elL: [-20], crouch: 0.35, fwd: 0.12, feet: STANCE.lunge },
    { p: 2.7, torso: [15, -12, 0], shR: { d: [0.45, -0.5, 0.5] }, elR: [-12], ...IDLE_ARMS, crouch: 0.2, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const launcher: TrackDef = { // [0, 7, 12, 40] Rising Moon: deep crouch, blade low in front, then straight up
  keys: [
    { p: 0, torso: [24, 10, 0], shR: { d: [0.3, -0.9, 0.3] }, elR: [-6], ...IDLE_ARMS, crouch: 0.3, feet: STANCE.wide },
    { p: 0.8, torso: [35, 14, 0], shR: { d: [0.25, -0.92, 0.35] }, elR: [0], shL: { d: [-0.4, -0.5, 0.5] }, elL: [-30], crouch: 0.46, feet: STANCE.wide },
    { p: 1, torso: [36, 15, 0], shR: { d: [0.22, -0.95, 0.3] }, elR: [0], shL: { d: [-0.4, -0.5, 0.5] }, elL: [-30], crouch: 0.48, feet: STANCE.wide },
    { p: 1.35, torso: [16, 5, 0], shR: { d: [0.16, -0.2, 1] }, elR: [0], shL: { d: [-0.45, -0.6, 0.2] }, elL: [-30], crouch: 0.3, feet: STANCE.wide },
    { p: 1.7, torso: [-6, -5, 0], shR: { d: [0.08, 0.62, 0.8] }, elR: [0], shL: { d: [-0.5, -0.6, -0.2] }, elL: [-25], crouch: 0.08, feet: STANCE.wide },
    { p: 2, torso: [-18, -10, 0], shR: { d: [0.05, 1, 0.2] }, elR: [0], shL: { d: [-0.5, -0.6, -0.35] }, elL: [-20], crouch: -0.04, feet: STANCE.wide },
    { p: 2.35, ease: "out", torso: [-22, -12, 0], shR: { d: [0.03, 1, 0.04] }, elR: [-10], shL: { d: [-0.5, -0.6, -0.4] }, elL: [-20], crouch: -0.06, feet: STANCE.wide },
    { p: 2.8, torso: [-8, -8, 0], shR: { d: [0.12, 0.85, 0.2] }, elR: [-12], shL: { d: [-0.45, -0.7, -0.2] }, elL: [-25], crouch: 0.05, feet: STANCE.wide },
    { p: 3, loco: "idle" },
  ],
};

const throwT: TrackDef = { // [0, 9, 12, 32] Orbit Blade: frisbee wind (blade cocked flat behind), sidearm release
  trail: false,
  keys: [
    // edge hint straight up: the elbow then folds in the horizontal plane, cocking the blade level behind
    { p: 0, torso: [10, -35, 0], shR: { d: A(-50, 0.05), e: [0, 1, 0] }, elR: [-70], shL: { d: [0.15, -0.65, 0.6] }, elL: [-60], crouch: 0.15, feet: STANCE.wideR },
    { p: 0.8, torso: [8, -60, -4], shR: { d: A(-70, 0.05), e: [0, 1, 0] }, elR: [-100], shL: { d: [-0.3, -0.5, 0.7] }, elL: [-40], crouch: 0.2, feet: STANCE.wideR },
    { p: 1, torso: [8, -64, -4], shR: { d: A(-75, 0.05), e: [0, 1, 0] }, elR: [-106], shL: { d: [-0.3, -0.5, 0.7] }, elL: [-40], crouch: 0.21, feet: STANCE.wideR },
    { p: 1.5, torso: [15, -5, 0], shR: { d: A(20, 0.08), e: [0, 1, 0] }, elR: [-30], shL: { d: [-0.4, -0.6, 0.1] }, elL: [-40], crouch: 0.2, feet: STANCE.wideR },
    { p: 2, torso: [18, 30, 2], shR: { d: A(58, 0.06), e: [0, 1, 0] }, elR: [0], shL: { d: [-0.45, -0.6, -0.3] }, elL: [-30], crouch: 0.2, feet: STANCE.wideR },
    { p: 2.4, ease: "out", torso: [15, 40, 2], shR: { d: A(80, -0.1), e: [0, 1, 0] }, elR: [-10], shL: { d: [-0.4, -0.6, -0.3] }, elL: [-30], crouch: 0.18, feet: STANCE.wideR },
    { p: 3, loco: "idle" },
  ],
};

const charge: TrackDef = { // [0, 12, 17, 46 | 54] Eclipse Breaker: two-handed overhead, driven into the ground
  keys: [
    { p: 0, torso: [-4, 12, -2], shR: { d: [0.25, 0.8, -0.3] }, elR: [-12], grip: 0.9, crouch: 0.2, feet: STANCE.wide },
    { p: 0.7, torso: [-16, 5, 0], shR: { d: [0.08, 1, -0.45] }, elR: [-12], grip: 1, crouch: 0.16, feet: STANCE.wide },
    { p: 1, torso: [-19, 5, 0], shR: { d: [0.06, 1, -0.56] }, elR: [-12], grip: 1, crouch: 0.18, feet: STANCE.wide },
    { p: 1.3, torso: [0, 3, 0], shR: { d: [0.05, 0.9, 0.45] }, elR: [-8], grip: 1, crouch: 0.24, feet: STANCE.wide },
    { p: 1.65, torso: [26, 0, 0], shR: { d: [0.04, 0.12, 1] }, elR: [0], grip: 1, crouch: 0.36, fwd: 0.08, feet: STANCE.lunge },
    { p: 2, torso: [42, 0, 0], shR: { d: [0.03, -0.6, 0.8] }, elR: [0], grip: 1, crouch: 0.5, fwd: 0.18, feet: STANCE.lunge },
    { p: 2.4, ease: "out", torso: [44, 0, 0], shR: { d: [0.03, -0.68, 0.72] }, elR: [0], grip: 1, crouch: 0.52, fwd: 0.18, feet: STANCE.lunge },
    { p: 2.75, torso: [30, -5, 0], shR: { d: [0.2, -0.6, 0.6] }, elR: [-10], grip: 0.4, crouch: 0.36, fwd: 0.1, feet: STANCE.lunge },
    { p: 3, loco: "idle" },
  ],
};

/** Air copies of the ground cuts: same arm arcs, legs tucked, a slight body pitch into the swing. */
function airOf(t: TrackDef, tipAt: (p: number) => number): TrackDef {
  return {
    ...t,
    keys: t.keys.map(({ feet: _f, ...k }) => (k.loco ? { ...k, loco: "fall" as const } : { ...k, ...TUCK, crouch: 0, fwd: 0, tip: tipAt(k.p) })),
  };
}

const a1 = airOf(s1, (p) => (p < 1 ? -6 : p <= 2 ? 8 : 4));
const a2 = airOf(s2, (p) => (p < 1 ? -4 : p <= 2 ? 6 : 3));

const a3: TrackDef = { // [0, 7, 11, 32] Meteor Fall: overhead diagonal smash, body pitching forward
  keys: [
    { p: 0, torso: [-5, 40, -5], shR: { d: [0.55, 0.8, -0.3] }, elR: [-12], grip: 0.4, ...TUCK, tip: 0 },
    { p: 0.8, torso: [-14, 50, -8], shR: { d: [0.5, 0.9, -0.5] }, elR: [-12], grip: 0.8, ...TUCK, tip: -14 },
    { p: 1, torso: [-17, 52, -8], shR: { d: [0.48, 0.92, -0.56] }, elR: [-12], grip: 0.9, ...TUCK, tip: -18 },
    { p: 1.35, torso: [5, 30, -4], shR: { d: A(80, 0.6) }, elR: [-10], grip: 0.5, ...TUCK, tip: 0 },
    { p: 1.7, torso: [25, -5, 0], shR: { d: A(10, -0.25) }, elR: [0], grip: 0.2, ...TUCK_HIGH, tip: 18 },
    { p: 2, torso: [34, -34, 4], shR: { d: A(-80, -0.8) }, elR: [0], grip: 0, shL: { d: [-0.4, -0.3, -0.8] }, elL: [-20], ...TUCK_HIGH, tip: 28 },
    { p: 2.4, ease: "out", torso: [30, -40, 4], shR: { d: A(-100, -0.85) }, elR: [-12], shL: { d: [-0.4, -0.35, -0.8] }, elL: [-20], ...TUCK, tip: 24 },
    { p: 2.8, torso: [14, -20, 0], shR: { d: [0.3, -0.6, 0.3] }, elR: [-12], shL: { d: [-0.5, -0.4, -0.3] }, elL: [-30], ...TUCK, tip: 8 },
    { p: 3, loco: "fall" },
  ],
};

const airSpin: TrackDef = { // [0, 6, 34, 42] Whirling Star: three flat spins with the blade held wide
  activeEase: "lin",
  keys: [
    { p: 0, torso: [10, -45, 0], shR: { d: A(-80, -0.05) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], ...TUCK, tip: 0 },
    { p: 0.8, torso: [12, -60, 0], shR: { d: A(-104, -0.05) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], ...TUCK, spin: -10, tip: 4 },
    { p: 1, torso: [12, -62, 0], shR: { d: A(-110, 0) }, elR: [-12], shL: { d: [0.1, -0.7, 0.5] }, elL: [-60], ...TUCK, spin: -15, tip: 6 },
    { p: 1.1, torso: [10, 20, 0], shR: { d: A(76, -0.05) }, elR: [0], shL: { d: [-0.9, 0, -0.3] }, elL: [-5], ...TUCK_HIGH, spin: 60, tip: 10 },
    { p: 2, torso: [10, 24, 0], shR: { d: A(80, -0.05) }, elR: [0], shL: { d: [-0.9, 0, -0.3] }, elL: [-5], ...TUCK_HIGH, spin: 1080, tip: 10 },
    { p: 2.4, ease: "out", torso: [10, 36, 0], shR: { d: A(106, -0.1) }, elR: [-12], shL: { d: [-0.6, -0.4, 0] }, elL: [-20], ...TUCK, spin: 1112, tip: 6 },
    { p: 3, loco: "fall", spin: 1080 },
  ],
};

const plunge: TrackDef = { // [0, 6, 90, 90] Falling Star: hop, blade overhead, then straight down under the feet
  activeEase: "lin",
  keys: [
    { p: 0, torso: [-8, 0, 0], shR: { d: [0.12, 1, -0.2] }, elR: [-12], grip: 1, ...TUCK, tip: -6 },
    { p: 0.8, torso: [-15, 0, 0], shR: { d: [0.06, 1, -0.42] }, elR: [-12], grip: 1, ...TUCK, tip: -14 },
    { p: 1, torso: [-16, 0, 0], shR: { d: [0.05, 1, -0.45] }, elR: [-12], grip: 1, ...TUCK, tip: -15 },
    { p: 1.04, ease: "out", torso: [24, 0, 0], shR: { d: [0.02, -1, 0.28] }, elR: [0], grip: 1, ...TRAIL_LEGS, tip: 14 },
    { p: 2, torso: [26, 0, 0], shR: { d: [0.02, -1, 0.26] }, elR: [0], grip: 1, ...TRAIL_LEGS, tip: 16 },
  ],
};

/** Plunge landing, timed by frames since touchdown: [0, landHit.to, landRecovery]. */
const plungeLand: TrackDef = {
  trail: false,
  keys: [
    { p: 0, torso: [46, 0, 0], shR: { d: [0.02, -0.82, 0.58] }, elR: [0], grip: 1, crouch: 0.62, feet: STANCE.low },
    { p: 1, torso: [48, 0, 0], shR: { d: [0.02, -0.84, 0.55] }, elR: [0], grip: 1, crouch: 0.64, feet: STANCE.low },
    { p: 1.6, torso: [34, -4, 0], shR: { d: [0.12, -0.72, 0.5] }, elR: [-10], grip: 0.6, crouch: 0.44, feet: STANCE.low },
    { p: 2, loco: "idle" },
  ],
};

export const TRACK_DEFS: Record<string, TrackDef> = {
  "blade.s1": s1, "blade.s2": s2, "blade.s3": s3, "blade.s4": s4, "blade.lunge": lunge, "blade.sweep": sweep,
  "blade.flurry": flurry, "blade.thrust": thrust, "blade.launcher": launcher, "blade.throw": throwT, "blade.charge": charge,
  "blade.a1": a1, "blade.a2": a2, "blade.a3": a3, "blade.airSpin": airSpin, "blade.plunge": plunge,
};

// ---------------------------------------------------------------------------------------------
// Stances outside moves (charge levels, guard, hurt).

const CHARGE_DEFS: KeyDef[] = [
  // level 0: blade trailing low behind, weight down
  { p: 0, torso: [18, 36, 0], shR: { d: [0.5, -0.6, -0.62] }, elR: [-8], shL: { d: [-0.25, -0.35, 0.8] }, elL: [-35], crouch: 0.3, feet: STANCE.wide },
  // level 1: blade swung up level behind the shoulder
  { p: 0, torso: [14, 52, -4], shR: { d: [0.82, 0.08, -0.62] }, elR: [-12], shL: { d: [-0.3, -0.2, 0.85] }, elL: [-20], crouch: 0.34, feet: STANCE.wide },
  // level 2: two hands, raised overhead, ready for the overhead breaker
  { p: 0, torso: [-10, 22, -3], shR: { d: [0.3, 0.92, -0.5] }, elR: [-12], grip: 0.9, crouch: 0.26, feet: STANCE.wide },
];
// Guard: blade held crosswise at chin height, flat toward the attacker, tip raised to the left (the
// edge hint folds the elbow in the horizontal plane); left fist braced at the chest.
const GUARD_DEF: KeyDef = { p: 0, torso: [6, -12, 0], shR: { d: [0.8, 0.05, 0.6], e: [0, 1, -0.4] }, elR: [-135], shL: { d: [-0.45, -0.55, 0.7] }, elL: [-105], crouch: 0.26, feet: STANCE.wide };
const HURT_DEF: KeyDef = { p: 0, torso: [-18, 10, 6], shR: { d: [0.8, -0.4, -0.3] }, elR: [-12], shL: { d: [-0.8, -0.2, 0.1] }, elL: [-30], crouch: 0.2, feet: STANCE.wideR };
// Guard broken: reeling back, sword arm flung out behind, off balance.
const STAGGER_DEF: KeyDef = { p: 0, torso: [-24, -20, 8], shR: { d: [0.85, 0.3, -0.45] }, elR: [-10], shL: { d: [-0.75, 0.45, 0.35] }, elL: [-40], crouch: 0.22, feet: STANCE.wideR };
// Knocked into the air: bent back, arms and legs thrown forward.
const BLOWN_DEF: KeyDef = { p: 0, torso: [-30, 0, 0], head: [22, 0, 0], shR: { d: [0.7, 0.55, 0.45] }, elR: [-15], shL: { d: [-0.7, 0.6, 0.35] }, elL: [-30], hipR: { d: [0.12, -0.6, 0.8] }, knR: [60], hipL: { d: [-0.12, -0.85, 0.5] }, knL: [40], tip: -35 };
// Lying on the back (tip -88: hips +z faces the sky, +y runs along the floor toward the head),
// hips dropped to the floor, sword arm flung out beside the head, one knee up.
const DOWN_DEF: KeyDef = { p: 0, tip: -88, crouch: 1.86, torso: [4, 0, 0], head: [8, 30, 0], shR: { d: [0.65, 0.6, -0.2] }, elR: [-20], shL: { d: [-0.8, -0.35, -0.15] }, elL: [-15], hipR: { d: [0.14, -1, 0.05] }, knR: [12], hipL: { d: [-0.1, -0.9, 0.35] }, knL: [55] };
const KO_DEF: KeyDef = { ...DOWN_DEF, head: [0, 55, 0], shR: { d: [0.9, 0.2, -0.2] }, shL: { d: [-0.9, 0.3, -0.2] }, knL: [20], hipL: { d: [-0.14, -1, 0.1] } };
/** Getting up, timed by the sim's get-up frames: roll up to sitting, push off the floor, kneel, stand. */
const GETUP: TrackDef = {
  trail: false,
  keys: [
    { ...DOWN_DEF, p: 0 },
    { p: 0.35, tip: -45, crouch: 1.35, torso: [40, 0, 0], head: [-10, 0, 0], shR: { d: [0.4, -0.45, -0.8] }, elR: [-10], shL: { d: [-0.4, -0.45, -0.8] }, elL: [-10], hipR: { d: [0.15, -0.9, 0.4] }, knR: [70], hipL: { d: [-0.15, -0.95, 0.3] }, knL: [40] },
    { p: 0.7, tip: 0, crouch: 0.75, torso: [34, 0, 0], shR: { d: [0.55, -0.7, 0.3] }, elR: [-20], ...IDLE_ARMS, feet: STANCE.wide },
    { p: 1, tip: 0, crouch: 0.2, torso: [12, -15, 0], shR: { d: [0.7, -0.6, 0.25] }, elR: [-20], ...IDLE_ARMS, feet: STANCE.wide },
  ],
};

// ---------------------------------------------------------------------------------------------
// Building

const L1 = 0.46; // thigh
const L2 = 0.53; // shin to the boot sole

/** Two-bone leg IK: hip aim + knee bend putting the sole at `foot` (root frame), knee pointing forward. */
function legIK(sx: number, foot: [number, number], crouch: number, fwd: number): { hip: Aim; knee: [number] } {
  const hipY = 0.96 - crouch * 0.42;
  const v = new Vector3(foot[0] - sx * 0.11, 0.02 - hipY, foot[1] - fwd);
  const D = Math.min(Math.max(v.length(), 0.25), L1 + L2 - 1e-3);
  v.normalize();
  const delta = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D))));
  const gamma = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2))));
  const n = new Vector3(0, 0, 1).subtract(v.scale(v.z));
  if (n.lengthSquared() < 1e-6) n.set(0, 0, 1);
  n.normalize();
  const thigh = v.scale(Math.cos(delta)).add(n.scale(Math.sin(delta)));
  const edge = Vector3.Cross(n, thigh);
  return { hip: { d: [thigh.x, thigh.y, thigh.z], e: [edge.x, edge.y, edge.z] }, knee: [(Math.PI - gamma) / DEG] };
}

function withLegs(k: KeyDef): PoseDef {
  if (!k.feet) return k;
  const c = k.crouch ?? 0, f = k.fwd ?? 0;
  const R = legIK(1, k.feet.R, c, f), L = legIK(-1, k.feet.L, c, f);
  return { ...k, hipR: R.hip, knR: R.knee, hipL: L.hip, knL: L.knee };
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** Active window index containing phase p (window w spans [2w+1, 2w+2]), or -1. */
function windowOf(p: number): number {
  const w = Math.floor((p - 1) / 2 + 1e-9);
  return w >= 0 && p >= 2 * w + 1 - 1e-9 && p <= 2 * w + 2 + 1e-9 ? w : -1;
}

/**
 * Edge hints from the swing itself: keys in an active window turn the blade edge along the local
 * motion, windup keys already face the coming swing, keys after keep the last tangent.
 */
function autoEdges(keys: KeyDef[]): Array<V3 | undefined> {
  const arm = (i: number): V3 | undefined => { const s = keys[i]?.shR; return s && !Array.isArray(s) ? s.d : undefined; };
  const inW = (i: number, w: number) => i >= 0 && i < keys.length && windowOf(keys[i]!.p) === w && !!arm(i);
  const tangent = (i: number, w: number): V3 | undefined => {
    const d = arm(i);
    if (!d) return undefined;
    const e = sub(inW(i + 1, w) ? arm(i + 1)! : d, inW(i - 1, w) ? arm(i - 1)! : d);
    return len(e) > 1e-3 ? e : undefined;
  };
  const out: Array<V3 | undefined> = [];
  let last: V3 | undefined;
  for (let i = 0; i < keys.length; i++) {
    const p = keys[i]!.p;
    let w = windowOf(p);
    let e: V3 | undefined;
    if (w >= 0) {
      e = tangent(i, w);
    } else {
      w = Math.max(0, Math.ceil((p - 1) / 2));
      const j = keys.findIndex((k) => windowOf(k.p) === w);
      if (j > i) e = tangent(j, w);
    }
    if (e) last = e;
    out.push(e ?? last);
  }
  return out;
}

function buildKey(k: KeyDef, edge: V3 | undefined): PoseQuats {
  if (k.loco) {
    const q = clonePose(POSE_QUATS[k.loco]);
    for (const s of SCALARS) if (k[s] !== undefined && s !== "crouch") q[s] = k[s]!;
    return q;
  }
  const def = withLegs(k);
  const sh = def.shR;
  if (sh && !Array.isArray(sh) && !sh.e && edge) def.shR = { ...sh, e: edge };
  return toQuats(def, true);
}

function buildTrack(t: TrackDef): Track {
  const edges = autoEdges(t.keys);
  const keys = t.keys.map((k, i) => {
    // segments inside one active window run at the remapped (already eased) rate
    const prev = t.keys[i - 1];
    const inAct = !!prev && windowOf(prev.p) >= 0 && windowOf(prev.p) === windowOf(k.p);
    return { p: k.p, ease: EASE[k.ease ?? (inAct ? "lin" : "inout")], q: buildKey(k, edges[i]) };
  });
  let stabs: Track["stabs"] = null;
  if (t.stabs) {
    const s = t.stabs;
    // each star offset nudges the striking arm's aim, so consecutive stabs land at different points
    const nudge = (k: KeyDef, arm: "shR" | "shL") => s.star.map(([x, y]) => {
      const a = k[arm] as Aim;
      return buildKey({ ...k, [arm]: { ...a, d: [a.d[0] + x, a.d[1] + y, a.d[2]] } }, undefined);
    });
    stabs = {
      seg: s.seg,
      chamber: buildKey(s.chamber, undefined),
      extend: nudge(s.extend, "shR"),
      alt: s.extendAlt ? nudge(s.extendAlt, "shL") : null,
    };
  }
  return { keys, activeEase: EASE[t.activeEase ?? "snap"], trail: t.trail ?? true, trailFrom: t.trailFrom ?? "blade", stabs };
}

const TRACKS = new Map<string, Track>(Object.entries({ ...TRACK_DEFS, ...ARSENAL_TRACKS, ...HEAVY_TRACKS, ...GRAPPLE_TRACKS, ...SCYTHE_TRACKS }).map(([k, v]) => [k, buildTrack(v)]));
for (const [k, v] of Object.entries(WHIP_TRACKS)) TRACKS.set(k, buildTrack(v));
const LAND_TRACK = buildTrack(plungeLand);
const CHARGE_Q = CHARGE_DEFS.map((k) => buildKey(k, undefined));
export const GUARD_Q = buildKey(GUARD_DEF, undefined);

/** Hero hit reactions the view acts out (from the player's HurtView / ko). */
export type HurtPose = "flinch" | "stagger" | "blown" | "down" | "getUp" | "ko";
const HURT_Q: Record<Exclude<HurtPose, "getUp">, PoseQuats> = {
  flinch: buildKey(HURT_DEF, undefined), stagger: buildKey(STAGGER_DEF, undefined), blown: buildKey(BLOWN_DEF, undefined),
  down: buildKey(DOWN_DEF, undefined), ko: buildKey(KO_DEF, undefined),
};
const GETUP_TRACK = buildTrack(GETUP);

/** Hurt pose; `k` is the get-up progress 0..1 (ignored by the other poses). */
export function sampleHurt(kind: HurtPose, k: number, out: PoseQuats): void {
  if (kind === "getUp") sampleKeys(GETUP_TRACK, k, out);
  else copyPose(HURT_Q[kind], out);
}

/** Every anim key in the blade set has a track (checked at load so a new move cannot silently T-pose). */
/** Every anim key the hero can play has a track (checked at load so a new move cannot silently T-pose). */
const ALL_MOVES = [...BLADE_MOVES, ...GAUNTLET_MOVES, ...SCYTHE_MOVES, ...Object.values(SPELLS).map((s) => s.move), ...Object.values(ITEMS).map((i) => i.move), ...Object.values(REACTIONS).map((r) => r.move), BURST_MOVE];
for (const m of ALL_MOVES) if (!TRACKS.has(m.anim)) throw new Error(`no pose track for anim "${m.anim}" (${m.id})`);
for (const m of WHIP_MOVES) if (!TRACKS.has(m.anim)) throw new Error(`no pose track for anim "${m.anim}" (${m.id})`);

// ---------------------------------------------------------------------------------------------
// Sampling

const anchorCache = new Map<MoveDef, number[]>();
/** [0, hit0.from, hit0.to, ..., frames]; moves without hits use the spawn frame as a 3-frame window. */
export function anchorsOf(m: MoveDef): number[] {
  let a = anchorCache.get(m);
  if (a) return a;
  const out = [0];
  const push = (v: number) => out.push(Math.max(v, out[out.length - 1]!));
  if (m.hits.length) for (const h of m.hits) { push(h.from); push(h.to); }
  else if (m.spawn) { push(m.spawn.at); push(m.spawn.at + 3); }
  else if (m.effect) { push(m.effect.at); push(m.effect.at + 3); }
  else if (m.release) { push(m.release.at); push(m.release.at + 3); }
  else { push(m.frames * 0.3); push(m.frames * 0.45); }
  push(m.frames);
  a = out;
  anchorCache.set(m, a);
  return a;
}

function phaseAt(anchors: number[], f: number, activeEase: (t: number) => number): number {
  if (f <= 0) return 0;
  for (let i = 0; i < anchors.length - 1; i++) {
    const s = anchors[i]!, e = anchors[i + 1]!;
    if (f < e) {
      const u = (f - s) / (e - s);
      return i + (i % 2 === 1 ? activeEase(u) : u);
    }
  }
  return anchors.length - 1;
}

function sampleKeys(tr: Track, phase: number, out: PoseQuats, joints: readonly Joint[] = JOINTS): void {
  const keys = tr.keys;
  const first = keys[0]!;
  if (phase <= first.p) return copyPose(first.q, out, joints);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!, b = keys[i + 1]!;
    if (phase < b.p) return blendPose(a.q, b.q, b.ease((phase - a.p) / (b.p - a.p)), out, false, joints);
  }
  copyPose(keys[keys.length - 1]!.q, out, joints);
}

export function trackFor(m: MoveDef): Track | undefined {
  return TRACKS.get(m.anim);
}

/** Pose of `m` at fractional frame `f`. */
/**
 * Pose of `m` at fractional frame `f`. `joints` limits the work to those joints (the blade trail needs only
 * the arm chain; the values it gets are the same as a full sample's).
 */
export function sampleMove(m: MoveDef, f: number, out: PoseQuats, joints: readonly Joint[] = JOINTS): void {
  const tr = TRACKS.get(m.anim);
  if (!tr) return copyPose(POSE_QUATS.idle, out, joints);
  const anchors = anchorsOf(m);
  const ph = phaseAt(anchors, f, tr.activeEase);
  const st = tr.stabs;
  if (st && ph >= st.seg && ph < st.seg + 1) {
    // rapid stabs: out-and-back every `every` frames, each at the next point of the star
    const from = anchors[st.seg]!;
    const every = m.hits[(st.seg - 1) / 2]?.every ?? 4;
    const k = (f - from) / every;
    const n = Math.floor(k);
    const s = k - n;
    const ext = s < 0.35 ? 1 - (1 - s / 0.35) ** 2 : 1 - EASE.inout((s - 0.35) / 0.65);
    // a left-right rush alternates arms on every other stab
    const set = st.alt && n % 2 === 1 ? st.alt : st.extend;
    blendPose(st.chamber, set[n % set.length]!, ext, out, false, joints);
    return;
  }
  sampleKeys(tr, ph, out, joints);
}

/** The multi-hit window a stab track fills (Star Flurry), for per-stab effects; undefined otherwise. */
export function stabHit(m: MoveDef): MoveDef["hits"][number] | undefined {
  const st = TRACKS.get(m.anim)?.stabs;
  return st ? m.hits[(st.seg - 1) / 2] : undefined;
}

/** Plunge landing pose at `lf` frames after touchdown. */
export function sampleLanding(m: MoveDef, lf: number, out: PoseQuats): void {
  const hit = m.landHit;
  const anchors = [0, hit?.from ?? 0, hit?.to ?? 4, Math.max(m.landRecovery ?? 20, (hit?.to ?? 4) + 1)];
  sampleKeys(LAND_TRACK, phaseAt([anchors[0]!, anchors[2]!, anchors[3]!], lf, EASE.lin), out);
}

/** Charge stance for a level (the rig layers a tremble that grows with the level on top). */
export function sampleCharge(level: 0 | 1 | 2, out: PoseQuats): void {
  copyPose(CHARGE_Q[level]!, out);
}

/**
 * Frame windows in which the blade leaves a trail: each hit window (plus the swing lead-in),
 * merged. The view fades the trail after a window closes.
 */
export function trailWindows(m: MoveDef): Array<[number, number]> {
  const tr = TRACKS.get(m.anim);
  if (!tr?.trail) return [];
  const out: Array<[number, number]> = [];
  for (const h of m.hits) {
    const w: [number, number] = [Math.max(0, h.from - 1), h.to];
    const last = out[out.length - 1];
    if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]);
    else out.push(w);
  }
  return out;
}


