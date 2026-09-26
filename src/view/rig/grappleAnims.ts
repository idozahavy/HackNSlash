import type { V3 } from "./poses";
import { STANCE, TUCK, TUCK_HIGH, type KeyDef, type TrackDef } from "./trackKit";

/**
 * Hero pose tracks for the round-9 grapple (combat/moves/grapple.ts). Same rules as moveAnims.ts: `p` is a
 * position in the move's anchor space cut from its frame data (hit windows, else the release frame), arms in
 * hero space. The victim's pose while held is not here: the view aims its body from the carry path
 * (view/heavyFx.ts), so the hands only have to stay on it.
 *
 * Anchor layouts (frames):
 * - giantSwing [0, 12, 21, 22, 31, 32, 41, 42, 51, 52, 61, 86]: lean back and pull, spin (the sim turns the
 *   whole hero, so the pose holds), release at 68 (p 10.28) with the arms flung out along the throw
 * - skyToss [0, 15, 18, 42]: dip under it, drive it straight up onto the toes, arms held high
 * - bowling [0, 17, 20, 46]: swing it back low, step into a deep lunge, underhand release, follow through
 * - groundSlam [0, 20, 23, 40, 43, 60, 63, 82, 85, 98]: overhead, slam right, overhead, slam left, ...
 * - shield [0, 45, 67.5, 150]: lifted chest high in front, both arms braced, held
 * - piledriver [0, 0, 2, 100]: an air move that ends on landing (the plunge landing pose takes over there)
 */

// both hands on the victim in front (the Hold's grip, arsenalAnims.ts)
const GRIP: KeyDef = {
  p: 0, torso: [6, 0, 0], shR: { d: [0.22, -0.3, 0.92] }, elR: [-40], shL: { d: [-0.22, -0.3, 0.92] }, elL: [-40], crouch: 0.2, feet: STANCE.wide,
};
const k = (p: number, extra: Partial<KeyDef>): KeyDef => ({ ...GRIP, ...extra, p });
/** Both arms along one direction (the right one mirrored in x for the left). */
const arms = (d: V3, el = -8): Partial<KeyDef> => ({ shR: { d: [d[0] + 0.12, d[1], d[2]] }, elR: [el], shL: { d: [d[0] - 0.12, d[1], d[2]] }, elL: [el] });

const giantSwing: TrackDef = {
  // lean far back against the pull, arms locked straight out at the body, feet wide and low; the spin itself is
  // the sim's facing, so the pose only has to hold the strain (and fling it out at the end)
  trail: false,
  activeEase: "lin",
  keys: [
    k(0, {}),
    k(1, { ...arms([0, -0.28, 1], -4), torso: [-22, 0, -6], crouch: 0.34, fwd: -0.12, feet: STANCE.low }),
    k(5.5, { ...arms([0, -0.24, 1], -2), torso: [-26, 0, -8], crouch: 0.38, fwd: -0.14, feet: STANCE.low }),
    k(10, { ...arms([0, -0.26, 1], -2), torso: [-26, 0, -8], crouch: 0.38, fwd: -0.14, feet: STANCE.low }),
    k(10.28, { ...arms([0, 0.25, 1], 0), torso: [18, -30, 0], crouch: 0.3, fwd: 0.12, feet: STANCE.lunge }),
    k(10.55, { ease: "out", ...arms([0.1, 0.3, 0.95], 0), torso: [24, -38, 0], crouch: 0.34, fwd: 0.14, feet: STANCE.lunge }),
    k(10.85, { ...arms([0.2, -0.5, 0.6], -30), torso: [12, -20, 0], crouch: 0.24, fwd: 0.04, feet: STANCE.wide }),
    { p: 11, loco: "idle" },
  ],
};

const skyToss: TrackDef = {
  trail: false,
  keys: [
    k(0, {}),
    k(0.4, { ...arms([0, -0.85, 0.5], -60), torso: [26, 0, 0], crouch: 0.5, feet: STANCE.square }),
    k(0.7, { ...arms([0, -0.2, 0.9], -50), torso: [6, 0, 0], crouch: 0.3, feet: STANCE.square }),
    k(1, { ...arms([0, 1, 0.12], -6), torso: [-16, 0, 0], crouch: -0.12, feet: STANCE.square }),
    k(2, { ...arms([0, 1, 0.08], -2), torso: [-18, 0, 0], crouch: -0.1, feet: STANCE.square }),
    k(2.4, { ...arms([0, 0.8, 0.3], -20), torso: [-10, 0, 0], crouch: 0.02, feet: STANCE.square }),
    k(2.8, { shR: { d: [0.35, -0.5, 0.6] }, elR: [-60], shL: { d: [-0.35, -0.5, 0.6] }, elL: [-60], torso: [4, 0, 0], crouch: 0.14, feet: STANCE.wide }),
    { p: 3, loco: "idle" },
  ],
};

