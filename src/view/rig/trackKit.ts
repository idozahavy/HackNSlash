import type { PoseDef, PoseName, V3 } from "./poses";

/**
 * Shared vocabulary for pose tracks (blade moves in moveAnims.ts, the arsenal in arsenalAnims.ts).
 * A key's `p` is a position in the move's anchor space: 0..1 windup, 1..2 first active window,
 * 2..3 the gap or recovery, and so on (see moveAnims.ts). Arm directions are in hero space (hips frame).
 */

export type EaseName = "lin" | "in" | "out" | "inout" | "snap";
export const EASE: Record<EaseName, (t: number) => number> = {
  lin: (t) => t,
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) * (1 - t),
  inout: (t) => t * t * (3 - 2 * t),
  snap: (t) => 1 - Math.pow(1 - t, 1.7),
};

export type Feet = { R: [number, number]; L: [number, number] };
export type KeyDef = PoseDef & {
  p: number;
  /** Easing of the segment that ends at this key. Default: lin inside active windows, inout elsewhere. */
  ease?: EaseName;
  /** Plant the feet at these [x, z] ground spots (root frame); legs solved by IK. */
  feet?: Feet;
  /** Start from a locomotion pose (end keys: the move settles into it, so the blend-out is seamless). */
  loco?: PoseName;
};

export interface StabDef {
  /** Anchor segment the stabs fill (1 = first active window). */
  seg: number;
  chamber: KeyDef;
  extend: KeyDef;
  /** Aim offsets [x, y] per stab, cycled (a star pattern). */
  star: Array<[number, number]>;
  /** Every other stab uses this pose instead (a left-right rush); defaults to `extend`. */
  extendAlt?: KeyDef;
}

export interface TrackDef {
  keys: KeyDef[];
  /** Time curve of active segments (default snap). Multi-hit spins use lin for an even rate. */
  activeEase?: EaseName;
  /** Trail during active windows (default true). */
  trail?: boolean;
  /**
   * What leaves the trail: the blade (default), a fist (gauntlets: a short bright band across the knuckles), an
   * arm (round 9 heavies: a wide band from mid-forearm to just past the fist, so a haymaker or a lariat
   * sweeps a real smear instead of a thread), and which arm; the whip's lash tip; or the scythe's crescent.
   */
  trailFrom?: "blade" | "fistR" | "fistL" | "armR" | "armL" | "whip" | "scythe";
  stabs?: StabDef;
}

const DEG = Math.PI / 180;
/** Horizontal direction at `deg` (0 = forward, + = right) with height `y`. */
export const A = (deg: number, y = 0): V3 => [Math.sin(deg * DEG), y, Math.cos(deg * DEG)];

// Stances: [x, z] of each foot on the ground, root frame (right foot R, left foot L).
export const STANCE = {
  square: { R: [0.17, 0.02], L: [-0.17, 0.0] },
  wide: { R: [0.3, -0.34], L: [-0.24, 0.38] }, // left foot forward
  wideR: { R: [0.26, 0.38], L: [-0.3, -0.32] }, // right foot forward
  lunge: { R: [0.22, -0.72], L: [-0.2, 0.62] },
  lungeR: { R: [0.2, 0.66], L: [-0.22, -0.7] },
  low: { R: [0.4, 0.05], L: [-0.4, 0.05] },
  boxer: { R: [0.26, -0.28], L: [-0.2, 0.26] },
} satisfies Record<string, Feet>;

// Airborne legs (hips frame)
export const TUCK: PoseDef = { hipR: { d: [0.12, -0.5, 0.85] }, knR: [110], hipL: { d: [-0.12, -0.85, 0.45] }, knL: [95] };
export const TUCK_HIGH: PoseDef = { hipR: { d: [0.14, -0.2, 1] }, knR: [140], hipL: { d: [-0.14, -0.3, 1] }, knL: [140] };
export const TRAIL_LEGS: PoseDef = { hipR: { d: [0.12, -0.9, -0.35] }, knR: [70], hipL: { d: [-0.12, -0.75, 0.55] }, knL: [100] };

export const IDLE_ARMS = { shL: { d: [-0.3, -0.9, 0.35] as V3 }, elL: [-35] as [number] };
