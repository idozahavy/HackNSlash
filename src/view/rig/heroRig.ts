import { Color3, Matrix, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3, type AbstractMesh, type Material } from "@babylonjs/core";
import type { GunId } from "../../combat/guns";
import type { FighterView, MoveDef, Vec3, Weapon } from "../../combat/types";
import { cadenceAt, FOOTFALL, treadAhead } from "../../sim/gait";
import { DODGE } from "../../sim/player";
import { Ribbon } from "../fx/ribbon";
import { anchorAt, modelMaterials, nodeMeshes, partNodes } from "../models/modelMeshes";
import type { ModelData, ModelMaterial, V3 } from "../models/rebase";
import { hex, type Stage } from "../stage";
import { HeroGear } from "./heroGear";
import { HeroGhost } from "./heroGhost";
import { WhipRig } from "./whipRig";
import { SCYTHE_TRAIL_HIST, scytheCarry, scytheStowedArm } from "./scytheAnims";
import { GUARD_Q, anchorsOf, sampleCharge, sampleHurt, sampleLanding, sampleMove, trackFor, trailWindows, type HurtPose } from "./moveAnims";
import {
  JOINTS, POSE_QUATS, aimQuatToRef, blendPose, clonePose, copyPose, eulerQuatToRef, type Joint, type PoseName, type PoseQuats,
} from "./poses";

const easeOut3 = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const DEG = Math.PI / 180;
const SIDES = ["R", "L"] as const;
/** Hip joint to boot sole, the leg straight (m): the thigh 0.46 + the shin and boot 0.53 (design/models/contract.json). */
const LEG = 0.99;

/**
 * How far forward and back a leg reaches in its stance, by the stride (m a step): a walk's full step (1.25 m, 39
 * degrees either side), past that longer strides only a little further (42 degrees at the run's 2.25 m, 50 at
 * Quick Run's 3 m, 55 at most) and the rest of the stride is in the air.
 */
function legCap(stride: number): number {
  const deg = stride <= 2.25 ? 39.2 + ((Math.max(1.25, stride) - 1.25) / 1) * 2.8 : Math.min(55, 42 + ((stride - 2.25) / 0.75) * 8);
  return deg * DEG;
}

/**
 * Leg geometry (design/models/contract.json): hip joint to knee (m), and the boot's sole in the knee's frame (the
 * shin and boot are one rigid piece, no ankle): its height and the heel, middle and toe ahead of the shin's axis.
 */
const THIGH = 0.46;
const SOLE = { y: -0.53, heel: -0.08, mid: 0.05, toe: 0.18 };
const SOLE_HALF = (SOLE.toe - SOLE.heel) / 2;
/** The knee to the sole's middle: its length and how far ahead of the shin's axis it points (rad). */
const SHIN_MID = Math.hypot(SOLE.mid, SOLE.y);
const SHIN_TILT = Math.atan2(SOLE.mid, -SOLE.y);
/** The farthest a planted heel / toe sits from the hip joint (m): the leg just short of straight. */
const PLANT_MAX = 0.97 * (THIGH + Math.min(Math.hypot(SOLE.heel, SOLE.y), Math.hypot(SOLE.toe, SOLE.y)));

/** Sole-middle height (m) at mid-swing by speed: a low walk, the run's heel up near knee height, higher at Quick Run. */
const SWING_LIFT: readonly (readonly [number, number])[] = [[0, 0.05], [3, 0.08], [6.75, 0.24], [11.25, 0.36], [18, 0.48]];
function swingLift(speed: number): number {
  const t = SWING_LIFT;
  if (speed <= t[0]![0]) return t[0]![1];
  for (let i = 1; i < t.length; i++) {
    const [s1, h1] = t[i]!, [s0, h0] = t[i - 1]!;
    if (speed <= s1) return h0 + ((speed - s0) / (s1 - s0)) * (h1 - h0);
  }
  return t[t.length - 1]![1];
}

/** One leg's solved pose: thigh angle from straight down (rad, + forward), knee bend (rad, + shin back), the sole's middle (m, from the hip). */
interface LegSolve { th: number; kn: number; sx: number; sy: number }
const freshLeg = (): LegSolve => ({ th: 0, kn: 0, sx: 0, sy: 0 });

/**
 * A planted boot, its sole's middle `xs` ahead of the hip joint on the floor `h` below it. The footprint stays put:
 * the boot rocks on its heel (toe up) while the foot is ahead and on its toe (heel up) once behind, whichever lets
 * the thigh reach the knee (the knee ahead of the hip-to-boot line).
 */
function plantLeg(xs: number, h: number, out: LegSolve): LegSolve {
  let bestErr = Infinity;
  for (const toe of [true, false]) {
    const px = xs + (toe ? SOLE_HALF : -SOLE_HALF), py = -h;
    const vx = -(toe ? SOLE.toe : SOLE.heel), vy = -SOLE.y; // the knee from the pivot, the boot flat
    const A = px * vx + py * vy, B = px * vy - py * vx, r = Math.hypot(A, B);
    const c = (THIGH * THIGH - (px * px + py * py) - (vx * vx + vy * vy)) / 2;
    const base = Math.atan2(B, A), spread = Math.acos(Math.max(-1, Math.min(1, c / r)));
    for (const raw of [base + spread, base - spread]) {
      // phi turns the boot about the pivot, + = the shin's top forward
      const phi = Math.atan2(Math.sin(raw), Math.cos(raw));
      const cp = Math.cos(phi), sp = Math.sin(phi);
      const kx = px + vx * cp + vy * sp, ky = py - vx * sp + vy * cp;
      if (px * ky - py * kx <= 0) continue; // the knee behind the hip-to-boot line
      const err = toe ? Math.max(0, -phi) : Math.max(0, phi); // the toe pivots heel up, the heel toe up
      if (err >= bestErr) continue;
      bestErr = err;
      out.th = Math.atan2(kx, -ky);
      out.kn = out.th + phi;
      const dx = toe ? -SOLE_HALF : SOLE_HALF;
      out.sx = px + dx * cp;
      out.sy = py - dx * sp;
    }
  }
  return out;
}

/** A boot in the air: the knee bends so the sole's middle reaches (sx, sy) from the hip joint (the knee forward). */
function reachLeg(sx: number, sy: number, out: LegSolve): LegSolve {
  let d = Math.hypot(sx, sy);
  const max = 0.999 * (THIGH + SHIN_MID);
  if (d > max) { sx *= max / d; sy *= max / d; d = max; }
  const open = Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + d * d - SHIN_MID * SHIN_MID) / (2 * THIGH * d))));
  out.th = Math.atan2(sx, -sy) + open;
  const kx = THIGH * Math.sin(out.th), ky = -THIGH * Math.cos(out.th);
  out.kn = out.th - (Math.atan2(sx - kx, ky - sy) - SHIN_TILT);
  out.sx = sx;
  out.sy = sy;
  return out;
}

const LIFT_OFF = freshLeg(), TOUCH_DOWN = freshLeg();

/**
 * A boot in the air, `t` 0..1 through its swing: it leaves the footprint it stood on (`aX` m ahead of the hip joint,
 * its floor `aH` below it) and lands on the next one (`bX`, `bH`), `lift` up at mid-swing, never into the floor under
 * it (`clear(x)`: how far below the hip joint the highest floor under a sole's middle at `x` is, a riser just ahead
 * included, so it arcs over a stair's nosing). `a0`: the hips' height over the floor it left as it lifted off. `pace` =
 * how far (m) the hips travel during the swing; `run` 0..1 = a walk's swing or a run's.
 */
function swingLeg(t: number, aX: number, aH: number, a0: number, bX: number, bH: number, pace: number, lift: number, run: number, clear: (x: number) => number, out: LegSolve): LegSolve {
  // (the boot as it lifted off, the hips `a0` over its floor then, carried into their frame now: the footprint solved
  // at the hips' height now flipped between heel and toe once out of the leg's reach, and the boot jerked)
  const a = plantLeg(aX, a0, LIFT_OFF);
  a.sy += a0 - aH;
  // (and as it will land, the hips within its reach: solved out of reach, it flipped between heel and toe too)
  const bh = Math.min(bH, Math.sqrt(Math.max(0, PLANT_MAX * PLANT_MAX - Math.max(0, Math.abs(bX) - SOLE_HALF) ** 2)) - 0.005);
  const b = plantLeg(bX, bh, TOUCH_DOWN);
  b.sy += bh - bH;
  // walking, over the ground it goes from one footprint to the next, easing out of the one and into the other
  // (smootherstep: still on the ground at lift-off and touch-down, no toe drag, no heel skid; a smoothstep's heel
  // still skimmed 5-6 cm along the floor as it landed); in the hips' frame that is less the hips' own travel (`pace`)
  const t2 = t * t, t3 = t2 * t;
  const xWalk = a.sx + (b.sx - a.sx + pace) * (t3 * (10 - 15 * t + 6 * t2)) - pace * t;
  // running (`run`), it leaves the ground already coming forward under the hips (left still on the ground in the
  // world, it trailed a metre behind on a straight leg: the run's splits) and meets it still on the ground's pace
  const m0 = -pace * RUN_LEAVE, m1 = -pace;
  const xRun = (2 * t3 - 3 * t2 + 1) * a.sx + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * b.sx + (t3 - t2) * m1;
  // (meeting it on the ground's pace, it swings out ahead of the footprint first: no further than RUN_FRONT, the
  // knee still bent, or the leading leg reached out straight a metre ahead)
  const over = xRun - b.sx;
  const x = xWalk + ((over > 0 ? b.sx + RUN_FRONT * Math.tanh(over / RUN_FRONT) : xRun) - xWalk) * run;
  // walking, up quickly off the toe, down onto the heel a little more gently (it hovered in its landing pose, then
  // slammed down; fully gently, the heel skimmed the floor the last tenth of the swing); running, up at once (the heel
  // kicks up behind), carried high under the hips and down late, the leg reaching for the floor
  const upW = Math.pow(Math.sin(Math.PI * t), t < 0.5 ? 0.6 : 0.75);
  const upR = t < RUN_RISE ? Math.sin((Math.PI / 2) * (t / RUN_RISE)) : t < RUN_FALL ? 1 : Math.cos((Math.PI / 2) * ((t - RUN_FALL) / (1 - RUN_FALL)));
  const y = a.sy + (b.sy - a.sy) * t + lift * (upW + (upR - upW) * run);
  // clear of the floor, easing in off the ground it leaves and out onto the floor it lands on (it leaves on its toe
  // and lands on its heel); over any other floor (a stair's nosing on the way down) it keeps the full margin
  const under = clear(x);
  const ease = Math.min(Math.abs(under - aH) < 0.02 ? 4 * t : 1, Math.abs(under - bH) < 0.02 ? 4 * (1 - t) : 1, 1);
  const floorY = SWING_FLOOR * ease - under;
  reachLeg(x, Math.max(y, floorY), out);
  // the boot is rigid with the shin (no ankle): its toe (shin back) or heel (shin forward) hangs below the sole's
  // middle; that end clears the floor too (the walk's toe scraped through it). A target out of reach is drawn in
  // toward the hip, over another floor (the tread it is stepping down from): cleared again there.
  for (let i = 0; i < 3; i++) {
    const drop = SOLE_HALF * Math.abs(Math.sin(out.th - out.kn));
    // (a little closer on flat ground: lifting the rigid boot to clear the toe by the full margin kicked the walk's
    // heel up; on a stair, round a nosing, the full margin)
    const u = clear(out.sx), ends = Math.abs(aH - bH) < 0.02 && Math.abs(u - aH) < 0.02;
    const e = Math.min(Math.abs(u - aH) < 0.02 ? 4 * t : 1, Math.abs(u - bH) < 0.02 ? 4 * (1 - t) : 1, 1);
    let need = (ends ? SWING_FLOOR * 0.6 : SWING_FLOOR) * e - u + drop;
    // and the shin: swinging up a stair it cut through the nosing it passed over (item #25 review)
    const kx = THIGH * Math.sin(out.th), ky = -THIGH * Math.cos(out.th);
    for (const f of SHIN_AT) {
      const px = kx + (out.sx - kx) * f, py = ky + (out.sy - ky) * f;
      const inside = SHIN_CLEAR * e - clear(px) - py;
      if (inside > 0) need = Math.max(need, out.sy + inside);
    }
    if (out.sy >= need - 0.002) break;
    reachLeg(out.sx, need, out);
  }
  return out;
}
/** Along the swinging shin (0 = knee, 1 = sole), the points kept SHIN_CLEAR m over the floor under them. */
const SHIN_AT = [0.3, 0.6] as const;
const SHIN_CLEAR = 0.05;
/** The run's shoulder turn either way (deg): at a walk + more at a full run. */
const RUN_TWIST = [5, 7] as const;
/**
 * Walking (3 m/s, less with speed), the torso this much (deg) less leaned than the run pose's (the head comes up with
 * it; tipped back on its own it met the scythe strapped on the back).
 */
const WALK_UPRIGHT = 12;
/** A running sword's blade points this far (deg) over level, trailing back from the hand. */
const RUN_BLADE_UP = 20;
/** A running boot leaves the ground moving back under the hips at this share of the ground's pace (1 = still in the world). */
const RUN_LEAVE = 0.15;
/** How far (m) a running boot swings out past the footprint it lands on. */
const RUN_FRONT = 0.12;
/** A running swing (0..1) is up to its lift by RUN_RISE and comes down from RUN_FALL. */
const RUN_RISE = 0.3;
const RUN_FALL = 0.6;
/**
 * The run's hips (item #25 review: the head was highest at contact, the hips rose through the stance): at the pose's
 * height (less RUN_LIFT) as a boot lands and lifts off, sinking RUN_DIP m by mid-stance as the knee takes the
 * landing, rising RUN_UP m by mid-flight. (The boot is rigid with the shin, no ankle: past the boot's flat landing
 * the knee bends 60-75 degrees at mid-stance, the heel up, whatever the dip.)
 */
const RUN_DIP = 0.04;
const RUN_UP = 0.04;
const RUN_LIFT = -0.005;
/** The swinging sole's middle stays at least this far over the floor under it, and under it this far on (m). */
const SWING_FLOOR = 0.06;
const SWING_LOOK = 0.3;
/**
 * The run line's floor (HeroRig.profile, item #25: stairs): sampled PROF_STEP m apart from PROF_FROM m behind the
 * hips to PROF_TO ahead, each sample the floor reachable from the one before it (a stair tread up or down, any drop;
 * never a wall top), so a footprint is planned on the tread it will land on.
 */
const PROF_STEP = 0.025;
const PROF_FROM = -1.2;
const PROF_TO = 3.4;
const PROF_N = Math.round((PROF_TO - PROF_FROM) / PROF_STEP) + 1;
const PROF_0 = Math.round(-PROF_FROM / PROF_STEP);
/** The run line is planned along the floor ahead only while he moves within ~45 degrees of the way he faces (cos). */
const PROF_ALIGN = 0.7;
/** Moving more than ~15 degrees off the facing (cos), the profile takes the highest floor PROF_SIDE m either side too. */
const PROF_WIDE = 0.966;
const PROF_SIDE = 0.15;
/** The run line follows a drop of at most this (m) at a time (a stair's riser); deeper is a ledge's edge. */
const PROF_DROP = 0.65;
/** A change of more than this (m) from one sample to the next is a riser (steps, not a slope). */
const PROF_RISER = 0.12;
/** A planted sole keeps this far (m) inside its tread's edges; the ball of the foot (it picks the tread) is BALL ahead of the sole's middle. */
const TREAD_EDGE = 0.04;
/** ...and this much further in on a stair's tread (item #25 round 3: the boots landed on its front and back edges). */
const TREAD_MID = 0.12;
/** A footprint whose ball has a step up within UP_AHEAD m ahead of it moves back on its tread, at most UP_BACK m (snapFoot). */
const UP_AHEAD = 0.5;
const UP_BACK = 0.35;
const BALL = 0.07;
/** The hips ride the run line's floor averaged over this (m): a stair is a ramp to them, not a staircase. */
const RAMP_HALF = 0.375;
/**
 * How strongly a boot holds the hips over its floor, `d` m of the hips' travel from its stance (0 = standing): a boot
 * just lifted off / about to land still holds them, so through a flight the hips pass smoothly from one tread's
 * height to the next (inverse distance: the blend runs the whole flight, not a step in its middle).
 */
const support = (d: number) => 1 / (d * d + 1e-3);
/** A landing boot bounds the hips (within its reach) over about this much (m) of their travel before it lands. */
const SUPPORT_SIGMA = 0.4;
/** A swing's planned footprint is kept while the plan moves less than this (m). */
const PLAN_KEEP = 0.35;
/** On a stair the hips ride this much (m) lower over the treads (a climbing crouch). */
const STAIR_CROUCH = 0.08;
/**
 * The walk (item #25): the hips sit WALK_DROP m lower and the stance reaches WALK_OVERLAP of a step past half of it,
 * so both boots are down at each change and one always is (it was a lope with both feet in the air).
 */
const WALK_DROP = 0.07;
const WALK_OVERLAP = 0.06;
/** A sole's two ends in its knee's frame (z: heel, toe). */
const SOLE_ENDS = [SOLE.heel, SOLE.toe] as const;
/** The deepest a boot end can be in the floor and be lifted out of it (m, standOnFloor): deeper is a riser it is beside. */
const STAND_MAX = 0.15;
/** ...rising out of a roll's crouch, where the crouch's legs blending into the run cycle's reach deeper. */
const ROLL_STAND_MAX = 0.4;
/** A carried sword's tip stays at least this far (m) over the floor under it (HeroRig.aimBlade). */
const BLADE_CLEAR = 0.12;
/** On a stair the boots land at most this far (m) ahead of / behind the hips (they reach down a riser from there). */
const STAIR_REACH = 0.34;
/** On a stair, how far (m) the stance moves ahead of the hips going up / back under them going down (runLayer). */
const STAIR_SHIFT = [0.15, 0.2] as const;
/** The hips ride at most this far (m) from the pose's height over the sim's feet (a safety net: a step either way). */
const HIP_SPAN = 0.6;
/** The hip joint stays at least this far over a standing boot's floor (m): its knee folds no further. */
const HIP_MIN = 0.42;
/** How far (m) under HIP_MIN over a landing boot's floor the hips may still be, per m the hips travel before it lands. */
const LAND_LOW = 1.5;
/** How far out from its hip joint a running boot steps (m). */
const LEG_SPLAY = 0.09;
/** A planted footprint (world): the sole's middle on the run line, its floor, the stance it belongs to (NaN = none) and how long that stance lasts (cycles). */
interface Plant { n: number; x: number; z: number; y: number; span: number }
/**
 * The dodge roll (decision 12a: 21 m/s, 5.7 m in 21 frames; item #25): a tucked forward roll about a horizontal axis
 * across its direction (a side roll when locked on, a back roll going backward), its turn matched to the travel.
 * In sim frames: it gathers (ROLL_GATHER: the turn speeding up as it tucks), rolls a full turn at ROLL_SPIN (a ball
 * of ~0.6 m radius at 0.35 m a frame), eases out onto its feet by ROLL_UP, opening from ROLL_OPEN over ROLL_OPEN_DUR
 * into a low crouch (item #25 round 3: the ball holds through the dash, and it no longer comes up to a kneel at 1.5 m
 * while still dashing), and rises from ROLL_RISE over the recovery. Stopped short while balled up (the view says so),
 * it opens over ROLL_BUMP frames into a deep brace; a wall the dash reaches within ROLL_WALL_F frames is taken as a
 * low rush into that brace, never tipped over (ROLL_LEAN): the ball tipped onto its head and was back upright in a
 * frame each.
 */