const bowling: TrackDef = {
  trail: false,
  keys: [
    k(0, {}),
    k(0.6, { shR: { d: [0.4, -0.55, -0.72] }, elR: [-10], shL: { d: [0.15, -0.6, -0.6] }, elL: [-30], torso: [30, 48, 0], crouch: 0.42, feet: STANCE.wide }),
    k(0.8, { shR: { d: [0.42, -0.6, -0.68] }, elR: [-8], shL: { d: [0.18, -0.62, -0.58] }, elL: [-28], torso: [32, 52, 0], crouch: 0.46, feet: STANCE.lunge }),
    k(1, { ...arms([0.05, -0.55, 0.84], -4), torso: [42, -6, 0], crouch: 0.58, fwd: 0.22, feet: STANCE.lunge }),
    k(2, { ...arms([0.05, 0.1, 1], 0), torso: [36, -12, 0], crouch: 0.52, fwd: 0.22, feet: STANCE.lunge }),
    k(2.45, { ease: "out", ...arms([0.08, 0.2, 0.98], 0), torso: [34, -14, 0], crouch: 0.5, fwd: 0.2, feet: STANCE.lunge }),
    k(2.8, { shR: { d: [0.35, -0.5, 0.5] }, elR: [-40], shL: { d: [-0.35, -0.5, 0.5] }, elL: [-40], torso: [14, -6, 0], crouch: 0.26, feet: STANCE.wide }),
    { p: 3, loco: "idle" },
  ],
};

// ground slam: overhead (arms up, chest back) and the two slam sides (arms driven down to one side)
const OVERHEAD: Partial<KeyDef> = { ...arms([0, 1, 0.15], -10), torso: [-14, 0, 0], crouch: 0.08, feet: STANCE.low };
const slamTo = (side: 1 | -1, deep: number): Partial<KeyDef> => ({
  ...arms([0.7 * side, -0.62, 0.36], -4), torso: [36, 46 * side, 16 * side], crouch: deep, fwd: 0.06, feet: STANCE.low,
});

const groundSlam: TrackDef = {
  trail: false,
  keys: [
    k(0, {}),
    k(0.6, OVERHEAD),
    k(1, slamTo(1, 0.52)),
    k(2, slamTo(1, 0.54)),
    k(2.5, OVERHEAD),
    k(3, slamTo(-1, 0.52)),
    k(4, slamTo(-1, 0.54)),
    k(4.5, OVERHEAD),
    k(5, slamTo(1, 0.54)),
    k(6, slamTo(1, 0.56)),
    k(6.47, OVERHEAD),
    k(7, slamTo(-1, 0.62)),
    k(8, slamTo(-1, 0.64)),
    k(8.5, { ...slamTo(-1, 0.4), torso: [20, -24, 6] }),
    { p: 9, loco: "idle" },
  ],
};

const shield: TrackDef = {
  // the victim held up chest high like a riot shield, both elbows braced, weight low and forward
  trail: false,
  keys: [
    k(0, {}),
    k(0.18, { shR: { d: [0.25, -0.05, 0.97] }, elR: [-50], shL: { d: [-0.25, -0.05, 0.97] }, elL: [-50], torso: [10, 0, 0], crouch: 0.28, feet: STANCE.boxer }),
    k(2.9, { shR: { d: [0.25, -0.05, 0.97] }, elR: [-50], shL: { d: [-0.25, -0.05, 0.97] }, elL: [-50], torso: [10, 0, 0], crouch: 0.28, feet: STANCE.boxer }),
    { p: 3, loco: "idle" },
  ],
};

const piledriver: TrackDef = {
  // hop up with it, swing it over the head and under, then drop sitting on it with the arms locked round it
  trail: false,
  keys: [
    { p: 0, ...arms([0, -0.2, 0.95], -30), torso: [4, 0, 0], ...TUCK },
    { p: 1, ...arms([0, -0.2, 0.95], -30), torso: [4, 0, 0], ...TUCK },
    { p: 2, ...arms([0, 0.1, 0.95], -20), torso: [-6, 0, 0], ...TUCK },
    { p: 2.08, ...arms([0, 1, 0.1], -10), torso: [-18, 0, 0], ...TUCK_HIGH, tip: -10 },
    { p: 2.14, ...arms([0, -1, 0.2], -30), torso: [24, 0, 0], ...TUCK_HIGH, tip: -8 },
    { p: 3, ...arms([0, -1, 0.2], -30), torso: [24, 0, 0], ...TUCK_HIGH, tip: -8 },
  ],
};

export const GRAPPLE_TRACKS: Record<string, TrackDef> = {
  "gauntlets.giantSwing": giantSwing,
  "gauntlets.skyToss": skyToss,
  "gauntlets.bowling": bowling,
  "gauntlets.groundSlam": groundSlam,
  "gauntlets.shield": shield,
  "gauntlets.piledriver": piledriver,
};

/** How the held victim's body is aimed for each grapple move (view/heavyFx.ts); other holds keep the grip lean. */
export const HELD_POSE: Readonly<Record<string, "extend" | "upright">> = {
  "gauntlets.giantSwing": "extend",
  "gauntlets.skyToss": "extend",
  "gauntlets.bowling": "extend",
  "gauntlets.groundSlam": "extend",
  "gauntlets.piledriver": "extend",
  "gauntlets.shield": "upright",
};