const ROLL_GATHER = 3;
const ROLL_OPEN = 12;
/** The ball opens into the crouch over this many frames (from ROLL_OPEN, as it comes up). */
const ROLL_OPEN_DUR = 4.5;
const ROLL_SPIN = (2 * Math.PI) / (13 - ROLL_GATHER / 2);
const ROLL_EASE = 1.5;
const ROLL_UP = 13 + ROLL_EASE;
/** The crouch is held to this frame, then he rises; the run cycle takes the legs again from then too. */
const ROLL_RISE = 17;
/** A roll's first frames, over which the pose and the blade go from the stance into the ball (90 degrees in one frame before). */
const ROLL_ENTER = 4;
const ROLL_BUMP = 7;
/** A wall the dash reaches in fewer frames than this is rushed low, not rolled at (further off, the roll is nearly up again by then). */
const ROLL_WALL_F = 10;
/** The low rush at a wall leans this far (rad) toward it: going the way he faces (the pose leans too), sideways or back. */
const ROLL_LEAN = [0.2, 0.42] as const;
/** The rush comes up into the brace over this many frames around reaching the wall (from the first number before it). */
const ROLL_MEET = [3, 6] as const;
/** A roll stopped short of this turn (rad: tipped onto its hands) rolls back; further on, it finishes the turn. */
const ROLL_UNWIND = 1.75;
/** The coat tails' turn (rad, + back) in the roll's ball: folded forward under the thighs (flared or hanging, they stood out of it). */
const ROLL_TAILS = -1.3;
/** The coat tails' cloth (HeroRig.coat): the spring's pull (1/s2) and damping (1/s), the most a leg turns one back (rad), how far back its hem hangs unturned (rad), a leg's thickness behind its joints (m). */
const TAIL_K = 260;
const TAIL_DAMP = 20;
const TAIL_MAX = 0.55;
const TAIL_REST = 0.45;
const TAIL_LEG = 0.06;
/** The turn back (rad) at which a tail's panel lies on a leg point `p` (the hips' frame). */
const tailOver = (p: Vector3): number => Math.atan2(TAIL_LEG - p.z, Math.max(0.05, 0.07 - p.y)) - TAIL_REST;
/** The floor the ball is seated on (HeroRig.rollGround): its samples a side, how far apart (m) and how many are half a tread (0.375 m), the least height that is a riser, the highest step. */
const ROLL_SEATS = 19;
const ROLL_SEAT_D = 0.09375;
const ROLL_SEAT_HALF = 4;
const ROLL_SEAT_RISER = 0.2;
const ROLL_SEAT_STEP = 0.65;
/** On steps, once the dash is over, the hips go up and down at most this fast (m a frame) until they are back on the stance's height (HeroRig.rollSettle). */
const ROLL_SETTLE = [0.18, 0.08] as const;
/** The ball turns about this point in the hips' frame (its middle), not the hip joint (the ball wobbled along the roll). */
const ROLL_PIVOT = new Vector3(0, 0.18, 0.2);
/** The sword in the skid: trailing back and up, out from the body (the hero's frame: out, up, back). */
const ROLL_BLADE = [0.45, 0.3, -0.84] as const;
/** The blade swings round at most this fast (rad/s) through the roll: 30 degrees a frame. */
const ROLL_BLADE_RATE = 30 * DEG * 60;
/** In the ball, the blade along the roll's axis trails back this much (rad). */
const ROLL_BLADE_TRAIL = 0.26;
/** After a roll its blade direction eases into the stance's carry over this long (s). */
const ROLL_BLADE_OUT = 0.15;
/** A move straight out of a roll blends in from the roll's last pose and blade over this many frames (at most 0.8 of its windup). */
const ROLL_INTO_MOVE = 4;
/** A move's first frames, over which the blade is kept over the floor (bladeOverFloor). */
const MOVE_FLOOR_FRAMES = 8;
/** The arms the roll's reach for the floor moves, and the turns (rad) it reaches between: rolling forward, backward. */
const ROLL_ARMS = ["shR", "elR", "shL", "elL"] as const;
const ROLL_REACH = [0.35, 2.5] as const;
const ROLL_REACH_BACK = [2.6, 5.75] as const;
const smooth01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** The roll's turn (rad) `f` frames in: speeding up through the gather, ROLL_SPIN after, easing to a full turn at ROLL_UP. */
function rollTurn(f: number): number {
  const w = ROLL_SPIN, f1 = ROLL_UP - 2 * ROLL_EASE;
  if (f <= 0) return 0;
  if (f < ROLL_GATHER) return (w * f * f) / (2 * ROLL_GATHER);
  if (f < f1) return w * (f - ROLL_GATHER / 2);
  if (f < ROLL_UP) {
    const u = f - f1;
    return w * (f1 - ROLL_GATHER / 2) + w * u - (w / (4 * ROLL_EASE)) * u * u;
  }
  return 2 * Math.PI;
}
/** Poses that need both hands (the glide, a ledge hang / shimmy): the melee weapon goes on the back meanwhile. */
const STOW_POSES: ReadonlySet<string> = new Set(["glide", "hang", "shimmyR", "shimmyL"]);

/**
 * How each two-handed gun is held (round 9, HeroRig.gunLayer): torso turn and pitch (degrees; a
 * side-on rifle stance brings the left shoulder forward so the left hand reaches the gun), where the
 * right hand grips relative to the right shoulder (m: along the aim, up, along the torso's right),
 * and the recoil: how far the grip shoves back (m), the muzzle climbs (aim +y) and the torso rocks
 * back (degrees).
 */
const GUN_HOLD: Readonly<Record<Exclude<GunId, "pistols">, { yaw: number; pitch: number; fwd: number; up: number; right: number; kick: number; kickUp: number; kickBack: number }>> = {
  shotgun: { yaw: 38, pitch: -2, fwd: 0.34, up: -0.12, right: -0.03, kick: 0.12, kickUp: 0.45, kickBack: -7 },
  rocket: { yaw: 28, pitch: -5, fwd: 0.27, up: -0.12, right: 0.02, kick: 0.1, kickUp: 0.3, kickBack: -9 },
  spread: { yaw: 16, pitch: 2, fwd: 0.36, up: -0.26, right: -0.12, kick: 0.07, kickUp: 0.3, kickBack: -4 },
};

/** What the rig acts out this frame, from the fighter's combat state (or a view-only preview). */
export interface HeroAct {
  state: FighterView["state"];
  move: MoveDef | null;
  /** Fractional frames into `move` (render-interpolated). */
  f: number;
  /** Fractional frames since a plunge touched down, -1 while not landed. */
  landF: number;
  chargeLevel: 0 | 1 | 2;
  bladeOut: boolean;
  surge: boolean;
  /** Hit reaction to act out (hurt state), null otherwise. */
  hurt: HurtPose | null;
  /** Get-up progress 0..1 while `hurt` is "getUp". */
  hurtK: number;
  /** Melee weapon equipped. */
  weapon: Weapon;
  /** Guns in hand (just fired or charging) and where they point (world, unit). */
  gunsOut: boolean;
  /** The last shot was fired during the current move's recovery (playtest 2 #14): the guns come up over the move. */
  gunsInMove: boolean;
  gunAim: Vec3;
  /** Current gun (round 9: pistols, shotgun, rocket launcher, spread burst). */
  gun: GunId;
  /** 0..1 charge of the rocket launcher's big shot (1 = ready). */
  gunCharge: number;
  /** Item vial colour while drinking one, else null. */
  vial: string | null;
  /** Spell glow in the casting hand, else null. */
  cast: { color: string; k: number } | null;
  /** Pause-branch window after a string move (FighterView.ready): hold a coiled stance leaning into `to`. */
  ready: FighterView["ready"];
  /** Whip (round 9): centre of the victim the lash has caught (pull / reel), world, render-interpolated; the whip draws taut to it. */
  lash?: Vector3 | null;
  /** False while the thrown scythe orbits the hero (round 9); undefined = in hand. */
  scytheOut?: boolean;
  /**
   * Field (round 11): the ledge the hero hangs from (its top, its face normal toward him) and the shimmy
   * (direction -1 / 0 / 1, distance for the hand-over-hand cycle): the hands are placed on its lip.
   */
  ledge?: { top: number; nx: number; nz: number; dir: number; dist: number } | null;
  /** The sim's run cycle (World.gait, cycles, render-interpolated): the legs plant on its footsteps. Undefined = the rig's own clock (previews). */
  gait?: number;
  /** How much the sim's gait reads the floor as a stair (World.gait.stair, 0..1): its steps are shorter there. */
  gaitStair?: number;
  /** How much faster or slower the sim's gait clock runs on steps to land the boots mid-tread (World.gait.pull, 1 = as it is). */
  gaitPull?: number;
}

/**
 * The sword's anchors in its own frame (grip at the origin, blade along -y): the trail band runs bladeBase ->
 * bladeTip (the outer two thirds of the blade: it reads as a crescent, not a fan); gripL is where the left hand
 * takes the hilt in two-handed swings. design/models/contract.json (blade) mirrors these.
 */
export const SWORD_ANCHORS = { bladeBase: [0, -0.5, 0], bladeTip: [0, -1.34, 0], gripL: [0, 0.13, 0] } as const satisfies Record<string, Readonly<V3>>;
/** hero.glb face details: thin decals on the face, no ink outline (it would swallow them). */
const FACE_DECALS = new Set(["heroEyeWhite", "heroIris", "heroInk"]);
/** Which hero.glb materials carry the ink outline: the lit ones but the face decals (tools/model-turntable builds the same). */
export const heroOutlined = (m: ModelMaterial): boolean => !m.glow && !FACE_DECALS.has(m.name);

/** A gun's kick starts this long (s of game time: one sim frame, less a hair) after the shot is first drawn. */
const KICK_DELAY = 1 / 60 - 1e-4;

/** Ready stance: how far it leans from the finished move's last pose toward the branch's windup. */
const READY_LEAN = 0.7;
/** Faster than this (m/s) the hero is running, not waiting: the run cycle takes over. */
const READY_MAX_SPEED = 1.5;
/** Frames the lean takes (about the pause window's opening: pauseMin). */
const READY_EASE_FRAMES = 14;
/** Where in the finished move's recovery the held pose is sampled (0 = end of the hit, 1 = back at idle). */
const READY_HOLD = 0.55;

/** Where the rig root was `back` frames before now (render time), for world-space trails. */
export type RootHistory = (back: number, out: Vector3) => void;

/** Trail history per move, in frames: long for lunges (the trail stretches along the dash), short for stabs. */
const TRAIL_HIST: Record<string, number> = {
  "blade.flurry": 2, "blade.thrust": 7, "blade.lunge": 6, "blade.plunge": 7, "blade.airSpin": 3.5, "blade.sweep": 3,
  // round 9 heavies: a longer smear (the swing reads as one heavy sweep, not a streak)
  "blade.h1": 6, "blade.h2": 6, "blade.h3": 5, "blade.lh": 5.5, "blade.llh": 5.5, "blade.lllh": 6.5, "blade.heavyToward": 7, "blade.heavyLauncher": 5.5, "blade.airHeavy": 6,
  "gauntlets.h1": 5.5, "gauntlets.h2": 5.5, "gauntlets.h3": 5, "gauntlets.lh": 5, "gauntlets.llh": 5, "gauntlets.lllh": 5.5, "gauntlets.heavyToward": 7, "gauntlets.heavyLauncher": 5, "gauntlets.airHeavy": 5.5,
  ...SCYTHE_TRAIL_HIST,
};
/** Trail brightness for heavy swings (x the normal / surge gain). */
const TRAIL_HEAVY_GAIN = 1.35;
const TRAIL_STEP = 0.125; // frames between trail samples (fast spins turn ~8 degrees per sample)
const TRAIL_MAX = 60;
const TRAIL_FOLLOW = 2; // frames past a window's end that still extend the trail
const TRAIL_FADE = 6; // frames for the finished trail to fade
/** Whip trail: history in frames (the tip covers a wide arc fast), and where along the lash the band starts (0 = handle, 1 = tip). */
/** Round 11: the scythe stays in hand this long (s) after an attack (combo gaps, the chain grace) before it goes onto the back. */
const SCYTHE_STOW = 0.45;
const WHIP_TRAIL_HIST = 3.5;
const WHIP_TRAIL_BASE = 0.8;
/** Round 11 chain whip: its trail at this share of the blade trail's brightness, cut where the root jumped this far (m) between samples. */
const WHIP_TRAIL_GAIN = 0.55;
const WHIP_TRAIL_JUMP = 0.25;

/**
 * The hero built from primitives: long coat, swept hair, sword in the right hand.
 * Drawn from sim state only (position, yaw, motion, combat); it never changes the sim.
 *
 * Pose sources: a locomotion pose (idle/run/jump...), a move's pose track sampled at the current
 * move frame, or a stance (charge level, guard, hurt). Switching source cross-fades from whatever
 * was on screen, so chains, cancels and blend-outs never pop. The run cycle is a layer on top,
 * weighted by speed and faded out while acting.
 */
export class HeroRig {
  readonly root: TransformNode;
  private readonly hips: TransformNode;
  private readonly tails = {} as Record<"R" | "L", TransformNode>;
  /** Each tail's turn back (rad) and its speed (HeroRig.coat). */
  private readonly tailSwing = { R: { x: 0.1, v: 0 }, L: { x: 0.1, v: 0 } };
  private readonly j = {} as Record<Joint, TransformNode>;
  private sword!: TransformNode;
  private bladeBase!: TransformNode;
  private bladeTip!: TransformNode;
  private edgeMat!: StandardMaterial;
  /** hero.glb's heroGlow parts (bracer seams): follow the blade's edge glow. Null with the primitive body. */
  private bodyGlow: StandardMaterial | null = null;
  /** How far up the grip (the right hand's +y) the left hand takes the sword in two-handed swings. */
  private swordGripL: number = SWORD_ANCHORS.gripL[1];
  private readonly trail: Ribbon;
  private gear!: HeroGear;
  /** The whip (round 9): handle in the right fist, the lash bent along its move's curve. */
  whip!: WhipRig;
  private handL!: TransformNode;
  private gunK = 0;
  private surgeK = 0;
  private trailSurge = false;
  /** Layers (pistol aim) jump to their target on the next update too (previews). */
  private snapLayers = false;
  private readonly rimRed = new Color3(3.2, 0.3, 0.2);
  private readonly rimCool = new Color3(1.4, 2.6, 3.2);
  private readonly rimSurge: Color3;
  /** Right-arm chain root to blade, in parent order, for forced world-matrix updates. */
  private chain: TransformNode[] = [];
  private gripChain: TransformNode[] = [];
  private chainR: TransformNode[] = [];
  private chainL: TransformNode[] = [];
  /** Arm-band trail anchors (round 9 heavies): mid-forearm -> just past the knuckles, and their chains. */
  private readonly armBase = {} as Record<"R" | "L", TransformNode>;
  private readonly armTip = {} as Record<"R" | "L", TransformNode>;
  private chainArmR: TransformNode[] = [];
  private chainArmL: TransformNode[] = [];
  private trailGain = 2.2;
  /** Right-arm chain to the scythe's trail anchors (round 9). */
  private chainScythe: TransformNode[] = [];
  /** The scythe is in the hand this frame. */
  private scytheShown = false;
  /** Round 11: seconds the scythe stays in hand after its last use before it goes onto the back. */
  private scyHold = 0;
  // pose state
  private pose: PoseName = "idle";
  private locoDur = 0.15;
  private srcKey = "loco:idle";
  private lastF = 0;
  private readonly target: PoseQuats = clonePose(POSE_QUATS.idle);
  private readonly shown: PoseQuats = clonePose(POSE_QUATS.idle);
  private readonly from: PoseQuats = clonePose(POSE_QUATS.idle);
  private readonly readyTo: PoseQuats = clonePose(POSE_QUATS.idle);
  private readonly tmpPose: PoseQuats = clonePose(POSE_QUATS.idle);
  private blending = false;
  private blendT = 0;
  private blendDur = 0.1;
  private snapNext = false;
  private run = 0;
  /** The sim gait's stair factor this frame (Act.gaitStair): the stride shortens with its cadence. */
  private gaitStair = 0;
  /** ...and how much faster or slower its clock runs there (Act.gaitPull). */
  private gaitPull = 1;
  /** Whether the run line has risers near the hips (steps, not a slope): buildProfile. */
  private profSteps = false;
  /** How much further than TREAD_EDGE in from a tread's edges a boot is planted now (m; TREAD_MID on steps). */
  private treadMid = 0;
  /** The run cycle's weight on the legs (full from a walk on; `run` keeps easing the arms and torso in with speed). */
  private runLegs = 0;
  private readonly legR = freshLeg();
  private readonly legL = freshLeg();
  /** The floor under a point (World.floorAt, set by the view): each boot stands on its own floor (stairs). Null = flat. */
  floorAt: ((x: number, z: number, y: number) => number) | null = null;
  /** This frame's root (the sim's feet) and facing, and the hip joint's height over the root (the legs' floors). */
  private readonly at = new Vector3();
  private atYaw = 0;
  private hipH = 0;
  /** The floor along the run line this frame (PROF_*): from the hips' ground point (profX, profZ) along the facing. */
  private readonly prof = new Float32Array(PROF_N);
  private profX = 0;
  private profZ = 0;
  /** Each boot's planted footprint (right, left), kept in the world for its whole stance: it never slides. */
  private readonly plants: [Plant, Plant] = [{ n: NaN, x: 0, z: 0, y: 0, span: 0 }, { n: NaN, x: 0, z: 0, y: 0, span: 0 }];
  /** Each swinging boot's next footprint (planNext), and where along the run line it was planned from (rx, rz). */
  private readonly nexts = [0, 1].map(() => ({ n: NaN, x: 0, z: 0, y: 0, span: 0, rx: 0, rz: 0 }));
  /** Where the root was and how it faced last frame: a jump (placePlayer, a respawn) or a snap turn drops the plants. */
  private readonly lastAt = new Vector3(NaN, 0, 0);
  /** The way the root moved last (world, unit). */
  private readonly moveDir = new Vector3(0, 0, 1);
  private lastYaw = 0;
  /** Scratch: a footprint's place along the run line and its floor (snapFoot). */
  private footA = 0;
  private footY = 0;
  private readonly clearR = (x: number) => this.clearAt(x);
  /** How far ahead (m, the hips' frame) the swinging boot being solved looks for a riser: its landing's toe. */
  private clearMax = Infinity;
  /** A footprint below a riser goes toward the back of its tread (snapFoot); off while a standing sole is moved onto its tread. */
  private snapBack = true;
  /** Per leg this frame (right, left): in its stance, its swing's progress and length (cycles), the footprint it stands on / left and the next one (m ahead, floor). */
  private readonly feet = [0, 1].map(() => ({ stance: false, t: 0, span: 0, aX: 0, aY: 0, bX: 0, bY: 0, n: 0, swN: NaN, a0: 0 }));
  /** The hip joint's world height this frame (the run layer's legs). */
  private hipW = 0;
  /** Both knee joints (the boots hang off them: standOnFloor). */
  private knees: TransformNode[] = [];
  /** The roll's chain (root to the limbs) and the points of the body it rests on (rollLayer), built once. */
  private rollChain: TransformNode[] = [];
  private rollContacts: { node: TransformNode; x: number; y: number; z: number }[] = [];
  /** The floor along the roll's line, ROLL_SEATS samples either side of him: as it is, its highest near each, and the line over its steps (rollGround). */
  private readonly rollFloor = new Float64Array(2 * ROLL_SEATS + 1);
  private readonly rollHigh = new Float64Array(2 * ROLL_SEATS + 1);
  private readonly rollLine = new Float64Array(2 * ROLL_SEATS + 1);
  /** Whether that floor has steps, and the drawn hips' height (world) coming up out of a roll there (rollSettle; NaN = not). */
  private rollSteps = false;
  private rollHipY = NaN;
  /** The sword's length, grip to tip (m), and a scratch direction for it (aimBlade). */
  private bladeLen = -SWORD_ANCHORS.bladeTip[1];
  private readonly bladeDir = new Vector3();
  /** What the run layer's arm swing may move: both arms, the left and the sword carry, the left only (the scythe in hand), neither. */
  private armMode: "free" | "sword" | "left" | "busy" = "sword";
  private airLegs = 0;
  /** Air-jump flip progress 0..1 (-1 idle): one forward somersault over FLIP_TIME. */
  private flipT = -1;
  /** Dodge roll (item #25): progress 0..1 (-1 = not rolling), last frame's, its direction (world) and whether something holds him in place. */
  private rollK = -1;
  private rollLastK = -1;
  private readonly rollDir = new Vector3(0, 0, 1);
  private rollStopped = false;
  private readonly rollAxis = new Vector3(1, 0, 0);
  /** The roll frame it was stopped at (a wall: it turns into a bump) and its turn then (rad); -1 = rolling free. */
  private rollBlockF = -1;
  private rollBlockTurn = 0;
  /** Which side of the roll's axis the sword hand is on this roll (1 / -1; 0 = not yet known): the blade lies along it. */
  private rollSide = 0;
  /**
   * The roll's last blade direction (world) and its weight: after the roll it eases out over ROLL_BLADE_OUT s into the
   * stance's carry (a roll braced at a wall ended with the blade trailing; it swung 130 degrees in one frame).
   */
  private readonly bladeHold = new Vector3();
  private bladeHoldW = 0;
  /** A wall close ahead (the view's look ahead, roll()): a low rush that meets it at frame `rollBlockF`, no ball. */
  private rollDive = false;
  /** How balled up the roll is this frame (0..1: the coat tails fold with it). */
  private rollTuck = 0;
  /** Dodge i-frames: a cool shimmer on the rim while invulnerable. */
  private shimmer = 0;
  private shimmerK = 0;
  readonly ghost: HeroGhost;
  /** World velocity of the blade tip (m/s), from the last two frames. */
  readonly tipVel = new Vector3();
  /** Glide weight 0..1 (coat spread, wing-tip wobble). */
  private glideK = 0;
  private glow = 0.25;
  private kickBack = 0;
  private redK = 0;
  private perfectK = 0;
  /** Lit hero materials: the hurt flash drives their emissive through a red rim fresnel. */
  private readonly flashMats: StandardMaterial[] = [];
  // scratch
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();
  private readonly mInv = new Matrix();
  private readonly wA = new Vector3();
  private readonly wB = new Vector3();
  private readonly wPrev = new Vector3();
  // gun layer (round 9): recoil and IK scratch
  private kick = 0;
  private kickGun: GunId = "pistols";
  private kickSide: "R" | "L" = "R";
  /** A shot was fired this render (recoil): the guns come up at once (playtest 2 #14). */
  private firedNow = false;
  /**
   * Game time (update's `t`) the last shot was first drawn at, and a shot waiting for it. The kick starts one sim frame
   * later: every render of the shot's own frame (a paused capture or a fast screen draws it several times) shows the gun on
   * the aim line its flash and bullet left from.
   */
  private kickAt = -Infinity;
  private kickPending = false;
  private readonly aimW = new Vector3();
  private readonly upW = new Vector3();
  private readonly rightW = new Vector3();
  private readonly ikG = new Vector3();
  private readonly ikD = new Vector3();
  private readonly ikT = new Vector3();
  private readonly ikS = new Vector3();
  private readonly ikN = new Vector3();
  private readonly ikP = new Vector3();
  private readonly ikU = new Vector3();
  private readonly ikF = new Vector3();
  private readonly ikPole = new Vector3();
  private readonly ax = new Vector3();
  private readonly ay = new Vector3();
  private readonly az = new Vector3();
  private readonly mP = new Matrix();
  private readonly mPt = new Matrix();
  private readonly mD = new Matrix();
  private readonly mL = new Matrix();
  private readonly edgeBase: Color3;
  private readonly edgeHot: Color3;
  private readonly edgeSurge: Color3;
  /** Blade tip / base in world space after the last update (VFX anchor points). */
  readonly tipWorld = new Vector3();
  readonly baseWorld = new Vector3();

  constructor(private readonly stage: Stage) {
    const { scene, look } = stage;
    const h = look.hero;
    this.root = new TransformNode("hero", scene);
    this.root.parent = stage.root;
    const hips = (this.hips = new TransformNode("hips", scene));
    hips.parent = this.root;
    hips.position.y = 0.98;
    hips.rotationQuaternion = Quaternion.Identity();
    // his light is the look's character light (charLight.ts, tagged at the end): no hero-only key any more
    const heroMeshes: AbstractMesh[] = [];
    // hero.glb (design/models/README.md) replaces the primitive body; the nodes below stay the game's own either way
    const hm = stage.models.get("hero");

    const part = <T extends AbstractMesh>(mesh: T, parent: TransformNode, mat: StandardMaterial, pos?: [number, number, number]): T => {
      mesh.parent = parent;
      mesh.material = mat;
      mesh.isPickable = false;
      if (pos) mesh.position.set(...pos);
      stage.caster(mesh);
      stage.outline(mesh);
      heroMeshes.push(mesh);
      return mesh;
    };
    const node = (name: string, parent: TransformNode, pos: [number, number, number]) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(...pos);
      n.rotationQuaternion = Quaternion.Identity();
      return n;
    };
    const J = this.j;
    J.torso = node("torso", hips, [0, 0.02, 0]);
    J.head = node("head", J.torso, [0, 0.72, 0]);
    for (const side of ["R", "L"] as const) {
      const sx = side === "R" ? 1 : -1;
      const sh = (J[`sh${side}`] = node(`sh${side}`, J.torso, [sx * 0.29, 0.58, 0]));
      const el = (J[`el${side}`] = node(`el${side}`, sh, [0, -0.33, 0]));
      const hand = node(`hand${side}`, el, [0, -0.33, 0]);
      if (side === "R") {
        J.wrR = hand;
        this.buildSword(hand);
      } else this.handL = hand;
      const hip = (J[`hip${side}`] = node(`hip${side}`, hips, [sx * 0.11, -0.02, 0]));
      J[`kn${side}`] = node(`kn${side}`, hip, [0, -0.46, 0]);
      // Coat tails: two back panels that overlap at the spine, each swinging with its own leg so the run reads
      // through the coat (one solid skirt hid the legs completely). The game swings these nodes about x.
      const tail = new TransformNode(`tail${side}`, scene);
      tail.parent = hips;
      tail.position.set(0, 0.05, -0.02);
      this.tails[side] = tail;
    }
    if (hm) this.buildModelBody(hm, heroMeshes);
    else {
      const body = stage.mat("heroBody", h.body), coat = stage.mat("heroCoat", h.coat), skin = stage.mat("heroSkin", h.skin);
      const hair = stage.mat("heroHair", h.hair), trim = stage.mat("heroTrim", h.trim, { spec: 0.6 });
      this.flashMats.push(body, coat, skin, hair, trim);
      part(MeshBuilder.CreateCapsule("chest", { height: 0.66, radius: 0.19, tessellation: 12 }, scene), J.torso, body, [0, 0.3, 0]).scaling.set(1.12, 1, 0.8);
      part(MeshBuilder.CreateCylinder("coatTop", { diameterTop: 0.5, diameterBottom: 0.42, height: 0.5, tessellation: 14 }, scene), J.torso, coat, [0, 0.36, -0.01]).scaling.z = 0.78;
      part(MeshBuilder.CreateCylinder("collar", { diameterTop: 0.36, diameterBottom: 0.44, height: 0.16, tessellation: 14 }, scene), J.torso, coat, [0, 0.62, -0.02]);
      part(MeshBuilder.CreateTorus("belt", { diameter: 0.38, thickness: 0.05, tessellation: 18 }, scene), J.torso, trim, [0, 0.07, 0]).scaling.z = 0.8;
      part(MeshBuilder.CreateSphere("skull", { diameter: 0.3, segments: 14 }, scene), J.head, skin, [0, 0.1, 0.01]).scaling.set(0.92, 1.05, 1);
      part(MeshBuilder.CreateSphere("hairCap", { diameter: 0.33, segments: 12, slice: 0.62 }, scene), J.head, hair, [0, 0.13, -0.02]);
      for (const [x, y, z, rx, rz] of [[0.06, 0.22, -0.1, -70, -12], [-0.06, 0.22, -0.1, -70, 12], [0, 0.26, -0.06, -60, 0], [0.12, 0.16, -0.1, -85, -35], [-0.12, 0.16, -0.1, -85, 35]] as const) {
        const s = part(MeshBuilder.CreateCylinder("spike", { diameterTop: 0, diameterBottom: 0.1, height: 0.3, tessellation: 6 }, scene), J.head, hair, [x, y, z]);
        s.rotation.set((rx * Math.PI) / 180, 0, (rz * Math.PI) / 180);
      }
      for (const side of ["R", "L"] as const) {
        part(MeshBuilder.CreateSphere("pauldron", { diameter: 0.2, segments: 10 }, scene), J[`sh${side}`], coat);
        part(MeshBuilder.CreateCapsule("upper", { height: 0.36, radius: 0.07, tessellation: 10 }, scene), J[`sh${side}`], coat, [0, -0.17, 0]);
        part(MeshBuilder.CreateCapsule("fore", { height: 0.33, radius: 0.058, tessellation: 10 }, scene), J[`el${side}`], body, [0, -0.15, 0]);
        part(MeshBuilder.CreateSphere("fist", { diameter: 0.12, segments: 8 }, scene), side === "R" ? J.wrR : this.handL, skin);
        part(MeshBuilder.CreateCapsule("thigh", { height: 0.5, radius: 0.085, tessellation: 10 }, scene), J[`hip${side}`], body, [0, -0.23, 0]);
        part(MeshBuilder.CreateCapsule("shin", { height: 0.5, radius: 0.07, tessellation: 10 }, scene), J[`kn${side}`], body, [0, -0.23, 0]);
        part(MeshBuilder.CreateBox("boot", { width: 0.14, height: 0.12, depth: 0.26 }, scene), J[`kn${side}`], coat, [0, -0.47, 0.05]);
      }
      const tailMat = stage.mat("heroCoatTail", h.coat, { rimScale: 0.25 }); // double-sided: a full rim would glow on the inside
      this.flashMats.push(tailMat);
      const ARC = 0.3; // fraction of a full cylinder per panel
      for (const side of ["R", "L"] as const) {
        const panel = part(MeshBuilder.CreateCylinder(`tail${side}`, { diameterTop: 0.44, diameterBottom: 0.44 + h.coatLength * 0.55, height: h.coatLength, tessellation: 12, arc: ARC, enclose: false, sideOrientation: Mesh.DOUBLESIDE }, scene), this.tails[side], tailMat, [0, -h.coatLength / 2, 0]);
        // Babylon's cylinder arc starts at +X and sweeps toward -Z; rotate so the panel's centre points back-left/right.
        const c = ARC * Math.PI;
        const want = Math.atan2(side === "R" ? 0.57 : -0.57, -0.82);
        panel.rotation.y = want - Math.atan2(Math.cos(c), -Math.sin(c));
      }
    }
    // the body never glows on its own (the glow layer blooms raw emissive and would paint the whole body red
    // on the hurt flash), but it hides glow behind it: drawn black into the glow layer
    for (const m of heroMeshes) stage.glowOccluder(m);
    this.gear = new HeroGear(stage, J.torso, J.wrR, this.handL, this.sword);
    this.whip = new WhipRig(stage, J.wrR);
    this.chain = [this.root, hips, J.torso, J.shR, J.elR, J.wrR, this.sword, this.bladeBase, this.bladeTip];
    this.gripChain = [this.root, hips, J.torso, J.shR, J.elR, J.wrR, J.shL];
    this.chainR = [this.root, hips, J.torso, J.shR, J.elR, J.wrR, this.gear.fistBase.R, this.gear.fistTip.R];
    this.chainL = [this.root, hips, J.torso, J.shL, J.elL, this.handL, this.gear.fistBase.L, this.gear.fistTip.L];
    for (const side of ["R", "L"] as const) {
      this.armBase[side] = node("armBase" + side, J[`el${side}`], [0, -0.1, 0]);
      this.armTip[side] = node("armTip" + side, side === "R" ? J.wrR : this.handL, [0, -0.22, 0]);
    }
    this.chainArmR = [this.root, hips, J.torso, J.shR, J.elR, J.wrR, this.armBase.R, this.armTip.R];
    this.chainArmL = [this.root, hips, J.torso, J.shL, J.elL, this.handL, this.armBase.L, this.armTip.L];
    this.knees = [J.knR, J.knL];
    this.rollChain = [this.root, hips, J.torso, J.head, J.shR, J.elR, J.wrR, J.shL, J.elL, J.hipR, J.knR, J.hipL, J.knL];
    const c = (node: TransformNode, x: number, y: number, z: number) => ({ node, x, y, z });
    this.rollContacts = [
      c(J.head, 0, 0.26, 0), c(J.head, 0, 0.1, -0.16), // the top and back of the head
      c(J.torso, 0, 0.2, -0.16), c(J.torso, 0, 0.45, -0.16), c(J.torso, 0, 0.62, -0.16), // the back it rolls over
      c(J.torso, -0.2, 0.6, -0.08), c(J.torso, 0.2, 0.6, -0.08), // the shoulders
      c(hips, 0, -0.12, -0.12), // the seat
      c(J.wrR, 0, 0, 0), c(J.knR, 0, 0, 0), c(J.knL, 0, 0, 0), c(J.elL, 0, -0.33, 0), // the hands (no left wrist joint), knees
      c(J.knR, 0, SOLE.y, SOLE.heel), c(J.knR, 0, SOLE.y, SOLE.toe), c(J.knL, 0, SOLE.y, SOLE.heel), c(J.knL, 0, SOLE.y, SOLE.toe),
    ];
    const sc = this.gear.scythe;
    this.chainScythe = [this.root, hips, J.torso, J.shR, J.elR, J.wrR, sc.root, sc.base, sc.tip];

    this.edgeBase = hex(look.hero.glow).scale(0.25);
    this.edgeHot = hex(look.slash[1]);
    this.edgeSurge = hex(look.magic.surge);
    this.rimSurge = hex(look.magic.surge).scale(2.2);
    this.trail = new Ribbon(stage, "bladeTrail", TRAIL_MAX, hex(look.slash[0]), hex(look.slash[1]), 2.2);
    this.ghost = new HeroGhost(stage, this.root);
    // Hurt flash: emission = emissive x (rim colour at the edge, centre colour) by the fresnel term, so a
    // white emissive burst shows as a red rim with a faint red body. Emissive is black otherwise,
    // which keeps the look unchanged outside a flash.
    for (const m of this.flashMats) {
      const f = m.emissiveFresnelParameters;
      if (!f) continue;
      // Babylon's fresnel term F = (bias + |n.v|)^power is ~1 facing the camera: leftColor is the edge,
      // rightColor the centre. A small power keeps F near 1 except at the silhouette, so the flash is
      // a thin red edge with a faint red body.
      f.leftColor.set(3.2, 0.3, 0.2);
      f.rightColor.set(0.1, 0.01, 0.02);
      f.power = 0.35;
      f.bias = 0;
    }
    // body, weapons, scabbard: the look's character light and the hero exposure
    stage.chars.tag(this.root, "hero");
  }

  /** Red rim flash when the hero takes damage (0..1, scaled by the hit). */
  hurtFlash(k: number): void {
    this.redK = Math.max(this.redK, Math.min(1, k));
  }

  /** A blocked hit shoves the guard back. */
  blockKick(k: number): void {
    this.kickBack = Math.max(this.kickBack, k);
  }

  /** Perfect guard: the blade flares white-hot. */
  perfectFlash(): void {
    this.perfectK = 1;
  }

  /**
   * The hero from hero.glb: each part under the SAME joint node the primitive body uses, so the pose system, arm
   * IK, trails, the ghost and the coat tails work unchanged. His materials keep the file's colours in every look
   * (finish -> specular); the face decals get no ink outline; heroGlow burns with the blade's edge (update()).
   */
  private buildModelBody(hm: ModelData, heroMeshes: AbstractMesh[]): void {
    const stage = this.stage, J = this.j;
    const glow = (this.bodyGlow = stage.emissive("heroGlowM", stage.look.hero.glow, 0.25));
    const mats = modelMaterials(stage, "hero", hm, () => glow);
    for (const [name, m] of mats) if (!hm.materials.get(name)!.glow) this.flashMats.push(m);
    const nodes: Record<string, TransformNode> = {
      hero: this.root, hips: this.hips, torso: J.torso, head: J.head, shR: J.shR, elR: J.elR, wrR: J.wrR, shL: J.shL, elL: J.elL, wrL: this.handL,
      hipR: J.hipR, knR: J.knR, hipL: J.hipL, knL: J.knL, tailR: this.tails.R, tailL: this.tails.L,
    };
    for (const name of partNodes(hm)) {
      const parent = nodes[name];
      if (!parent) continue;
      for (const m of nodeMeshes(stage, hm, name, parent, "hero_" + name, mats, { outline: heroOutlined })) {
        if (m.material !== glow) heroMeshes.push(m); // lit by the hero key light, hides glow behind it
      }
    }
  }

  private buildSword(hand: TransformNode): void {
    const { scene, look } = this.stage;
    const sword = (this.sword = new TransformNode("sword", scene));
    sword.parent = hand;
    this.bladeBase = new TransformNode("bladeBase", scene);
    this.bladeBase.parent = sword;
    this.bladeTip = new TransformNode("bladeTip", scene);
    this.bladeTip.parent = sword;
    this.edgeMat = this.stage.emissive("edgeM", look.hero.glow, 0.25);
    const bm = this.stage.models.get("blade");
    if (bm) {
      // blade.glb: its sword node's parts; the glow edges are the driven edge material
      nodeMeshes(this.stage, bm, "sword", sword, "sword", modelMaterials(this.stage, "sword", bm, () => this.edgeMat, ["sword"]));
      this.bladeBase.position.set(...anchorAt(bm, "bladeBase", SWORD_ANCHORS.bladeBase));
      this.bladeTip.position.set(...anchorAt(bm, "bladeTip", SWORD_ANCHORS.bladeTip));
      this.bladeLen = Math.abs(this.bladeTip.position.y);
      this.swordGripL = anchorAt(bm, "gripL", SWORD_ANCHORS.gripL)[1];
      return;
    }
    this.bladeBase.position.set(...SWORD_ANCHORS.bladeBase);
    this.bladeTip.position.set(...SWORD_ANCHORS.bladeTip);
    const mk = (m: Mesh, mat: Material, pos: [number, number, number]) => {
      m.parent = sword;
      m.material = mat;
      m.position.set(...pos);
      m.isPickable = false;
      this.stage.caster(m);
      return m;
    };
    // Sized to read at gameplay distance (~6 m): a broad, thick blade with a dark outline, a bright
    // steel face, glowing edges on both sides and a point, so it never collapses to a hairline.
    mk(MeshBuilder.CreateCylinder("grip", { diameter: 0.05, height: 0.26 }, scene), this.stage.mat("grip", look.hero.body), [0, -0.02, 0]);
    this.stage.outline(mk(MeshBuilder.CreateBox("guard", { width: 0.38, height: 0.06, depth: 0.09 }, scene), this.stage.mat("guardM", look.hero.trim, { spec: 0.6 }), [0, -0.14, 0]));
    const steel = this.stage.mat("bladeM", "#dfe4ef", { spec: 0.9, power: 120, rimScale: 0.4 });
    this.stage.outline(mk(MeshBuilder.CreateBox("blade", { width: 0.15, height: 1.05, depth: 0.045 }, scene), steel, [0, -0.68, 0]));
    const point = mk(MeshBuilder.CreateCylinder("point", { diameterTop: 0, diameterBottom: 0.15, height: 0.2, tessellation: 4 }, scene), steel, [0, -1.3, 0]);
    // a 4-sided cone is a diamond on the x / z axes: flattening z leaves a blade-shaped point along x
    point.rotation.set(Math.PI, 0, 0);
    point.scaling.z = 0.3;
    this.stage.outline(point);
    mk(MeshBuilder.CreateBox("edge", { width: 0.028, height: 1.02, depth: 0.05 }, scene), this.edgeMat, [0.078, -0.68, 0]);
    mk(MeshBuilder.CreateBox("edgeBack", { width: 0.02, height: 1.0, depth: 0.05 }, scene), this.edgeMat, [-0.078, -0.68, 0]).scaling.x = 0.8;
    mk(MeshBuilder.CreateBox("fuller", { width: 0.035, height: 0.8, depth: 0.05 }, scene), this.stage.mat("fullerM", "#3a3550"), [0, -0.6, 0]);
  }

  /**
   * Dodge roll this frame: `k` 0..1 through the roll, (wx, wz) its direction (world), `stopped` whether something
   * holds him in place (sliding along a wall is not stopped: item #25 round 3), `invuln` whether the i-frames are on,
   * `wall` how far along it (m, from where it started) a wall stops the hero (the view's look ahead; Infinity = none).
   */
  roll(k: number, wx: number, wz: number, stopped: boolean, invuln: boolean, wall = Infinity): void {
    if (this.rollLastK < 0 || k < this.rollLastK - 0.2) {
      // a new roll: at a wall it reaches before the ball has come round, a low rush into a brace instead
      const reach = (wall * 60) / DODGE.dash;
      this.rollDive = reach < ROLL_WALL_F;
      this.rollBlockF = this.rollDive ? reach : -1;
      this.rollBlockTurn = 0;
      this.rollSide = 0;
    }
    this.rollK = k;
    this.rollLastK = k;
    const l = Math.hypot(wx, wz);
    if (l > 1e-3) this.rollDir.set(wx / l, 0, wz / l);
    this.rollStopped = stopped;
    this.shimmer = invuln ? 1 : 0;
  }

  /** Air jump: the tucked body turns one forward somersault. */
  flip(): void {
    this.flipT = 0;
  }

  /** Locomotion pose; takes effect when no move or stance is playing. */
  setPose(name: PoseName, dur = 0.12): void {
    this.pose = name;
    this.locoDur = Math.max(dur, 0.001);
  }

  /** The next source change shows its pose at once (debug previews). */
  snap(): void {
    this.snapNext = true;
    this.snapLayers = true;
  }

  /**
   * @param speed horizontal speed (m/s) for the run cycle and coat flutter
   * @param airborne whether the hero is off the ground
   */
  update(dt: number, t: number, pos: Vector3, yaw: number, speed: number, airborne: boolean, act: HeroAct, rootAt: RootHistory): void {
    // which way he is moving (the root over this frame): the legs plan footprints along the floor ahead only while
    // that is the way he faces (turning round on a stair, the line ran off its side)
    const mx = pos.x - this.at.x, mz = pos.z - this.at.z, md = Math.hypot(mx, mz);
    if (dt > 0 && md > 0.3 * dt && md < 2) this.moveDir.set(mx / md, 0, mz / md);
    else if (dt > 0) this.moveDir.set(Math.sin(yaw), 0, Math.cos(yaw)); // standing (or a jump of the root): the way he faces
    this.at.copyFrom(pos);
    this.atYaw = yaw;
    const m = act.move;
    const acting = m !== null || act.state === "charge" || act.state === "guard" || act.state === "hurt" || act.hurt !== null;
    const ready = !acting && !airborne && speed < READY_MAX_SPEED ? act.ready ?? null : null;

    // 1. pick the source and cross-fade when it changes
    const key = act.hurt ? "hurt:" + act.hurt : m ? (act.landF >= 0 ? "land:" : "move:") + m.id : acting ? act.state + act.chargeLevel : ready ? "ready:" + ready.from.id : "loco:" + this.pose;
    const restarted = m !== null && key === this.srcKey && act.f + 0.5 < this.lastF;
    if (key !== this.srcKey || restarted) this.beginBlend(this.srcKey, key, m);
    this.srcKey = key;
    this.lastF = act.f;

    // 2. the target pose for this frame
    const T = this.target;
    if (act.hurt) {
      sampleHurt(act.hurt, act.hurtK, T);
      // a broken guard leaves him swaying off balance
      if (act.hurt === "stagger") T.torso.multiplyInPlace(eulerQuatToRef(Math.sin(t * 11) * 4, 0, Math.sin(t * 13) * 6, this.q));
      if (act.hurt === "down" || act.hurt === "ko") T.torso.multiplyInPlace(eulerQuatToRef(Math.sin(t * 2.4) * 1.5, 0, 0, this.q));
    } else if (m) {
      if (act.landF >= 0) sampleLanding(m, act.landF, T);
      else sampleMove(m, act.f, T);
    } else if (act.state === "charge") {
      sampleCharge(act.chargeLevel, T);
      // tremble grows with the charge: the body strains to hold it
      const k = 0.4 + act.chargeLevel * 0.8;
      T.torso.multiplyInPlace(eulerQuatToRef(Math.sin(t * 47) * 0.8 * k, Math.sin(t * 39 + 1) * 0.9 * k, 0, this.q));
    } else if (act.state === "guard") copyPose(GUARD_Q, T);
    else if (act.state === "hurt") sampleHurt("flinch", 0, T);
    else if (ready) {
      // hold the finished swing's follow-through (its last frame is the blend back to idle), easing toward the
      // branch's windup: the next move reads before it comes
      const an = anchorsOf(ready.from);
      const a0 = an[an.length - 2] ?? 0, a1 = an[an.length - 1] ?? ready.from.frames;
      sampleMove(ready.from, a0 + (a1 - a0) * READY_HOLD, T);
      sampleMove(ready.to, anchorsOf(ready.to)[1] ?? 0, this.readyTo);
      blendPose(T, this.readyTo, READY_LEAN * easeOut3(Math.min(1, ready.since / READY_EASE_FRAMES)), T, true);
    } else if (this.rollK >= 0) this.rollTarget(T, this.rollK * DODGE.frames);
    else copyPose(POSE_QUATS[this.pose], T);
    // scythe: in hand while it attacks (its moves, the charge stance, the guard, a pause-branch ready pose) and for
    // SCYTHE_STOW s after, held upright at his side (round 9 carry); otherwise (round 11, decision "Scythe carry")
    // it goes onto the back: running, jumping, gliding, casting, shooting, hurt
    const scyEquipped = act.weapon === "scythe" && act.scytheOut !== false;
    const scyUse = scyEquipped && !act.gunsOut && ((m !== null && m.weapon === "scythe") || act.state === "charge" || act.state === "guard" || ready !== null);
    this.scyHold = scyUse ? SCYTHE_STOW : Math.max(0, this.scyHold - dt);
    // hanging / shimmying (STOW_POSES) always stows it on the back
    const stowed = !acting && STOW_POSES.has(this.pose);
    const scy = scyEquipped && !act.gunsOut && !stowed && (scyUse || (this.scyHold > 0 && !m && !(airborne && !acting)));
    if (scy && !m && !acting && !ready) scytheCarry(T, this.pose);
    else if (scyEquipped && !scy && !m && !acting && !ready && !act.gunsOut) scytheStowedArm(T, this.pose);
    // a ground move carried into the air (launcher follow jump) tucks its legs
    // air guard pulls the knees right up (the hang reads as a held tuck, not a standing guard in mid-air)
    const guardAir = act.state === "guard" && airborne;
    this.airLegs = lerp(this.airLegs, (m && !m.air && airborne) || guardAir ? 1 : 0, 1 - Math.exp(-14 * dt));
    if (this.airLegs > 0.01) for (const jn of LEGS) Quaternion.SlerpToRef(T[jn], (guardAir ? POSE_QUATS.airJump : POSE_QUATS.jump)[jn], this.airLegs, T[jn]);

    // 3. blend from the snapshot
    if (this.blending) {
      this.blendT += dt;
      // (into a roll less steeply: easeOut3 folded him up in its first frame)
      const u = Math.min(1, this.blendT / this.blendDur), k = this.srcKey === "loco:dodge" ? u * (2 - u) : easeOut3(u);
      blendPose(this.from, T, k, this.shown, true);
      if (k >= 1) this.blending = false;
    } else copyPose(T, this.shown);

    // 4. trail first: it poses the arm chain at earlier frames, the real pose goes on after
    this.updateTrail(act, yaw, rootAt);

    // 5. apply
    this.applyPose(this.shown, t);
    // guns out (a shot this frame, or the gun layer up): no somersault, the guns keep pointing along the shots
    this.flipLayer(dt, acting, Math.max(this.firedNow && act.gunsOut ? 1 : 0, this.gunK));
    const rolling = this.rollK >= 0 && !acting;
    const rf = rolling ? this.rollK * DODGE.frames : -1;
    // stopped short (a wall) while still balled up: the roll turns into a bump (stopped once it has opened, it just
    // skids to a stop: switched into the ball and the bump then, it popped)
    if (rolling && this.rollBlockF < 0 && rf > 0.75 && rf < ROLL_OPEN && this.rollStopped) {
      this.rollBlockF = rf;
      this.rollBlockTurn = rollTurn(rf);
    }
    if (this.rollK < 0) this.rollLastK = -1;
    if (!rolling) this.rollTuck = 0;
    this.rollK = -1;
    this.ghost.update(dt);
    this.glideK = lerp(this.glideK, !acting && this.pose === "glide" ? 1 : 0, 1 - Math.exp(-10 * dt));
    if (this.glideK > 0.01) {
      // wing tips ride the air: a slow bank and wobble
      this.j.torso.rotationQuaternion!.multiplyInPlace(eulerQuatToRef(0, 0, Math.sin(t * 1.7) * 7 * this.glideK, this.q));
    }
    // a walking hold (human shield) keeps its arms on the victim but its legs walk
    const walking = m?.walk !== undefined;
    // the arm swing's arms: the sword carried in the right hand, the right hand empty (fists, whip handle, the scythe on
    // the back, the sword thrown), the scythe held upright (its own carry pose)
    this.armMode = scy ? "left" : act.weapon === "blade" && act.bladeOut && !this.gear.swordOnBack ? "sword" : "free";
    // the root first: the arm layer orients the sword hand in the world
    this.root.position.copyFrom(pos);
    this.root.rotation.y = yaw;
    // the roll's legs are its own until he rises out of the crouch (the run cycle at 21 m/s ran through it; braced at a
    // wall, to its end), the cycle's after
    this.gaitStair = act.gaitStair ?? 0;
    this.gaitPull = act.gaitPull ?? 1;
    this.runLayer(dt, act.gait !== undefined ? act.gait * Math.PI * 2 : t * 15, speed, airborne, acting && !walking, walking, rolling && (rf < ROLL_RISE || this.rollBlockF >= 0));
    if (rolling) {
      this.rollLayer(rf, pos, yaw, dt);
      // (rising, no boot in the floor: the crouch and the run cycle blending sank one 0.16 m)
      if (rf >= DODGE.dashFrames && !airborne) {
        for (const n of this.rollChain) n.computeWorldMatrix(true); // (as they stand now: the knees' parents moved)
        this.standOnFloor(1, ROLL_STAND_MAX);
      }
    }
    // (not in the gun stance: the sim's barrel offsets were measured on it as it stands, combat/guns.ts GUN_BARRELS)
    else if (!airborne && !acting && !act.gunsOut) this.standOnFloor(1 - this.gunK);
    this.rollSettle(dt, pos, rf, !airborne && !acting && !act.gunsOut);
    this.root.position.copyFrom(pos);
    this.root.rotation.y = yaw;
    // the roll's blade eases out into the stance's carry, or a move's first ROLL_INTO_MOVE frames (taken at once, it
    // snapped out of the trail into the move's windup: item #25 review)
    if (!rolling) {
      if (this.armMode !== "sword" || (acting && act.f > ROLL_INTO_MOVE)) this.bladeHoldW = 0;
      else if (this.bladeHoldW > 0.005) {
        this.aimBlade(this.bladeHold, this.bladeHoldW);
        this.bladeHoldW = Math.max(0, this.bladeHoldW - dt / (acting ? ROLL_INTO_MOVE / 60 : ROLL_BLADE_OUT));
      }
    }
    // a move's first frames never hold the blade through the floor (out of a roll's crouch its windup hung it through)
    if (m && act.f < MOVE_FLOOR_FRAMES && this.armMode === "sword" && this.sword.isEnabled()) this.bladeOverFloor();
    this.coat(dt, t, speed, airborne, acting);
    // guns: arms thrown along the aim while shooting from neutral / the air (twin pistols spread a
    // little so both read from behind; the two-handed guns bring both hands together on one weapon)
    // hanging / shimmying / gliding needs both hands: guns and melee weapons are stowed meanwhile
    // (playtest 2 #14) a shot fired during a move's recovery raises the guns over that move too
    const handsBusy = !acting && STOW_POSES.has(this.pose);
    const gunsOut = act.gunsOut && !handsBusy;
    const gunWant = gunsOut && (!m || act.gunsInMove) && !act.hurt && act.state !== "guard" ? 1 : 0;
    // a shot's frame has the guns fully up (its flash and its bullet leave the raised muzzle, never a lowered hand)
    this.gunK = this.snapLayers || (this.firedNow && gunWant === 1) ? gunWant : lerp(this.gunK, gunWant, 1 - Math.exp(-(gunsOut ? 30 : 10) * dt));
    this.snapLayers = false;
    // the kick starts one sim frame after the shot (on the shot's own frame the gun is on the aim line the shot left
    // along) and fades out, by game time
    if (this.kickPending) {
      this.kickAt = t;
      this.kickPending = false;
    }
    const sinceKick = t - this.kickAt - KICK_DELAY;
    this.kick = sinceKick < 0 ? 0 : Math.max(0, 1 - sinceKick * (this.kickGun === "rocket" ? 3.5 : this.kickGun === "shotgun" ? 5 : 9));
    if (this.gunK > 0.01) this.gunLayer(act.gunAim, this.gunK, act.gun);
    this.firedNow = false;
    const castK = act.cast ? act.cast.k : 0;
    this.gear.update(t, act.weapon, act.gun, gunsOut, act.gunCharge, act.bladeOut, act.vial, act.cast && castK > 0 ? act.cast : null, handsBusy);
    if (act.ledge && !acting) this.ledgeHands(act.ledge, pos);
    this.scytheShown = scy;
    this.gear.placeScythe(scy ? "hand" : scyEquipped ? "back" : "off", rolling);
    if (scy) this.gripLayer(this.shown.grip, true, this.gear.scythe.gripL);
    else if (!this.gear.swordOnBack) this.gripLayer(this.shown.grip, act.bladeOut, this.swordGripL);
    // a blocked hit shoves the guard back toward the body, then it springs out again
    this.kickBack = Math.max(0, this.kickBack - dt * 6);
    if (this.kickBack > 0) {
      const k = this.kickBack * this.kickBack;
      this.j.torso.rotationQuaternion!.multiplyInPlace(eulerQuatToRef(-14 * k, 0, 0, this.q));
      this.j.shR.rotationQuaternion!.multiplyInPlace(eulerQuatToRef(18 * k, 0, 0, this.q));
    }
    // hurt: red rim flash
    this.redK = Math.max(0, this.redK - dt * 4);
    const rk = this.redK * this.redK * 0.9;
    // Trigger Surge: a pulsing rim in the surge colour (the hurt flash takes over the rim while it runs)
    this.surgeK = lerp(this.surgeK, act.surge ? 1 : 0, 1 - Math.exp(-6 * dt));
    const sk = this.surgeK * (0.55 + Math.sin(t * 7) * 0.15);
    // dodge i-frames: a flickering cool rim (subtle: it only says "can't be touched right now")
    this.shimmerK = lerp(this.shimmerK, this.shimmer, 1 - Math.exp(-20 * dt));
    this.shimmer = 0;
    const ik = this.shimmerK * (0.3 + Math.sin(t * 50) * 0.12);
    const k = Math.max(rk, sk, ik);
    const redW = k > 0 ? rk / k : 1;
    const coolW = k > 0 && ik >= k && rk < k ? 1 : 0;
    for (const mat of this.flashMats) {
      mat.emissiveColor.set(k, k, k);
      const f = mat.emissiveFresnelParameters;
      if (f) {
        Color3.LerpToRef(this.rimSurge, this.rimRed, redW, f.leftColor);
        if (coolW) f.leftColor.copyFrom(this.rimCool);
      }
    }

    // 6. blade glow: charge levels, active swings, guard, perfect guard, surge
    let want = 0.4;
    if (act.state === "charge") want = act.chargeLevel === 2 ? 2.4 + Math.sin(t * 26) * 0.5 : act.chargeLevel === 1 ? 1.3 : 0.6;
    else if (m && this.inWindow(m, act.f)) want = 1.1;
    else if (act.state === "guard") want = 0.8;
    else if (ready?.armed) want = 1.5 + Math.sin(t * 18) * 0.3; // the pause branch is live: the blade gleams
    if (act.surge) want = Math.max(want, 1.2);
    this.perfectK = Math.max(0, this.perfectK - dt * 3);
    want = Math.max(want, this.perfectK * 3.5);
    this.glow = lerp(this.glow, want, 1 - Math.exp(-18 * dt));
    const hot = Math.min(1, (this.glow - 0.25) / 1.2);
    Color3.LerpToRef(this.edgeBase, act.surge ? this.edgeSurge : this.edgeHot, Math.max(0, hot), this.edgeMat.emissiveColor);
    // surge trails burn hotter: whiter edge, brighter band (the surge colour matches the slash colour
    // in every look, so a tint alone would not show)
    if (act.surge !== this.trailSurge) {
      this.trailSurge = act.surge;
      const edge = act.surge ? Color3.Lerp(this.edgeSurge, Color3.White(), 0.35) : this.edgeHot;
      this.trail.mat.setColor3("edge", edge);
    }
    // heavy swings burn brighter than light ones
    // round 11: the chain's trail is a faint smear behind the links, not a beam (the links carry the swing)
    const whipTrail = m !== null && trackFor(m)?.trailFrom === "whip";
    const gain = (act.surge ? 3.2 : 2.2) * (m && heavyMove(m) ? TRAIL_HEAVY_GAIN : 1) * (whipTrail ? WHIP_TRAIL_GAIN : 1);
    if (gain !== this.trailGain) {
      this.trailGain = gain;
      this.trail.mat.setFloat("gain", gain);
    }
    this.edgeMat.emissiveColor.scaleToRef(Math.max(1, this.glow), this.edgeMat.emissiveColor);
    // hero.glb's bracer seams burn with the blade (charge, swings, perfect guard, surge)
    if (this.bodyGlow) this.bodyGlow.emissiveColor.copyFrom(this.edgeMat.emissiveColor);
    if (scy) this.gear.scythe.edge.emissiveColor.copyFrom(this.edgeMat.emissiveColor);

    // the weapon in hand anchors the VFX (the scythe's blade when it is out)
    const tipN = scy ? this.gear.scythe.tip : this.bladeTip, baseN = scy ? this.gear.scythe.base : this.bladeBase;
    computeTips(scy ? this.chainScythe : this.chain);
    // blade tip velocity (the swing direction: slash-parry streaks run along it)
    if (dt > 0) this.tipVel.copyFrom(tipN.absolutePosition).subtractInPlace(this.tipWorld).scaleInPlace(1 / dt);
    this.tipWorld.copyFrom(tipN.absolutePosition);
    this.baseWorld.copyFrom(baseN.absolutePosition);
    // the whip last: it needs the final hand pose; its trail samples the lash curve, not the arm chain
    this.whip.update(dt, t, act.weapon === "whip" && !act.gunsOut, m && act.landF < 0 ? m : null, act.f, act.state, act.chargeLevel, this.root.position, yaw, act.lash ?? null);
    if (m && act.landF < 0 && trackFor(m)?.trailFrom === "whip") this.whipTrail(m, act, yaw, rootAt);
  }

  /** Whip trail: a band along the last stretch of the lash, re-sampled at earlier move frames like the blade's. */
  private whipTrail(m: MoveDef, act: HeroAct, yaw: number, rootAt: RootHistory): void {
    // no trail on a reel's latch (round 11): the move resumes inside it after the flight, and its curve (the tip
    // thrown 8 m out) smeared a streak past the victim
    const wins = this.whip.visible && !this.whip.anchored ? trailWindows(m).filter((w) => !m.hits.some((h) => h.reel && w[0] === Math.max(0, h.from - 1))) : [];
    let win: [number, number] | undefined;
    for (const w of wins) if (act.f >= w[0]) win = w;
    if (!win) {
      this.trail.end(0);
      return;
    }
    const end = win[1] + TRAIL_FOLLOW;
    const head = Math.min(act.f, end);
    const fade = act.f <= end ? 1 : 1 - (act.f - end) / TRAIL_FADE;
    if (fade <= 0) {
      this.trail.end(0);
      return;
    }
    const tail = Math.max(win[0], head - (TRAIL_HIST[m.id] ?? WHIP_TRAIL_HIST));
    const n = Math.min(TRAIL_MAX, Math.floor((head - tail) / TRAIL_STEP) + 1);
    this.v2.copyFrom(this.root.position);
    this.trail.begin();
    for (let i = 0; i < n; i++) {
      const sf = head - i * TRAIL_STEP;
      rootAt(act.f - sf, this.v);
      // round 11: a dash / reel moved the hero metres between two samples: the trail stops there (it smeared the
      // whole flight into one long streak past the target)
      if (i > 0 && Vector3.DistanceSquared(this.v, this.wPrev) > WHIP_TRAIL_JUMP * WHIP_TRAIL_JUMP) break;
      this.wPrev.copyFrom(this.v);
      this.whip.pointAt(m, sf, WHIP_TRAIL_BASE, this.v, this.v2, yaw, this.wA);
      this.whip.pointAt(m, sf, 1, this.v, this.v2, yaw, this.wB);
      this.trail.push(this.wA, this.wB);
    }
    this.trail.end(fade);
  }

  private beginBlend(prev: string, next: string, m: MoveDef | null): void {
    if (this.snapNext) {
      this.snapNext = false;
      this.blending = false;
      return;
    }
    copyPose(this.shown, this.from);
    this.blendT = 0;
    this.blending = true;
    if (next.startsWith("move:") && m) {
      // quick enough that short windups (4 frames) still reach their cocked pose; out of a roll's crouch a little
      // longer (it stood up out of the skid in one frame: item #25 review)
      const windup = anchorsOf(m)[1] ?? 6;
      this.blendDur = prev === "loco:dodge" ? Math.min(ROLL_INTO_MOVE / 60, (windup * 0.8) / 60) : Math.min(0.05, (windup * 0.5) / 60);
    } else if (next === "loco:dodge") this.blendDur = ROLL_ENTER / 60;
    else if (next.startsWith("land:")) this.blendDur = 0.03;
    else if (next.startsWith("charge")) this.blendDur = prev.startsWith("charge") ? 0.15 : 0.12;
    else if (next.startsWith("loco:")) this.blendDur = prev.startsWith("loco:") ? this.locoDur : 0.12;
    else this.blendDur = 0.06;
  }

  private applyPose(p: PoseQuats, t: number): void {
    for (const jn of JOINTS) this.j[jn].rotationQuaternion!.copyFrom(p[jn]);
    const breathe = this.srcKey === "loco:idle" ? Math.sin(t * 2.2) * 0.012 : 0;
    this.applyScalars(p, breathe);
  }

  private applyScalars(p: PoseQuats, lift: number): void {
    this.hips.position.set(0, 0.98 - p.crouch * 0.42 + lift, p.fwd);
    Quaternion.RotationYawPitchRollToRef(p.spin * DEG, p.tip * DEG, 0, this.hips.rotationQuaternion!);
  }

  /**
   * Air-jump somersault: whole-body pitch about the hips, easing out of the spin. `still` > 0 (the gun layer is up;
   * review of playtest 2 #14): the somersault is called off for good, so the body stays upright with the guns pointing
   * along the shots, and does not catch up on the spin when the guns go away.
   */
  private flipLayer(dt: number, acting: boolean, still: number): void {
    if (this.flipT < 0) return;
    this.flipT += dt / FLIP_TIME;
    if (this.flipT >= 1 || acting || still > 0.01) {
      this.flipT = -1;
      return;
    }
    const k = 1 - (1 - this.flipT) * (1 - this.flipT);
    Quaternion.RotationYawPitchRollToRef(this.shown.spin * DEG, (this.shown.tip + k * 360) * DEG, 0, this.hips.rotationQuaternion!);
    this.hips.position.y += Math.sin(this.flipT * Math.PI) * 0.12;
  }

  /**
   * Run cycle blended over the pose by speed; fades out while a move or stance plays. `ph` = the gait clock's cycle
   * (rad); `cut` drops it at once (the dodge roll folds the legs in on its first frame).
   */
  private runLayer(dt: number, ph: number, speed: number, airborne: boolean, acting: boolean, legsOnly = false, cut = false): void {
    const moving = !acting && !airborne && speed > 0.5;
    const ease = 1 - Math.exp(-12 * dt);
    this.run = cut ? 0 : lerp(this.run, moving ? Math.min(1, speed / 7.5) : 0, ease);
    // the legs take the full cycle from a walk on (the arms and torso keep easing in with speed): at part weight the
    // swing was too short for the stride and the planted boot slid
    // (in quickly when moving off: a part-weight blend of the pose's legs and the cycle's misses the floor; slower
    // while he rises out of a roll's crouch, whose boots standOnFloor keeps up: he shot up 0.24 m in a frame)
    const legsTo = moving ? Math.min(1, speed / 1.5) : 0;
    this.runLegs = cut ? 0 : lerp(this.runLegs, legsTo, legsTo > this.runLegs ? 1 - Math.exp((this.rollLastK >= 0 ? -11 : -24) * dt) : ease);
    // legs at rest, a jump of the root (placePlayer, a respawn) or a snap turn: the next stance plants afresh
    const jumped = !(Vector3.Distance(this.at, this.lastAt) < Math.max(0.6, speed * dt * 1.5 + 0.3));
    const turned = Math.abs(Math.atan2(Math.sin(this.atYaw - this.lastYaw), Math.cos(this.atYaw - this.lastYaw))) > 0.8;
    if (this.runLegs <= 0.01 || jumped || turned) this.plants[0].n = this.plants[1].n = this.nexts[0]!.n = this.nexts[1]!.n = NaN;
    this.lastAt.copyFrom(this.at);
    this.lastYaw = this.atYaw;
    if (this.run <= 0.01 && this.runLegs <= 0.01) {
      this.stanceDbg[0] = this.stanceDbg[1] = false;
      return;
    }
    const J = this.j, sl = this.runLegs, q = this.q;
    const mix = (n: TransformNode, k: number) => Quaternion.SlerpToRef(n.rotationQuaternion!, q, k, n.rotationQuaternion!);
    // The legs by the stride (speed / the gait clock's cadence, sim/gait.ts FOOTFALL). Each boot lands on a footprint
    // planned along the run line (moved whole onto the tread under the ball of the foot on a stair) and that
    // footprint stays put in the world for its whole stance (the hips move on over it), so a planted boot never
    // slides; the hip joint's height decides how the knee bends. A boot touches down touchLead before its footstep
    // sounds (FOOTFALL.contact), its mid-stance half a stance later; the left leg half a cycle after the right.
    // A run's stride is longer than the legs reach (a flight phase); a walk's stance reaches a little past half a
    // step, so a boot is always down. The reach comes from the hips before their bob (a reach changing within a
    // step slid the footprint).
    const walkK = 1 - Math.max(0, Math.min(1, (speed - 4) / 3));
    const stride = speed / (cadenceAt(speed, this.gaitStair) * this.gaitPull);
    const poseH = this.hips.position.y - 0.02;
    const restH = poseH - WALK_DROP * walkK;
    const plantMax = SOLE_HALF + Math.sqrt(Math.max(0, PLANT_MAX * PLANT_MAX - restH * restH));
    // on a stair (the run line's floor steep under him) the boots land closer under the hips: a step down a 0.55 m
    // riser cannot reach as far as one on the flat (the run takes short steps; the walk, a tread a step, still
    // overlaps its stances: a boot is always down). Its stances shift: going down the boot lands nearly under the
    // hips and the one behind lowers them; going up it lands well ahead and the one behind lifts off under them
    // (both boots are within reach of the hips as they change over, a riser apart)
    this.buildProfile();
    const slope = this.slopeAt();
    const stairK = Math.max(0, Math.min(1, (Math.abs(slope) - 0.25) / 0.35));
    // (walking up a tall step, the boot behind leaves its tread a hair before the next one is down: over a knee bent
    // double on the tread above, the hips are out of its reach)
    const overlap = walkK * (this.profSteps && slope > 0 ? WALK_OVERLAP * (1 - stairK) : WALK_OVERLAP);
    const stairCap = lerp(1, Math.max(STAIR_REACH, stride * (walkK * 0.5 + overlap)), stairK);
    const reach = Math.max(0.02, Math.min(stride * (0.5 + overlap), LEG * Math.sin(legCap(stride)), plantMax, stairCap));
    // (on steps the boots land where the gait clock brings a tread's middle: FOOTFALL.treads)
    const shift = stairK * (this.profSteps ? treadAhead(speed, slope > 0) - reach : slope > 0 ? STAIR_SHIFT[0] : -STAIR_SHIFT[1]);
    const upStair = stairK > 0.05 && slope > 0;
    // (walking up, a boot stands further back on its tread: its knee, bent double, comes forward to the next riser)
    this.treadMid = !this.profSteps ? 0 : TREAD_MID * (slope > 0 ? 1 - walkK : 1);
    const half = Math.max(0.05, Math.min(0.3, reach / (2 * stride))); // half the stance, in cycles
    const midR = FOOTFALL.contact - FOOTFALL.touchLead + half;
    const cyc = ph / (Math.PI * 2), lift = swingLift(speed);
    /** The cycle as the legs run it (rad): the right leg mid-stance at pi, the left at 0 (arms, bob, coat follow it). */
    const lp = (cyc - midR + 0.5) * Math.PI * 2;
    // a walk's hips are highest at mid-stance (it vaults over a nearly straight leg, the rigid boot flat) and lowest
    // with both boots down; a run's lowest at mid-stance and highest mid-flight
    // (mq: how far, rad, from the nearer boot's mid-stance; ws: half a stance)
    const runK = 1 - walkK, ws = 2 * Math.PI * half;
    let mq = lp - Math.PI * Math.floor(lp / Math.PI);
    if (mq > Math.PI / 2) mq = Math.PI - mq;
    const fl = Math.max(0, (mq - ws) / Math.max(1e-3, Math.PI / 2 - ws));
    const runBob = RUN_LIFT + (mq < ws ? -RUN_DIP * Math.cos((Math.PI / 2) * (mq / ws)) ** 2 : RUN_UP * fl * (2 - fl));
    const bob = Math.max(-0.15, Math.min(0.15, runK * this.run * runBob + walkK * (Math.abs(Math.cos(lp)) * 0.05 - WALK_DROP) * sl));
    // The hips ride over the boots' floors: each boot standing on its floor holds them at their height over it (the
    // pose's, lower when the boot is far ahead / behind: within its reach), and a boot about to land or just lifted
    // off holds them too, fading with the distance the hips travel from it (SUPPORT_SIGMA): on a stair the hips rise
    // and fall with the treads the boots land on, smoothly through a flight. Standing boots also bound them: within
    // reach, and over a folded knee (HIP_MIN).
    // (going down, no crouch: a landing leg reaching down nearly straight, not a crouched scramble)
    const nom = poseH + bob - (slope > 0 ? STAIR_CROUCH * stairK : 0);
    let sumW = 0, sumY = 0, top = Infinity, low = -Infinity, lowLand = -Infinity;
    /** `bound`: 1 = a standing boot (within reach, over its folded knee), 0..1 = a boot landing (within reach, fading in), 0 = none. */
    const anchor = (x: number, y: number, w: number, bound: number) => {
      const d = Math.max(0, Math.abs(x) - SOLE_HALF);
      const reachH = Math.sqrt(Math.max(0, PLANT_MAX * PLANT_MAX - d * d)) - 0.005;
      sumW += w;
      sumY += w * (y + nom);
      if (bound <= 0) return;
      top = Math.min(top, y + reachH + (1 - bound) * 50);
      // (a folded leg's length is what is bounded: a boot left behind on the tread above, the hips come down past it)
      if (bound >= 1) low = Math.max(low, y + (x > 0 ? HIP_MIN : Math.sqrt(Math.max(0, HIP_MIN * HIP_MIN - x * x))));
    };
    const pace = 2 * stride; // m the hips move a cycle
    const backReach = SOLE_HALF + Math.sqrt(Math.max(0, PLANT_MAX * PLANT_MAX - (poseH - 0.1) * (poseH - 0.1))) + 0.05;
    for (let k = 0; k < 2; k++) {
      // cycles since this leg's touch-down phase: stance n starts at u = n and lasts the stance it landed with (a
      // stance length changing under a planted boot, at a stair's foot, kept it down while the hips ran on)
      const u = cyc - (FOOTFALL.contact - FOOTFALL.touchLead) - k * 0.5, n = Math.floor(u), f = u - n;
      const plant = this.plants[k]!, g = this.feet[k]!;
      const h2 = plant.n === n ? plant.span : 2 * half;
      g.stance = f <= h2;
      if (g.stance) {
        // it lands where its swing was headed (the footprint planned for this stance); a stance entered part-way
        // (moving off) plants within the stance's reach, not off the back of a ledge
        const next = this.nexts[k]!;
        if (plant.n !== n && next.n === n) {
          plant.n = n;
          plant.x = next.x;
          plant.z = next.z;
          plant.y = next.y;
          plant.span = 2 * half;
        } else if (plant.n !== n) {
          // (one already standing as he moves off lifts by the time the other first lands: it outlasted that landing,
          // both boots down as the step sounded)
          this.lockPlant(plant, n, shift + Math.max(-reach, Math.min(reach, reach - f * pace)), Math.min(2 * half, 0.49));
        }
        g.aX = this.along(plant);
        g.aY = plant.y;
        // a standing sole off its tread (planted along the line of a turn: turning round at a stair's top, it stood
        // half over the nosing once the turn ended) moves onto the tread under it (the nearest place, TREAD_EDGE in)
        if (sl > 0.9 && (!this.onTread(g.aX - SOLE_HALF, plant.y) || !this.onTread(g.aX + SOLE_HALF, plant.y))) {
          this.snapBack = false;
          this.lockPlant(plant, n, g.aX, plant.span);
          this.snapBack = true;
          g.aX = this.along(plant);
          g.aY = plant.y;
        }
        // a boot left behind out of the leg's reach (planted standing, then he sped off) lifts now and swings on
        if (g.aX < -backReach) {
          plant.span = Math.max(0, f - 1e-6);
          g.stance = false;
        } else {
          anchor(g.aX, g.aY, support(0), 1);
          continue;
        }
      }
      // in the air: from the footprint it lifted off (its plant; else where the cycle had it) to the next one
      g.n = n;
      const s2 = plant.n === n ? plant.span : 2 * half;
      g.span = 1 - s2;
      g.t = (f - s2) / g.span;
      if (plant.n === n) {
        g.aX = this.along(plant);
        g.aY = plant.y;
      } else {
        // no footprint of its own yet (moving off, a jump of the clock): it leaves from the floor under the hips
        g.aX = shift + reach - f * pace;
        g.aY = this.profAt(0);
      }
      this.planNext(k, n + 1, shift + reach + (1 - f) * pace);
      g.bX = this.along(this.nexts[k]!);
      g.bY = this.nexts[k]!.y;
      const da = g.t * g.span * pace, db = (1 - g.t) * g.span * pace, near = db / SUPPORT_SIGMA;
      anchor(g.aX + da, g.aY, support(da), 0);
      anchor(g.bX - db, g.bY, support(db), Math.exp(-near * near));
      // (a boot about to land on a higher tread lifts them over its folded knee as it comes, as far as the standing
      // boot lets them: bounded only once down, they jumped 0.35 m up in a frame as it landed, running up the stair)
      lowLand = Math.max(lowLand, g.bY + HIP_MIN - db * LAND_LOW);
    }
    // on a stair they ride the stair's slope (its floor averaged over a tread: RAMP_HALF), not tread by tread: they
    // stayed level over a tread, then dropped half a metre in two frames (item #25 review); the legs take the treads
    let hipY = sumW > 1e-30 ? sumY / sumW : this.rampAt() + nom;
    if (stairK > 0) hipY += (this.rampAt() + nom - hipY) * stairK;
    hipY = Math.max(low, Math.min(top, Math.max(hipY, Math.min(lowLand, top))));
    // never further from the pose's own height over the sim's feet than a stair's step either way
    hipY = Math.max(this.at.y + poseH - HIP_SPAN, Math.min(this.at.y + poseH + HIP_SPAN, hipY));
    this.hips.position.y += sl * (hipY - this.at.y + 0.02 - this.hips.position.y);
    this.hipH = this.hips.position.y - 0.02;
    const hipW = (this.hipW = this.at.y + this.hipH);
    // both legs solved against their floors: a planted boot rocks heel -> toe on its footprint, the swinging one
    // clears the floor by the speed's lift (SWING_LIFT) and arcs over a riser ahead
    for (let k = 0; k < 2; k++) {
      const g = this.feet[k]!, leg = k === 0 ? this.legR : this.legL;
      if (g.stance) {
        plantLeg(g.aX, hipW - g.aY, leg);
        g.swN = NaN;
      } else {
        // the swing runs from where the boot left (in the hips' frame at lift-off) to where it lands (in their frame
        // at touch-down): a pendulum under the hips, each end on its own floor
        if (g.swN !== g.n) {
          g.swN = g.n;
          g.a0 = hipW - g.aY;
        }
        // (it looks ahead for a riser to arc over no further than its own landing: going up, the riser past the tread
        // it lands on lifted it over the hips and swung it out sideways)
        this.clearMax = g.bX + SOLE_HALF + 0.03;
        swingLeg(g.t, g.aX + g.t * g.span * pace, hipW - g.aY, g.a0, g.bX - (1 - g.t) * g.span * pace, hipW - g.bY, pace * g.span, lift, Math.max(runK, upStair ? stairK : 0), this.clearR, leg);
      }
      this.stanceDbg[k] = sl > 0.5 && g.stance;
    }
    const legR = this.legR, legL = this.legL;
    // the thighs' directions are on the floor's terms: undo the hips' own lean / turn of the pose
    Quaternion.RotationYawPitchRollToRef(this.shown.spin * DEG, this.shown.tip * DEG, 0, this.q2).conjugateInPlace();
    for (const [leg, hip, kn, side] of [[legR, J.hipR, J.knR, 1], [legL, J.hipL, J.knL, -1]] as const) {
      // splayed so the boot stays LEG_SPLAY out from the hip however far the leg reaches (a fixed splay slid a
      // planted boot sideways as the knee bent)
      const splay = (side * LEG_SPLAY) / Math.max(0.4, Math.hypot(leg.sx, leg.sy));
      this.v.set(splay, -Math.cos(leg.th), Math.sin(leg.th)).rotateByQuaternionToRef(this.q2, this.v);
      aimQuatToRef([this.v.x, this.v.y, this.v.z], 0, undefined, q); mix(hip, sl);
      eulerQuatToRef(leg.kn / DEG, 0, 0, q); mix(kn, sl);
    }
    if (!legsOnly) this.armLayer(lp, speed);
  }

  /**
   * The arms against the legs (item #25; weight: the legs' cycle): bent elbows swinging in counter-phase, folding more
   * as they come forward, wider and harder with speed, and biased back at Quick Run (its strong lean stays the
   * pose's); the sword arm swings less and carries the blade trailing back and down past the hip, out from the legs;
   * the shoulders turn against the hips.
   */
  private armLayer(lp: number, speed: number): void {
    const J = this.j, q = this.q, w = this.runLegs;
    const mix = (n: TransformNode) => Quaternion.SlerpToRef(n.rotationQuaternion!, q, w, n.rotationQuaternion!);
    const swing = Math.sin(lp);
    const fast = Math.max(0, Math.min(1, (speed - 3) / 8.25)), rush = this.pose === "rush" ? 1 : 0;
    const amp = (24 + 18 * fast + 8 * rush) * DEG, back = (-4 * fast - 14 * rush) * DEG;
    const bend = 32 + 50 * fast + 8 * rush;
    const free = (sh: TransformNode, el: TransformNode, sx: number, sw: number) => {
      const a = back + amp * sw;
      aimQuatToRef([sx * (0.17 - 0.1 * Math.max(0, sw)), -Math.cos(a), Math.sin(a)], 0, undefined, q); mix(sh);
      eulerQuatToRef(-(bend + 28 * Math.max(0, sw) - (12 + 20 * fast) * Math.max(0, -sw)), 0, 0, q); mix(el);
    };
    if (this.armMode !== "busy") free(J.shL, J.elL, -1, swing);
    if (this.armMode === "free") free(J.shR, J.elR, 1, -swing);
    // the shoulders turn evenly either way with the arms (RUN_TWIST); walking, more upright (the run pose's lean read
    // hunched at a walk, the head down: item #25 review)
    const upright = this.pose === "run" ? (1 - fast) * w : 0;
    J.torso.rotationQuaternion!.multiplyInPlace(eulerQuatToRef(-WALK_UPRIGHT * upright, swing * (RUN_TWIST[0] + RUN_TWIST[1] * fast) * w, 0, this.q2));
    if (this.armMode !== "sword") return;
    // the sword arm: half the swing, out from the hip, the elbow bending a little more as it comes forward
    const a = back * 0.5 - 0.5 * amp * swing;
    aimQuatToRef([0.36, -Math.cos(a), Math.sin(a)], 0, undefined, q); mix(J.shR);
    eulerQuatToRef(-(30 + 18 * fast - 10 * swing), 0, 0, q); mix(J.elR);
    // the blade trails tip-up behind the hip, out to the side (it pointed down across both thighs: item #25 review),
    // rocking with the arm (the hero's frame: out, up, back)
    const fx = Math.sin(this.atYaw), fz = Math.cos(this.atYaw);
    const up = (RUN_BLADE_UP + 6 * swing) * DEG;
    const bx = 0.3 - 0.06 * fast, by = Math.sin(up), bz = -Math.cos(up) * (1 - 0.04 * swing);
    this.aimBlade(this.bladeDir.set(bx * fz + bz * fx, by, -bx * fx + bz * fz).normalize(), w);
  }

  /**
   * Points the sword hand's blade along `D` (world, unit), weight `w` from where it points now (the direction is
   * blended, not the wrist: a wrist slerp from the stance's carry swept the blade straight down through the floor),
   * its edge down so the flat faces out, and tipped up as far as it needs to keep its tip BLADE_CLEAR over the floor
   * (a low crouch coming out of a roll).
   */
  private aimBlade(D: Vector3, w: number): void {
    const J = this.j;
    J.wrR.computeWorldMatrix(true);
    const dir = Vector3.TransformNormalFromFloatsToRef(0, -1, 0, J.wrR.getWorldMatrix(), this.ikN).normalize();
    dir.scaleInPlace(1 - w).addInPlace(this.ikT.copyFrom(D).scaleInPlace(w));
    if (dir.lengthSquared() < 1e-6) dir.copyFrom(D);
    dir.normalize();
    this.liftDir(dir, this.bladeMinY(dir));
    const y = this.ikT.copyFrom(dir).negateInPlace();
    this.ikU.set(0, -1, 0).subtractInPlace(this.ikS.copyFrom(y).scaleInPlace(-y.y)).normalize();
    Vector3.CrossToRef(this.ikU, y, this.ikPole);
    this.orient(J.wrR, dir, this.ikPole, 1);
  }

  /** The least a blade along `dir` (world, unit) from the sword hand may point up (its y) to keep its tip BLADE_CLEAR over the floor there. */
  private bladeMinY(dir: Vector3): number {
    const H = this.j.wrR.absolutePosition, L = this.bladeLen;
    const floor = this.floorAt ? this.floorAt(H.x + dir.x * L, H.z + dir.z * L, H.y) : this.at.y;
    return Math.min(0.9, (floor + BLADE_CLEAR - H.y) / L);
  }

  /** Tips a unit direction up to at least `minY`, its heading kept. */
  private liftDir(dir: Vector3, minY: number): void {
    if (dir.y >= minY) return;
    const k = Math.sqrt(1 - minY * minY) / (Math.hypot(dir.x, dir.z) || 1);
    dir.set(dir.x * k, minY, dir.z * k);
  }

  /** The run line's floor (PROF_*): from the hips' ground point along the facing, each sample reachable from the last. */
  private buildProfile(): void {
    const fx = Math.sin(this.atYaw), fz = Math.cos(this.atYaw), fwd = this.hips.position.z;
    const ox = (this.profX = this.at.x + fx * fwd), oz = (this.profZ = this.at.z + fz * fwd);
    const P = this.prof, f = this.floorAt;
    if (!f) {
      P.fill(this.at.y);
      return;
    }
    // moving well off the way he faces (a turn, a strafe): no boot held where it stood (turning round at a stair's
    // top, a boot left on the top tread held the hips up as he ran down). (The line is still the floor along the
    // facing: filled level with the floor under him, a boot planted as the turn ended stood on the top tread with
    // half its sole over the nosing.)
    const along = this.moveDir.x * fx + this.moveDir.z * fz;
    if (along < PROF_ALIGN) this.plants[0].n = this.plants[1].n = this.nexts[0]!.n = this.nexts[1]!.n = NaN;
    // (turning, the line crosses a stair's nosings at a slant: a boot LEG_SPLAY to its side crossed them up to 0.2 m
    // from where the middle line did and its heel cut through the top tread's corner; the line then takes the highest
    // floor across both boots)
    const wide = along < PROF_WIDE ? PROF_SIDE : 0, sx = fz * wide, sz = -fx * wide;
    const at = (px: number, pz: number, hint: number) => (wide ? Math.max(f(px, pz, hint), f(px + sx, pz + sz, hint), f(px - sx, pz - sz, hint)) : f(px, pz, hint));
    // the floor under the hips as seen (the capsule stands on a stair's edge up to a riser below the tread under its
    // axis); a query from the feet alone missed the higher of two overlapping stair boxes there, and the whole
    // profile jumped a riser when the root stepped up
    const y0 = at(ox, oz, this.at.y + 0.6);
    // a drop deeper than a stair's riser is a ledge: the line carries on level with its edge (no boot is planned 5 m
    // down off the side of the stair or the wall walk's far edge; the hips sank into the stair as he turned on it)
    let y = (P[PROF_0] = y0);
    this.profSteps = false;
    for (let i = PROF_0 + 1; i < PROF_N; i++) {
      const d = PROF_FROM + i * PROF_STEP;
      const fy = at(ox + fx * d, oz + fz * d, y), was = y;
      y = P[i] = fy < y - PROF_DROP ? y : fy;
      if (d < 2.4 && Math.abs(y - was) > PROF_RISER) this.profSteps = true;
    }
    y = y0;
    for (let i = PROF_0 - 1; i >= 0; i--) {
      const d = PROF_FROM + i * PROF_STEP;
      const fy = at(ox + fx * d, oz + fz * d, y), was = y;
      y = P[i] = fy < y - PROF_DROP ? y : fy;
      if (d > -1 && Math.abs(y - was) > PROF_RISER) this.profSteps = true;
    }
  }

  /** The run line's floor `d` m ahead of the hips (held past the profile's ends). */
  private profAt(d: number): number {
    const i = Math.round((d - PROF_FROM) / PROF_STEP);
    return this.prof[Math.max(0, Math.min(PROF_N - 1, i))]!;
  }

  /** The run line's floor averaged over RAMP_HALF either side of the hips. */
  private rampAt(): number {
    const n = Math.round(RAMP_HALF / PROF_STEP);
    let sum = 0;
    for (let i = PROF_0 - n; i <= PROF_0 + n; i++) sum += this.prof[i]!;
    return sum / (2 * n + 1);
  }

  /** The run line's floor's slope around the hips (rise / run, + uphill), from its means over 1.2 m ahead and behind. */
  private slopeAt(): number {
    const n = Math.round(1.2 / PROF_STEP), g = Math.round(0.1 / PROF_STEP);
    let ahead = 0, behind = 0;
    for (let i = 0; i < n; i++) {
      ahead += this.prof[Math.min(PROF_N - 1, PROF_0 + g + i)]!;
      behind += this.prof[Math.max(0, PROF_0 - g - i)]!;
    }
    return (ahead - behind) / n / (1.2 + 2 * 0.1);
  }

  /** How far below the hip joint the highest floor under a swinging sole's middle `x` m ahead is (its heel and a riser just ahead included). */
  private clearAt(x: number): number {
    // (the heel with a margin: the profile is sampled every PROF_STEP, and a heel at a nosing must not cut its corner)
    return this.hipW - Math.max(this.profAt(x - SOLE_HALF - 0.035), this.profAt(x - SOLE_HALF / 2), this.profAt(x), this.profAt(Math.max(x, Math.min(x + SWING_LOOK, this.clearMax))));
  }

  /**
   * A footprint planned `a` m along the run line, moved so the whole sole stands on the tread under the ball of the
   * foot, TREAD_EDGE inside its edges (a heel across a riser moves on past it, a toe over a nosing back from it):
   * its place in `footA`, its floor in `footY`.
   */
  private snapFoot(a: number): void {
    const yb = this.profAt(a + BALL);
    this.footY = yb;
    this.footA = a;
    // (its ends TREAD_EDGE in from the edges here too: checked at the ends alone, a toe ended on a riser's line)
    const e = SOLE_HALF + TREAD_EDGE + this.treadMid;
    if (!(this.onTread(a, yb) && this.onTread(a - e, yb) && this.onTread(a + e, yb))) {
      // the tread under the ball of the foot; the one under the heel when that is a shorter move (a step down a
      // stair lands short of the nosing rather than reaching on past it)
      const ab = this.onTreadAt(a, a + BALL, yb);
      const yh = this.profAt(a - SOLE_HALF);
      const ah = Math.abs(yh - yb) >= 0.03 ? this.onTreadAt(a, a - SOLE_HALF, yh) : ab;
      if (Math.abs(ah - a) + 0.08 < Math.abs(ab - a)) {
        this.footA = ah;
        this.footY = yh;
      } else this.footA = ab;
    }
    // below a riser (a step up just ahead), at the back of its tread (UP_BACK m back on the ground before a stair):
    // the knee bends forward over the boot as the hips come on, and at the front of the tread it went into the next
    // riser (item #25 review)
    if (this.snapBack && this.profAt(this.footA + BALL + UP_AHEAD) - this.footY > 0.25) {
      const back = this.onTreadAt(-Infinity, this.footA, this.footY);
      this.footA = this.footA - back <= 0.5 ? back : this.footA - UP_BACK;
    }
  }

  private onTread(d: number, y: number): boolean {
    return Math.abs(this.profAt(d) - y) < 0.03;
  }

  /** The nearest place to `a` for a sole's middle on the tread (floor `y`) around `d`, TREAD_EDGE inside its edges. */
  private onTreadAt(a: number, d: number, y: number): number {
    let e0 = d, e1 = d;
    while (e0 > d - 0.8 && this.onTread(e0 - PROF_STEP, y)) e0 -= PROF_STEP;
    while (e1 < d + 0.8 && this.onTread(e1 + PROF_STEP, y)) e1 += PROF_STEP;
    // the last samples on the tread; its edges lie half a sample beyond them
    // (a tread between two risers: around its middle, not at its edges)
    const edge = TREAD_EDGE + (e0 > d - 0.8 && e1 < d + 0.8 ? this.treadMid : 0);
    const lo = e0 - PROF_STEP / 2 + SOLE_HALF + edge, hi = e1 + PROF_STEP / 2 - SOLE_HALF - edge;
    return lo <= hi ? Math.max(lo, Math.min(hi, a)) : (lo + hi) / 2;
  }

  /**
   * The footprint a swinging boot (leg `k`) lands on for stance `n`, planned `a` m along the run line now: kept while
   * the plan stays within PLAN_KEEP of where it was made (a plan near a riser flipped between the treads each frame
   * as the hips' pace wavered on the stair), made afresh when it moves further (a turn, a change of speed).
   */
  private planNext(k: number, n: number, a: number): void {
    const p = this.nexts[k]!, fx = Math.sin(this.atYaw), fz = Math.cos(this.atYaw);
    const rx = this.profX + fx * a, rz = this.profZ + fz * a;
    if (p.n === n && Math.hypot(rx - p.rx, rz - p.rz) < PLAN_KEEP) return;
    this.snapFoot(a);
    // planned past the run line's profile (the floor there not known yet): made again next frame
    p.n = a < PROF_TO - 0.6 ? n : NaN;
    p.rx = rx;
    p.rz = rz;
    p.x = this.profX + fx * this.footA;
    p.z = this.profZ + fz * this.footA;
    p.y = this.footY;
  }

  /** Plants a boot for stance `n` on the footprint planned `a` m along the run line (moved onto its tread). */
  private lockPlant(p: Plant, n: number, a: number, span: number): void {
    this.snapFoot(a);
    p.span = span;
    const fx = Math.sin(this.atYaw), fz = Math.cos(this.atYaw);
    p.n = n;
    p.x = this.profX + fx * this.footA;
    p.z = this.profZ + fz * this.footA;
    p.y = this.footY;
  }

  /** How far ahead of the hips (along the facing) a planted footprint is now. */
  private along(p: Plant): number {
    return (p.x - this.profX) * Math.sin(this.atYaw) + (p.z - this.profZ) * Math.cos(this.atYaw);
  }

  /**
   * No boot in the floor (weight `w`): the idle pose's soles sat 2-3 cm in it, and moving off, the boot still blending
   * out of that pose was lower than the one stepping (a step sound on the wrong boot). The run cycle's boots stand on
   * their floors already; this lifts the hips by what is left. Lifts only (a pose's raised boot stays raised).
   */
  private standOnFloor(w: number, max = STAND_MAX): void {
    if (w < 0.01) return;
    let deficit = 0;
    for (const kn of this.knees) {
      const m = kn.computeWorldMatrix(true);
      for (const z of SOLE_ENDS) {
        const p = Vector3.TransformCoordinatesFromFloatsToRef(0, SOLE.y, z, m, this.v);
        const floor = this.floorAt ? this.floorAt(p.x, p.z, this.at.y + 0.3) : this.at.y;
        // (a sunk boot, not a toe a hair past a riser's edge: going up a stair that read as half a metre deep and
        // lifted the whole hero by it)
        if (floor - p.y < max) deficit = Math.max(deficit, floor - p.y);
      }
    }
    if (deficit > 0) this.hips.position.y += deficit * w;
  }

  /** If the blade as posed has its tip under BLADE_CLEAR over the floor, tips it up (aimBlade's floor guard) along its own line. */
  private bladeOverFloor(): void {
    const w = this.j.wrR;
    w.computeWorldMatrix(true);
    const dir = Vector3.TransformNormalFromFloatsToRef(0, -1, 0, w.getWorldMatrix(), this.bladeDir).normalize();
    const H = w.absolutePosition, L = this.bladeLen, tx = H.x + dir.x * L, ty = H.y + dir.y * L, tz = H.z + dir.z * L;
    const floor = this.floorAt ? this.floorAt(tx, tz, H.y) : this.at.y;
    if (ty < floor + BLADE_CLEAR) this.aimBlade(dir, 1);
  }

  /** The roll's pose `f` frames in: the ball, opening into a low crouch, rising toward the stance; or a brace at a wall. */
  private rollTarget(T: PoseQuats, f: number): void {
    const P = POSE_QUATS, bf = this.rollBlockF;
    if (bf >= 0) {
      let up: number;
      if (this.rollDive) {
        // a low rush at the wall, coming up into the brace as he meets it
        blendPose(this.rollBack() ? P.rollBrace : P.rollDive, P.rollBrace, smooth01((f - bf + ROLL_MEET[0]) / ROLL_MEET[1]), T);
        up = bf - ROLL_MEET[0] + ROLL_MEET[1];
      } else {
        // stopped before it tips over its hands, it rolls back upright (the hands still taking the floor) and opens
        // into the brace; once over them it finishes the turn balled up first, over its back (rolling back over the
        // hands stood it on its head; opening upside down threw the legs up the wall)
        this.rollBall(T, this.blockedTurn(f));
        const open = this.rollBlockTurn < ROLL_UNWIND ? (f - bf) / ROLL_BUMP : (f - bf - ROLL_BUMP * 0.5) / (ROLL_BUMP * 0.7);
        blendPose(T, P.rollBrace, smooth01(open), T);
        up = bf + ROLL_BUMP * 1.2;
      }
      // then he rises over what is left of the roll, slowly (he stood up in one frame, then froze), his arms still
      // braced: easing into the idle stance's, its sword hand went into the wall he had just hit
      const rise = smooth01((f - up - 1) / Math.max(6, DODGE.frames - up - 1));
      if (rise > 0) {
        for (const jn of ROLL_ARMS) this.brace[jn].copyFrom(T[jn]);
        blendPose(T, P.idle, rise * 0.9, T);
        for (const jn of ROLL_ARMS) T[jn].copyFrom(this.brace[jn]);
      }
      return;
    }
    if (f < ROLL_OPEN) this.rollBall(T, rollTurn(f));
    // (opening over ROLL_OPEN_DUR frames as it comes up: in 2.5 it popped from the ball to the skid)
    else blendPose(this.rollBack() ? P.rollBallBack : P.rollBall, P.rollSkid, smooth01((f - ROLL_OPEN) / ROLL_OPEN_DUR), T);
    if (f > ROLL_RISE) blendPose(T, P.idle, smooth01((f - ROLL_RISE) / (DODGE.frames + 1 - ROLL_RISE)), T);
  }
  private readonly brace = { shR: new Quaternion(), elR: new Quaternion(), shL: new Quaternion(), elL: new Quaternion() };

  /**
   * The ball at `turn` (rad): the hands reach out for the floor while it tips over its front (a back roll: as it comes
   * over its head onto them) and wrap the shins again for the rest.
   */
  private rollBall(T: PoseQuats, turn: number): void {
    const P = POSE_QUATS, back = this.rollBack();
    copyPose(back ? P.rollBallBack : P.rollBall, T);
    const win = back ? ROLL_REACH_BACK : ROLL_REACH, r0 = win[0], r1 = win[1];
    // (a roll stopped by a wall reaches half as far: the wall is right there)
    const reach = smooth01((turn - r0) / 0.5) * (1 - smooth01((turn - r1) / 0.4)) * (this.rollBlockF >= 0 ? 0.55 : 1);
    if (reach > 0) for (const jn of ROLL_ARMS) Quaternion.SlerpToRef(T[jn], P.rollReach[jn], reach, T[jn]);
  }

  /** Whether this roll goes backward (the way he faces against the roll's direction). */
  private rollBack(): boolean {
    return this.rollDir.x * Math.sin(this.atYaw) + this.rollDir.z * Math.cos(this.atYaw) < -0.4;
  }

  /**
   * A stopped roll's turn (rad) `f` frames in: rolled back upright from short of ROLL_UNWIND, on round from past it. A
   * low rush at a wall only leans toward it, upright again as he meets it.
   */
  private blockedTurn(f: number): number {
    if (this.rollDive) {
      const fwd = this.rollDir.x * Math.sin(this.atYaw) + this.rollDir.z * Math.cos(this.atYaw) > 0.7;
      return ROLL_LEAN[fwd ? 0 : 1] * smooth01(f / ROLL_ENTER) * (1 - smooth01((f - this.rollBlockF + ROLL_MEET[0]) / ROLL_MEET[1]));
    }
    const e = smooth01((f - this.rollBlockF) / ROLL_BUMP), b = this.rollBlockTurn;
    return b < ROLL_UNWIND ? b * (1 - e) : b + (2 * Math.PI - b) * e;
  }

  /**
   * The roll `f` frames in: the body turns about a horizontal axis across the roll (world: a locked side roll is a
   * shoulder roll, a back roll turns backward) and about the ball's middle, and sits on the floor by its lowest point
   * (the back of the neck and shoulders, the back, seat, knees, soles: the chin is hard down, never the top of the
   * head); a bump unwinds the turn (or finishes it, past half). The sword stays in hand along the roll's axis and
   * swings round to trail back and up as it opens, clear of the floor.
   */
  private rollLayer(f: number, pos: Vector3, yaw: number, dt: number): void {
    const turn = this.rollBlockF >= 0 ? this.blockedTurn(f) : rollTurn(f);
    // the axis (up x direction: the top of the ball turns toward the roll) in the root's frame
    const c = Math.cos(yaw), sn = Math.sin(yaw), dx = this.rollDir.x * c - this.rollDir.z * sn, dz = this.rollDir.x * sn + this.rollDir.z * c;
    this.rollAxis.set(dz, 0, -dx);
    const hq = this.hips.rotationQuaternion!;
    ROLL_PIVOT.rotateByQuaternionToRef(hq, this.v);
    hq.multiplyInPlace(Quaternion.RotationAxisToRef(this.rollAxis, turn, this.q));
    ROLL_PIVOT.rotateByQuaternionToRef(hq, this.v2);
    this.hips.position.addInPlace(this.v).subtractInPlace(this.v2);
    // the ball over the capsule's axis, not ahead of it (it reached 0.3 m into a wall the capsule stopped at)
    const blocked = this.rollBlockF >= 0, tucked = smooth01(f / ROLL_GATHER);
    const ball = blocked ? (this.rollDive ? tucked : 1) * (1 - smooth01((f - Math.max(this.rollBlockF + ROLL_BUMP + 3, DODGE.dashFrames)) / 6)) : tucked * (1 - smooth01((f - ROLL_OPEN) / ROLL_OPEN_DUR));
    if (ball > 0) {
      this.hips.position.x -= (this.hips.position.x + this.v2.x) * ball;
      this.hips.position.z -= (this.hips.position.z + this.v2.z) * ball;
    }
    // (the coat tails fold with the ball itself: braced, they stuck out forward between his legs)
    this.rollTuck = !blocked ? ball : this.rollDive ? 0 : 1 - smooth01((f - this.rollBlockF) / ROLL_BUMP);
    // on the floor by the lowest point, through the ball and the crouch; the run cycle's legs take over as he rises
    const floorW = blocked ? 1 : 1 - smooth01((f - ROLL_RISE) / 3);
    this.root.position.copyFrom(pos);
    this.root.rotation.y = yaw;
    for (const n of this.rollChain) n.computeWorldMatrix(true);
    if (floorW > 0) {
      // (fixed lists, no allocation: this runs every frame of a roll)
      const steps = (this.rollSteps = this.rollGround(pos));
      let lift = -Infinity;
      for (const c of this.rollContacts) {
        const p = Vector3.TransformCoordinatesFromFloatsToRef(c.x, c.y, c.z, c.node.getWorldMatrix(), this.v);
        lift = Math.max(lift, this.rollFloorAt(p, pos, steps, blocked ? 0 : ball) - p.y);
      }
      this.hips.position.y += (lift + 0.02) * floorW;
      for (const n of this.rollChain) n.computeWorldMatrix(true);
    }
    // the sword stays in hand, held reverse along the forearm (item #25 review: put away for the ball it was gone a
    // third of a second and popped back): in the ball its blade lies along the roll's axis out from the sword hand's
    // side, trailing a little (it turns about its own length, never through the floor); opening, it swings round to
    // trail back and up out from the body, and does so to the roll's end (at a wall the stance's carry pointed it into
    // it; rising, it swung through that carry), where it eases into the carry (bladeHold)
    if (this.armMode !== "sword") return;
    const rx = this.rollDir.x, rz = this.rollDir.z, fx = Math.sin(yaw), fz = Math.cos(yaw), D = this.bladeDir;
    if (f < 1 || this.rollSide === 0) {
      // (a side roll's axis runs front to back: the blade along it points back, as it trails after; else out on
      // the sword hand's side)
      const along = rz * fx - rx * fz, h = this.hips.absolutePosition, wr = this.j.wrR.absolutePosition;
      this.rollSide = Math.abs(along) > 0.7 ? (along > 0 ? -1 : 1) : (wr.x - h.x) * rz - (wr.z - h.z) * rx >= 0 ? 1 : -1;
    }
    const side = this.rollSide * Math.cos(ROLL_BLADE_TRAIL), trail = Math.sin(ROLL_BLADE_TRAIL);
    D.set(rz * side - rx * trail, 0, -rx * side - rz * trail);
    // (the blade starts round a little before the body opens, and takes longer: in step with it, it swung 46 degrees in a frame)
    const open = this.rollDive ? 1 : blocked ? smooth01((f - this.rollBlockF) / ROLL_BUMP) : smooth01((f - ROLL_OPEN + 2.5) / (ROLL_OPEN_DUR + 3.5));
    if (open > 0) {
      const bx = ROLL_BLADE[0], by = ROLL_BLADE[1], bz = ROLL_BLADE[2];
      D.scaleInPlace(1 - open).addInPlaceFromFloats((bx * fz + bz * fx) * open, by * open, (-bx * fx + bz * fz) * open);
    }
    D.normalize();
    // (from where the blade was drawn last, at most ROLL_BLADE_RATE: coming out of the stance's carry it swung up to 140
    // degrees in the roll's first frame. The hand drops to the floor in the tuck: the blade comes up level with it
    // first, then round)
    const last = this.v.copyFrom(this.tipWorld).subtractInPlace(this.baseWorld).normalize(), y0 = last.y, least = this.bladeMinY(last);
    this.liftDir(last, least);
    this.liftDir(D, least);
    const off = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(last, D))));
    let most = ROLL_BLADE_RATE * dt;
    // (a wall within a step or two: it is out of the way by the time he meets it)
    if (this.rollDive) most = Math.max(most, (off * dt * 60) / Math.max(dt * 60, this.rollBlockF - 1 - f));
    most = Math.max(0, most - Math.abs(Math.asin(last.y) - Math.asin(y0)));
    if (off > most) {
      const so = Math.sin(off);
      if (so > 0.05) D.scaleInPlace(Math.sin(most) / so).addInPlace(last.scaleInPlace(Math.sin(off - most) / so)).normalize();
      // (straight across, it swings round level)
      else D.set(last.x * Math.cos(most) + last.z * Math.sin(most), last.y, last.z * Math.cos(most) - last.x * Math.sin(most)).normalize();
    }
    this.aimBlade(D, 1);
    this.bladeHold.copyFrom(D);
    this.bladeHoldW = 1;
  }

  /**
   * Debug (npm run step-log, tests/run-cycle-feet.test.ts): each boot sole's lowest point (its heel, middle or toe:
   * a planted boot rocks on its heel or toe) in world space, right then left, as last drawn.
   */
  boots(): [Vector3, Vector3] {
    const low = (s: Vector3[]) => s.reduce((a, b) => (b.y < a.y ? b : a));
    const [r, l] = this.soles();
    return [low(r), low(l)];
  }

  /** Debug (tests/hero-locomotion.test.ts): whether each leg (right, left) is in its stance this frame. */
  stance(): [boolean, boolean] {
    return [this.stanceDbg[0], this.stanceDbg[1]];
  }

  /** Debug (tests/hero-locomotion.test.ts): the run cycle's weight on the legs (1 = the legs are all the cycle's). */
  legWeight(): number {
    return this.runLegs;
  }
  private readonly stanceDbg: [boolean, boolean] = [false, false];

  /** Debug (tests/run-cycle-feet.test.ts): each boot's heel, sole middle and toe in world space, right then left. */
  soles(): [Vector3[], Vector3[]] {
    const at = (kn: TransformNode) => {
      const m = kn.computeWorldMatrix(true);
      return [SOLE.heel, SOLE.mid, SOLE.toe].map((z) => Vector3.TransformCoordinates(new Vector3(0, SOLE.y, z), m));
    };
    return [at(this.j.knR), at(this.j.knL)];
  }

  /**
   * The coat tails: cloth hanging from the waist, lifted a little by speed, each pushed back by its own leg as it
   * swings behind (never forward by it) and trailing after it on a damped spring (item #25 round 3: turned
   * rigidly with the legs they stood out level behind him, planks across the trailing blade). Capped well below
   * horizontal: past ~60 degrees the open coat pointed at the camera and its inside caught the full rim light.
   */
  private coat(dt: number, t: number, speed: number, airborne: boolean, acting: boolean): void {
    const flutter = Math.min(1, speed / 10) + (acting ? 0.25 : 0), h = Math.min(dt, 0.05);
    let hang = 0.06 + flutter * 0.1 + (airborne ? 0.3 : 0);
    // gliding: the tails stream straight back and ripple (the body is tipped, so this reads as a spread cape)
    if (this.glideK > 0.01) hang = lerp(hang, 1.25 + Math.sin(t * 14) * 0.08, this.glideK);
    this.tail(this.tails.R, this.tailSwing.R, this.j.hipR, this.j.knR, h, hang, t * 9, flutter);
    this.tail(this.tails.L, this.tailSwing.L, this.j.hipL, this.j.knL, h, hang, t * 9 + 1.7, flutter);
    // rolling, the tails fold in under the thighs (flared out by the run, they stood straight up in the air when he
    // was upside down, a pair of legs in the wrong place, and out of a side roll like paddles)
    if (this.rollTuck > 0) {
      this.tails.R.rotation.x = lerp(this.tails.R.rotation.x, ROLL_TAILS, this.rollTuck);
      this.tails.L.rotation.x = lerp(this.tails.L.rotation.x, ROLL_TAILS, this.rollTuck);
    }
  }

  /**
   * The floor along the roll's line through `pos` (item #25 round 3: seated on the sim's height, which climbs a riser in
   * two jumps, and by the floor under his middle only, the ball popped up the stair and cut into the next step).
   * Returns whether it has steps: then rollLine is the line over their edges, which a ball rolls up or down on: the
   * highest floor within half a tread, averaged over a tread.
   */
  private rollGround(pos: Vector3): boolean {
    const f = this.floorAt, P = this.rollFloor, H = this.rollHigh, L = this.rollLine, mid = ROLL_SEATS;
    if (!f) return false;
    let steps = false;
    P[mid] = f(pos.x, pos.z, pos.y + ROLL_SEAT_STEP);
    if (Math.abs(P[mid]! - pos.y) > ROLL_SEAT_STEP) P[mid] = pos.y; // (in the air)
    for (let s = -1; s <= 1; s += 2) {
      for (let i = 1; i <= mid; i++) {
        const y = P[mid + s * (i - 1)]!, d = s * i * ROLL_SEAT_D;
        const g = f(pos.x + this.rollDir.x * d, pos.z + this.rollDir.z * d, y + ROLL_SEAT_STEP), up = Math.abs(g - y);
        // (a wall or a ledge's drop is no step: the floor goes on level there)
        P[mid + s * i] = up <= ROLL_SEAT_STEP ? g : y;
        if (up > ROLL_SEAT_RISER && up <= ROLL_SEAT_STEP) steps = true;
      }
    }
    if (!steps) return false;
    const n = P.length, h = ROLL_SEAT_HALF;
    for (let i = 0; i < n; i++) {
      let y = -Infinity;
      for (let j = Math.max(0, i - h); j <= Math.min(n - 1, i + h); j++) y = Math.max(y, P[j]!);
      H[i] = y;
    }
    for (let i = 0; i < n; i++) {
      let y = 0;
      for (let j = -h; j <= h; j++) y += H[Math.max(0, Math.min(n - 1, i + j))]! * (Math.abs(j) === h ? 0.5 : 1);
      L[i] = y / (2 * h);
    }
    return true;
  }

  /**
   * Coming up out of a roll on steps: his boots taking their treads and the sim's own steps up move the drawn hips
   * gradually, not 0.35 m in a frame.
   */
  private rollSettle(dt: number, pos: Vector3, rf: number, free: boolean): void {
    const y = pos.y + this.hips.position.y, was = this.rollHipY;
    if (rf >= 0 && !this.rollSteps) this.rollHipY = NaN;
    else if (rf >= 0 && rf < DODGE.dashFrames) this.rollHipY = y;
    else if (!Number.isNaN(was)) {
      const to = Math.max(was - ROLL_SETTLE[1] * dt * 60, Math.min(was + ROLL_SETTLE[0] * dt * 60, y));
      if (!free || Math.abs(y - was) > 1 || (rf < 0 && to === y)) this.rollHipY = NaN;
      else {
        this.hips.position.y += to - y;
        this.rollHipY = to;
      }
    }
  }

  /** The floor a point of the rolling body rests on: the line over the steps (rollGround) as far as he is balled up, from its height under him; or the ground under it. */
  private rollFloorAt(p: Vector3, pos: Vector3, steps: boolean, ball: number): number {
    if (steps) {
      const L = this.rollLine, u = ((p.x - pos.x) * this.rollDir.x + (p.z - pos.z) * this.rollDir.z) / ROLL_SEAT_D + ROLL_SEATS;
      const i = Math.max(0, Math.min(L.length - 2, Math.floor(u))), k = Math.max(0, Math.min(1, u - i));
      const mid = L[ROLL_SEATS]!;
      return mid + (L[i]! + (L[i + 1]! - L[i]!) * k - mid) * ball;
    }
    const y = this.floorAt ? this.floorAt(p.x, p.z, pos.y + ROLL_SEAT_STEP) : pos.y;
    return Math.abs(y - pos.y) <= ROLL_SEAT_STEP ? y : pos.y;
  }

  /** One coat tail (coat): the knee and the ankle behind the waist (the hips' frame) lift the panel they meet, the ankle only over its hem. */
  private tail(node: TransformNode, s: { x: number; v: number }, hip: TransformNode, kn: TransformNode, h: number, hang: number, phase: number, flutter: number): void {
    this.v.set(0, -0.46, 0).rotateByQuaternionToRef(hip.rotationQuaternion!, this.v);
    this.v2.set(0, -0.44, 0).rotateByQuaternionToRef(kn.rotationQuaternion!, this.v2).rotateByQuaternionToRef(hip.rotationQuaternion!, this.v2).addInPlace(this.v);
    const over = Math.max(0, Math.min(1, (0.95 - Math.hypot(this.v2.y - 0.07, this.v2.z)) / 0.2));
    const lift = Math.min(TAIL_MAX, Math.max(tailOver(this.v), lerp(hang, tailOver(this.v2), over)));
    const want = Math.max(hang, lift) + Math.sin(phase) * 0.12 * (0.2 + flutter);
    s.v += ((want - s.x) * TAIL_K - s.v * TAIL_DAMP) * h;
    s.x += s.v * h;
    node.rotation.x = s.x;
  }

  /** Two-handed grip: the left arm reaches for the hilt just below the right fist. */
  private gripLayer(grip: number, bladeOut: boolean, reach: number): void {
    if (grip < 0.01 || !bladeOut) return;
    const J = this.j;
    for (const n of this.gripChain) n.computeWorldMatrix(true);
    // pommel side of the grip = the hand's +y (the scythe: further up its shaft)
    const hm = J.wrR.getWorldMatrix();
    Vector3.TransformNormalFromFloatsToRef(0, 1, 0, hm, this.v);
    this.v.scaleInPlace(reach).addInPlace(J.wrR.absolutePosition);
    this.v.subtractInPlace(J.shL.absolutePosition);
    J.torso.getWorldMatrix().invertToRef(this.mInv);
    Vector3.TransformNormalToRef(this.v, this.mInv, this.v2);
    aimQuatToRef([this.v2.x, this.v2.y, this.v2.z], 0, undefined, this.q);
    Quaternion.SlerpToRef(J.shL.rotationQuaternion!, this.q, grip, J.shL.rotationQuaternion!);
    Quaternion.SlerpToRef(J.elL.rotationQuaternion!, this.q2.set(0, 0, 0, 1), grip, J.elL.rotationQuaternion!);
  }

  /**
   * Guns out (round 9: a hold per gun), weight `k` over the pose. The upper body takes the gun's stance (the standing
   * one: the idle torso turned by the hold) whatever the legs do, so the guns are where the sim fires them from
   * (combat/guns.ts GUN_BARRELS were measured on this stance; playtest 2 #14). Twin pistols: both arms straight
   * along the aim, spread a little so both read from behind, the firing one kicking up. The two-handed
   * guns turn the torso side-on (a rifle stance) and solve both arms: the right hand at the grip
   * (shotgun stock and rocket tube to the shoulder, the spread burst at the chest), the barrel along
   * the aim, the left hand on the gun's support point (pump, front grip); a shot kicks the grip back
   * and the muzzle up.
   */
  private gunLayer(aim: Vec3, k: number, gun: GunId): void {
    const J = this.j;
    const hold = gun === "pistols" ? null : GUN_HOLD[gun];
    const kick = this.kickGun === gun ? this.kick * this.kick : 0;
    eulerQuatToRef((hold?.pitch ?? -6) + kick * (hold?.kickBack ?? -2), hold?.yaw ?? 0, 0, this.q);
    POSE_QUATS.idle.torso.multiplyToRef(this.q, this.q2);
    Quaternion.SlerpToRef(J.torso.rotationQuaternion!, this.q2, k, J.torso.rotationQuaternion!);
    for (const n of this.gripChain) n.computeWorldMatrix(true);
    const A = this.aimW.set(aim.x, aim.y, aim.z).normalize();
    const U = this.upW.set(0, 1, 0);
    const R = Vector3.TransformNormalFromFloatsToRef(1, 0, 0, J.torso.getWorldMatrix(), this.rightW).normalize();
    if (!hold) {
      for (const side of SIDES) {
        const sh = side === "R" ? J.shR : J.shL, el = side === "R" ? J.elR : J.elL;
        const up = this.kickSide === side ? kick * 0.35 : 0;
        this.ikD.copyFrom(A).addInPlace(this.ikT.copyFrom(R).scaleInPlace(side === "R" ? 0.06 : -0.06));
        this.ikD.y += 0.04 + up;
        this.orient(sh, this.ikD, U, k);
        Quaternion.SlerpToRef(el.rotationQuaternion!, this.q2.set(0, 0, 0, 1), k, el.rotationQuaternion!);
        el.computeWorldMatrix(true);
      }
      Quaternion.SlerpToRef(J.wrR.rotationQuaternion!, this.q2.set(0, 0, 0, 1), k, J.wrR.rotationQuaternion!);
      return;
    }
    // right hand at the grip, relative to the right shoulder; the recoil shoves it back along the aim
    const g = this.ikG.copyFrom(J.shR.absolutePosition);
    g.addInPlace(this.ikT.copyFrom(A).scaleInPlace(hold.fwd - kick * hold.kick));
    g.y += hold.up;
    g.addInPlace(this.ikT.copyFrom(R).scaleInPlace(hold.right));
    // elbow out and down (a shouldered gun), never through the body
    this.ikPole.copyFrom(R).scaleInPlace(0.8).addInPlaceFromFloats(0, -1, 0).subtractInPlace(this.ikT.copyFrom(A).scaleInPlace(0.3));
    this.twoBone(J.shR, J.elR, J.wrR, g, this.ikPole, k);
    // barrel along the aim, climbing with the recoil
    this.ikD.copyFrom(A);
    this.ikD.y += kick * hold.kickUp;
    this.orient(J.wrR, this.ikD, U, k);
    // left hand on the support point, elbow hanging under the gun
    const sup = this.gear.support[gun as Exclude<GunId, "pistols">];
    sup.computeWorldMatrix(true);
    this.ikPole.copyFrom(R).scaleInPlace(-0.5).addInPlaceFromFloats(0, -1, 0);
    this.twoBone(J.shL, J.elL, this.handL, sup.absolutePosition, this.ikPole, k);
  }

  /**
   * Field (round 11): both hands on the lip of the ledge the hero hangs from. The wall face is 0.45 m in
   * front of the feet (sim: RADIUS + 0.05); the fists sit just over it on the top, shoulder width apart; while
   * shimmying the lead hand reaches along the edge and the other one follows, hand over hand.
   */
  private ledgeHands(l: NonNullable<HeroAct["ledge"]>, pos: Vector3): void {
    const rx = -l.nz, rz = l.nx; // the hero's right (he faces -n)
    const fx = pos.x - l.nx * 0.5, fz = pos.z - l.nz * 0.5; // just over the face, on the top
    const cyc = l.dir !== 0 ? Math.sin((l.dist / 0.3) * Math.PI) : 0; // -1..1 over each 0.6 m
    for (const side of [1, -1] as const) {
      // lateral offset: shoulder width, the lead hand ahead in the shimmy direction on its reach
      const lead = l.dir !== 0 && side === l.dir;
      const u = side * 0.26 + (l.dir !== 0 ? l.dir * (lead ? Math.max(0, cyc) : -Math.max(0, -cyc)) * 0.22 : 0);
      const g = this.ikG.set(fx + rx * u, l.top + 0.05, fz + rz * u);
      // elbows out to the sides and back from the wall
      this.ikPole.set(rx * side * 0.9 + l.nx * 0.5, -0.4, rz * side * 0.9 + l.nz * 0.5);
      if (side === 1) this.twoBone(this.j.shR, this.j.elR, this.j.wrR, g, this.ikPole, 1);
      else this.twoBone(this.j.shL, this.j.elL, this.handL, g, this.ikPole, 1);
    }
  }

  /**
   * Two-bone arm IK (world space): turns `sh` and bends `el` (fold toward the shoulder's local +z,
   * the rig's convention) so `hand` reaches `target`, the elbow bending toward `pole`; weight `k`.
   */
  private twoBone(sh: TransformNode, el: TransformNode, hand: TransformNode, target: Vector3, pole: Vector3, k: number): void {
    sh.computeWorldMatrix(true);
    const S = this.ikS.copyFrom(sh.absolutePosition);
    const l1 = Math.abs(el.position.y), l2 = Math.abs(hand.position.y);
    const n = this.ikN.copyFrom(target).subtractInPlace(S);
    const len = n.length();
    if (len < 1e-4) return;
    n.scaleInPlace(1 / len);
    const d = Math.min(Math.max(len, Math.abs(l1 - l2) + 0.02), l1 + l2 - 0.002);
    const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    // bend plane: the pole made perpendicular to the reach line
    const p = this.ikP.copyFrom(pole).subtractInPlace(this.ikT.copyFrom(n).scaleInPlace(Vector3.Dot(pole, n)));
    if (p.lengthSquared() < 1e-6) p.set(0, -1, 0);
    p.normalize();
    const u = this.ikU.copyFrom(n).scaleInPlace(cosA).addInPlace(this.ikT.copyFrom(p).scaleInPlace(sinA));
    // forearm: from the elbow to the (reachable) target
    const f = this.ikF.copyFrom(n).scaleInPlace(d).subtractInPlace(this.ikT.copyFrom(u).scaleInPlace(l1)).normalize();
    this.orient(sh, u, f, k);
    const bend = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(u, f))));
    Quaternion.SlerpToRef(el.rotationQuaternion!, eulerQuatToRef(-bend / DEG, 0, 0, this.q2), k, el.rotationQuaternion!);
    el.computeWorldMatrix(true);
    hand.computeWorldMatrix(true);
  }

  /**
   * Turns joint `node` so its local -y points along `down` and its local +z toward `up` (world space;
   * `up` need not be perpendicular), blended by `k` over its current rotation.
   */
  private orient(node: TransformNode, down: Vector3, up: Vector3, k: number): void {
    (node.parent as TransformNode).getWorldMatrix().getRotationMatrixToRef(this.mP);
    this.mP.transposeToRef(this.mPt);
    const y = this.ay.copyFrom(down).normalize().negateInPlace();
    const z = this.az.copyFrom(up).subtractInPlace(this.ikT.copyFrom(y).scaleInPlace(Vector3.Dot(up, y)));
    if (z.lengthSquared() < 1e-6) z.set(y.y, -y.x, 0);
    z.normalize();
    Vector3.CrossToRef(y, z, this.ax);
    Matrix.FromXYZAxesToRef(this.ax, y, z, this.mD);
    this.mD.multiplyToRef(this.mPt, this.mL);
    Quaternion.FromRotationMatrixToRef(this.mL, this.q);
    Quaternion.SlerpToRef(node.rotationQuaternion!, this.q, k, node.rotationQuaternion!);
    node.computeWorldMatrix(true);
  }

  /** The rocket tube's back end in world space (the launch's backblast). */
  breech(out: Vector3): Vector3 {
    return this.gear.breechWorld(out);
  }

  /**
   * A shot fired (view feedback, before this frame's update): the guns come up at once and the gun kicks back and up
   * from the next frame; `side` is the pistol that fired (the sim's hand).
   */
  recoil(gun: GunId, side: "R" | "L" = "R"): void {
    this.kickGun = gun;
    this.kickSide = side;
    this.kickPending = true;
    this.firedNow = true;
  }

  /** Muzzle of the current gun in world space (pistols: the hand that fired; the rest: one two-handed muzzle). */
  muzzle(gun: GunId, side: "R" | "L", out: Vector3): Vector3 {
    return this.gear.muzzleWorld(gun, side, out);
  }

  /** Centre of one fist in world space (the snare tether leaves the left hand). */
  hand(side: "R" | "L", out: Vector3): Vector3 {
    const a = this.gear.fistBase[side], b = this.gear.fistTip[side];
    a.computeWorldMatrix(true);
    b.computeWorldMatrix(true);
    return Vector3.LerpToRef(a.absolutePosition, b.absolutePosition, 0.5, out);
  }

  private inWindow(m: MoveDef, f: number): boolean {
    for (const h of m.hits) if (f >= h.from - 1 && f < h.to + 1) return true;
    return false;
  }

  /**
   * Blade trail. The track is re-sampled at earlier move frames (every quarter frame) and the arm
   * chain is posed for each sample, so the ribbon follows the exact arc the blade swept even at
   * low frame rates and in paused debug previews. Root motion comes from `rootAt`, so a dash
   * leaves its streak in world space.
   */
  private updateTrail(act: HeroAct, yaw: number, rootAt: RootHistory): void {
    const m = act.move;
    if (m && act.landF < 0 && trackFor(m)?.trailFrom === "whip") return; // the whip's trail follows its lash (whipTrail)
    const tr0 = m && act.landF < 0 ? trackFor(m) : undefined;
    // a blade trail needs the sword in hand, a scythe trail the scythe; fists (and arm bands) always leave theirs
    const from = tr0?.trailFrom;
    const fist = from === "fistR" || from === "armR" ? "R" : from === "fistL" || from === "armL" ? "L" : null;
    const arm = from === "armR" || from === "armL";
    const scythe = from === "scythe";
    const tr = fist || (scythe ? this.scytheShown : act.bladeOut && act.weapon === "blade" && !act.gunsOut) ? tr0 : undefined;
    const wins = m && tr?.trail ? trailWindows(m) : [];
    let win: [number, number] | undefined;
    for (const w of wins) if (act.f >= w[0]) win = w;
    if (!m || !win) {
      this.trail.end(0);
      return;
    }
    const [a, b] = win;
    const end = b + TRAIL_FOLLOW;
    const head = Math.min(act.f, end);
    const fade = act.f <= end ? 1 : 1 - (act.f - end) / TRAIL_FADE;
    if (fade <= 0) {
      this.trail.end(0);
      return;
    }
    const hist = TRAIL_HIST[m.id] ?? 4.5;
    const tail = Math.max(a, head - hist);
    const n = Math.min(TRAIL_MAX, Math.floor((head - tail) / TRAIL_STEP) + 1);
    const P = this.tmpPose, J = this.j;
    const joints = fist === "L" ? ARM_CHAIN_L : ARM_CHAIN;
    const chain = arm ? (fist === "L" ? this.chainArmL : this.chainArmR) : fist === "L" ? this.chainL : fist === "R" ? this.chainR : scythe ? this.chainScythe : this.chain;
    const base = fist ? (arm ? this.armBase : this.gear.fistBase)[fist] : scythe ? this.gear.scythe.base : this.bladeBase;
    const tip = fist ? (arm ? this.armTip : this.gear.fistTip)[fist] : scythe ? this.gear.scythe.tip : this.bladeTip;
    this.trail.begin();
    for (let i = 0; i < n; i++) {
      const sf = head - i * TRAIL_STEP;
      sampleMove(m, sf, P, joints); // only the chain's joints: the rest of the pose is not used here
      for (const jn of joints) J[jn].rotationQuaternion!.copyFrom(P[jn]);
      this.applyScalars(P, 0);
      rootAt(act.f - sf, this.root.position);
      this.root.rotation.y = yaw;
      computeTips(chain);
      this.trail.push(base.absolutePosition, tip.absolutePosition);
    }
    // fists leave a thinner, dimmer streak than the blade (an arm band is as bright as a blade)
    this.trail.end(fist && !arm ? fade * 0.75 : fade);
  }
}

/**
 * World matrices of a chain's last two nodes (base and tip). computeWorldMatrix(true) recomputes every
 * ancestor first, so forcing each chain node in turn redid the whole chain per node (~55 matrices per trail
 * sample); forcing just the two ends computes the same values with ~20 (perf PERF-008).
 */
/** Any heavy hit window in the move (heavy strings, finishers, charge moves): its trail burns brighter. */
function heavyMove(m: MoveDef): boolean {
  for (const h of m.hits) if (h.heavy) return true;
  return false;
}

function computeTips(chain: readonly TransformNode[]): void {
  chain[chain.length - 2]!.computeWorldMatrix(true);
  chain[chain.length - 1]!.computeWorldMatrix(true);
}

const ARM_CHAIN = ["torso", "shR", "elR", "wrR"] as const;
const ARM_CHAIN_L = ["torso", "shL", "elL"] as const;
const LEGS = ["hipR", "knR", "hipL", "knL"] as const;
const FLIP_TIME = 0.36; // s for the air-jump somersault
