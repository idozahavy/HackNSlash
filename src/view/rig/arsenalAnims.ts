import { A, IDLE_ARMS, STANCE, TUCK, TUCK_HIGH, TRAIL_LEGS, type KeyDef, type TrackDef } from "./trackKit";

/**
 * Pose tracks for the phase-4 arsenal: gauntlets, spells, item use and reaction commands. Same rules
 * as the blade tracks (moveAnims.ts): `p` is a position in the move's anchor space from its frame data
 * (windup 0..1, active 1..2, recovery 2..3; moves without hits anchor on their spawn / effect /
 * release frame), arms in hero space. Straight arms read as punches at distance, so every strike
 * ends on a fully extended arm; windups cock the fist back beside the chest.
 */

// Boxer guard: both fists up in front of the chin (the default elbow fold is upward for forward arms).
const GUARD = {
  torso: [10, -15, 0] as [number, number, number],
  shR: { d: [0.35, -0.55, 0.75] as [number, number, number] }, elR: [-115] as [number],
  shL: { d: [-0.3, -0.5, 0.8] as [number, number, number] }, elL: [-120] as [number],
  crouch: 0.2, feet: STANCE.boxer,
};
const G = (p: number, extra: Partial<KeyDef> = {}): KeyDef => ({ p, ...GUARD, ...extra });

/** A straight punch: `arm` extends fully toward `deg` while the other fist stays up. */
function jab(arm: "R" | "L", deg: number, y: number, twist: number, extra: Partial<KeyDef> = {}): TrackDef {
  const ext = arm === "R" ? { shR: { d: A(deg, y) }, elR: [0] as [number] } : { shL: { d: A(deg, y) }, elL: [0] as [number] };
  const cock = arm === "R" ? { shR: { d: [0.4, -0.5, 0.35] as [number, number, number] }, elR: [-125] as [number] } : { shL: { d: [-0.4, -0.5, 0.35] as [number, number, number] }, elL: [-125] as [number] };
  return {
    trailFrom: arm === "R" ? "fistR" : "fistL",
    keys: [
      G(0),
      G(1, { ...cock, torso: [10, twist * 0.4, 0] }),
      G(1.45, { ...ext, torso: [16, -twist, 0], crouch: 0.24, ...extra }),
      G(2, { ...ext, torso: [16, -twist, 0], crouch: 0.24, ...extra }),
      G(2.5),
      { p: 3, loco: "idle" },
    ],
  };
}

const hook = (arm: "R" | "L"): TrackDef => {
  const s = arm === "R" ? 1 : -1;
  // a hook folds the forearm inward in the horizontal plane: edge hint down for the left, up for the right
  const sh = (deg: number): KeyDef => (arm === "R" ? { p: 0, shR: { d: A(deg, 0.05), e: [0, 1, 0] }, elR: [-95] } : { p: 0, shL: { d: A(-deg, 0.05), e: [0, -1, 0] }, elL: [-95] });
  const cocked = sh(95), through = sh(-5), after = sh(-40);
  return {
    trailFrom: arm === "R" ? "fistR" : "fistL",
    keys: [
      G(0),
      G(1, { ...cocked, p: 1, torso: [10, s * 45, 0] }),
      G(1.5, { ...through, p: 1.5, torso: [14, -s * 25, 0] }),
      G(2, { ...after, p: 2, torso: [14, -s * 40, 0] }),
      G(2.5),
      { p: 3, loco: "idle" },
    ],
  };
};

/** Uppercut: fist dropped low beside the hip, then driven straight up past the face. */
const uppercut = (extra: Partial<KeyDef> = {}): TrackDef => ({
  trailFrom: "fistR",
  keys: [
    G(0),
    G(1, { shR: { d: [0.35, -0.9, -0.15] }, elR: [-70], torso: [28, 25, 0], crouch: 0.45 }),
    G(1.4, { shR: { d: [0.15, 0.2, 0.95] }, elR: [-80], torso: [5, -10, 0], crouch: 0.15, ...extra }),
    G(2, { shR: { d: [0.1, 0.85, 0.5] }, elR: [-50], torso: [-12, -15, 0], crouch: 0, ...extra }),
    G(2.5, { shR: { d: [0.15, 0.6, 0.6] }, elR: [-70] }),
    { p: 3, loco: "idle" },
  ],
});

const gauntlets: Record<string, TrackDef> = {
  "gauntlets.j1": jab("L", -4, 0.12, 20),
  "gauntlets.j2": jab("R", 4, 0.12, -25),
  "gauntlets.j3": jab("R", 2, 0.08, -40, { feet: STANCE.wideR }),
  "gauntlets.j4": hook("L"),
  "gauntlets.j5": jab("R", 5, -0.3, -30, { crouch: 0.4 }),
  "gauntlets.j6": uppercut({ feet: STANCE.wideR }),
  // rush: rapid alternating straights (every 3 frames), then a big right straight
  "gauntlets.hundred": {
    activeEase: "lin",
    trailFrom: "fistR",
    stabs: {
      seg: 1,
      chamber: G(0),
      extend: G(0, { shR: { d: A(4, 0.12) }, elR: [0], torso: [16, -20, 0] }),
      extendAlt: G(0, { shL: { d: A(-4, 0.12) }, elL: [0], torso: [16, 20, 0] }),
      star: [[0.1, 0.1], [-0.05, -0.05], [0.14, -0.08], [-0.1, 0.12], [0.03, 0.02], [0.12, 0.05], [-0.08, -0.1]],
    },
    keys: [
      G(0), G(1), G(2),
      G(2.6, { shR: { d: [0.4, -0.5, 0.3] }, elR: [-125], torso: [10, 35, 0] }),
      G(3, { shR: { d: [0.4, -0.5, 0.3] }, elR: [-125], torso: [10, 38, 0] }),
      G(3.35, { shR: { d: A(0, 0.1) }, elR: [0], torso: [22, -40, 0], crouch: 0.3, fwd: 0.15, feet: STANCE.lunge }),
      G(4, { shR: { d: A(0, 0.1) }, elR: [0], torso: [22, -40, 0], crouch: 0.3, fwd: 0.15, feet: STANCE.lunge }),
      G(4.5),
      { p: 5, loco: "idle" },
    ],
  },
  // spinning backfist: a full turn with the right arm swung out wide
  "gauntlets.backfist": {
    activeEase: "lin",
    trailFrom: "fistR",
    keys: [
      G(0),
      G(1, { torso: [10, -50, 0], shR: { d: A(-80, 0) }, elR: [-40], spin: -20 }),
      G(1.5, { torso: [8, 20, 0], shR: { d: A(80, 0.1) }, elR: [-10], spin: 170, feet: STANCE.square }),
      G(2, { torso: [8, 30, 0], shR: { d: A(95, 0.1) }, elR: [-10], spin: 360, feet: STANCE.square }),
      G(2.5, { spin: 360 }),
      { p: 3, loco: "idle", spin: 360 },
    ],
  },
  // dash straight: fist cocked at the chest, then the whole body behind a straight arm
  "gauntlets.straight": {
    activeEase: "lin",
    trailFrom: "fistR",
    keys: [
      G(0),
      G(1, { shR: { d: [0.4, -0.5, -0.1] }, elR: [-130], torso: [20, 40, 0], crouch: 0.35 }),
      G(1.12, { shR: { d: A(0, 0.08) }, elR: [0], shL: { d: [-0.45, -0.3, -0.8] }, elL: [-20], torso: [30, -30, 0], crouch: 0.4, fwd: 0.2, feet: STANCE.lunge, ease: "out" }),
      G(2, { shR: { d: A(0, 0.08) }, elR: [0], shL: { d: [-0.45, -0.3, -0.8] }, elL: [-20], torso: [30, -30, 0], crouch: 0.4, fwd: 0.2, feet: STANCE.lunge }),
      G(2.5),
      { p: 3, loco: "idle" },
    ],
  },
  "gauntlets.uppercut": uppercut(),
  // haymaker (both charge levels): a huge cocked overhand, then through the target
  "gauntlets.haymaker": {
    trailFrom: "fistR",
    keys: [
      G(0, { shR: { d: [0.6, 0.2, -0.75] }, elR: [-90], torso: [0, 55, -8], crouch: 0.25 }),
      G(0.8, { shR: { d: [0.55, 0.45, -0.7] }, elR: [-100], torso: [-8, 70, -10], crouch: 0.3 }),
      G(1, { shR: { d: [0.5, 0.5, -0.7] }, elR: [-100], torso: [-10, 72, -10], crouch: 0.3 }),
      G(1.4, { shR: { d: A(5, 0.2) }, elR: [-10], torso: [20, 0, 0], crouch: 0.35, fwd: 0.1, feet: STANCE.lunge }),
      G(2, { shR: { d: A(-10, -0.1) }, elR: [0], shL: { d: [-0.5, -0.3, -0.8] }, elL: [-20], torso: [34, -45, 5], crouch: 0.45, fwd: 0.2, feet: STANCE.lunge }),
      G(2.5, { shR: { d: A(-20, -0.2) }, elR: [-10], torso: [28, -40, 4], crouch: 0.4, feet: STANCE.lunge }),
      { p: 3, loco: "idle" },
    ],
  },
  // grapple: both hands shoot forward and clamp
  "gauntlets.grab": {
    trail: false,
    keys: [
      G(0),
      G(1, { shR: { d: [0.4, -0.3, 0.6] }, elR: [-80], shL: { d: [-0.4, -0.3, 0.6] }, elL: [-80], torso: [20, 0, 0], crouch: 0.3 }),
      G(1.5, { shR: { d: A(12, 0.05) }, elR: [-5], shL: { d: A(-12, 0.05) }, elL: [-5], torso: [28, 0, 0], crouch: 0.32, fwd: 0.12, feet: STANCE.lunge }),
      G(2, { shR: { d: A(8, 0.1) }, elR: [-30], shL: { d: A(-8, 0.1) }, elL: [-30], torso: [18, 0, 0], crouch: 0.28 }),
      { p: 3, shR: { d: A(8, 0.15) }, elR: [-45], shL: { d: A(-8, 0.15) }, elL: [-45], torso: [10, 0, 0], crouch: 0.25, feet: STANCE.wide },
    ],
  },
  // holding the pinned enemy at chest height, straining
  "gauntlets.hold": {
    trail: false,
    keys: [
      { p: 0, shR: { d: A(8, 0.15) }, elR: [-45], shL: { d: A(-8, 0.15) }, elL: [-45], torso: [10, 0, 0], crouch: 0.25, feet: STANCE.wide },
      { p: 3, shR: { d: A(6, 0.25) }, elR: [-50], shL: { d: A(-6, 0.25) }, elL: [-50], torso: [4, 0, 0], crouch: 0.3, feet: STANCE.wide },
    ],
  },
  // throw: swing the held body back, then heave it forward and up (release at the active frame)
  "gauntlets.throw": {
    trail: false,
    keys: [
      { p: 0, shR: { d: A(6, 0.25) }, elR: [-50], shL: { d: A(-6, 0.25) }, elL: [-50], torso: [4, 0, 0], crouch: 0.3, feet: STANCE.wide },
      { p: 1, shR: { d: [0.5, 0.2, -0.8] }, elR: [-30], shL: { d: [0.1, 0.2, -0.95] }, elL: [-30], torso: [-15, 60, 0], crouch: 0.4, feet: STANCE.wide },
      { p: 1.5, shR: { d: A(15, 0.6) }, elR: [0], shL: { d: A(-5, 0.6) }, elL: [0], torso: [15, -20, 0], crouch: 0.2, fwd: 0.12, feet: STANCE.lunge },
      { p: 2, shR: { d: A(20, 0.3) }, elR: [0], shL: { d: A(-10, 0.3) }, elL: [0], torso: [25, -30, 0], crouch: 0.25, fwd: 0.15, feet: STANCE.lunge },
      { p: 3, loco: "idle" },
    ],
  },
  // suplex: lift, arch backward and drive the body into the floor behind
  "gauntlets.suplex": {
    trail: false,
    keys: [
      { p: 0, shR: { d: A(6, 0.25) }, elR: [-50], shL: { d: A(-6, 0.25) }, elL: [-50], torso: [4, 0, 0], crouch: 0.3, feet: STANCE.wide },
      { p: 0.6, shR: { d: [0.25, 0.9, 0.3] }, elR: [-30], shL: { d: [-0.25, 0.9, 0.3] }, elL: [-30], torso: [-15, 0, 0], crouch: 0.1, feet: STANCE.wide },
      { p: 1, shR: { d: [0.2, 0.9, -0.4] }, elR: [-20], shL: { d: [-0.2, 0.9, -0.4] }, elL: [-20], torso: [-45, 0, 0], tip: -20, crouch: 0.2, feet: STANCE.wide },
      { p: 1.5, shR: { d: [0.2, 0.3, -0.9] }, elR: [-10], shL: { d: [-0.2, 0.3, -0.9] }, elL: [-10], torso: [-60, 0, 0], tip: -35, crouch: 0.45, feet: STANCE.wide },
      { p: 2.3, shR: { d: [0.3, -0.2, -0.9] }, elR: [-30], shL: { d: [-0.3, -0.2, -0.9] }, elL: [-30], torso: [-30, 0, 0], tip: -15, crouch: 0.4, feet: STANCE.wide },
      { p: 3, loco: "idle" },
    ],
  },
  // air: jabs, a hook, a two-fist hammer
  "gauntlets.a1": air(jab("L", -4, 0.0, 20)),
  "gauntlets.a2": air(jab("R", 4, 0.0, -25)),
  "gauntlets.a3": air(hook("L")),
  "gauntlets.a4": {
    trailFrom: "fistR",
    keys: [
      { p: 0, ...GUARD, feet: undefined, ...TUCK },
      { p: 1, shR: { d: [0.2, 0.95, -0.2] }, elR: [-40], shL: { d: [-0.2, 0.95, -0.2] }, elL: [-40], torso: [-18, 0, 0], ...TUCK, tip: -10 },
      { p: 1.5, shR: { d: [0.1, 0.1, 1] }, elR: [-10], shL: { d: [-0.1, 0.1, 1] }, elL: [-10], torso: [20, 0, 0], ...TUCK_HIGH, tip: 20 },
      { p: 2, shR: { d: [0.1, -0.7, 0.7] }, elR: [0], shL: { d: [-0.1, -0.7, 0.7] }, elL: [0], torso: [35, 0, 0], ...TUCK_HIGH, tip: 30 },
      { p: 3, loco: "fall" },
    ],
  },
  // dive kick: body pitched down along the dive, right leg driven out, arms back
  "gauntlets.diveKick": {
    trail: false,
    keys: [
      { p: 0, ...GUARD, feet: undefined, ...TUCK },
      { p: 1, torso: [-10, 0, 0], shR: { d: [0.5, 0.3, -0.8] }, elR: [-40], shL: { d: [-0.5, 0.3, -0.8] }, elL: [-40], hipR: { d: [0.1, -0.2, 0.95] }, knR: [120], hipL: { d: [-0.1, -0.9, -0.3] }, knL: [60], tip: 10 },
      { p: 1.2, torso: [10, 0, 0], shR: { d: [0.6, 0.4, -0.7] }, elR: [-20], shL: { d: [-0.6, 0.4, -0.7] }, elL: [-20], hipR: { d: [0.08, -0.45, 0.9] }, knR: [5], hipL: { d: [-0.12, -0.8, -0.5] }, knL: [80], tip: 40, ease: "out" },
      { p: 2, torso: [10, 0, 0], shR: { d: [0.6, 0.4, -0.7] }, elR: [-20], shL: { d: [-0.6, 0.4, -0.7] }, elL: [-20], hipR: { d: [0.08, -0.45, 0.9] }, knR: [5], hipL: { d: [-0.12, -0.8, -0.5] }, knL: [80], tip: 40 },
      { p: 2.5, torso: [5, 0, 0], ...IDLE_ARMS, shR: { d: [0.5, -0.4, 0.3] }, elR: [-40], ...TUCK, tip: 10 },
      { p: 3, loco: "fall" },
    ],
  },
  // ground pound: fists overhead in the hop, then both driven down under the body
  "gauntlets.groundPound": {
    activeEase: "lin",
    trail: false,
    keys: [
      { p: 0, torso: [-10, 0, 0], shR: { d: [0.25, 1, -0.2] }, elR: [-30], shL: { d: [-0.25, 1, -0.2] }, elL: [-30], ...TUCK, tip: -8 },
      { p: 1, torso: [-16, 0, 0], shR: { d: [0.2, 1, -0.35] }, elR: [-30], shL: { d: [-0.2, 1, -0.35] }, elL: [-30], ...TUCK, tip: -14 },
      { p: 1.05, ease: "out", torso: [28, 0, 0], shR: { d: [0.15, -1, 0.25] }, elR: [0], shL: { d: [-0.15, -1, 0.25] }, elL: [0], ...TRAIL_LEGS, tip: 14 },
      { p: 2, torso: [30, 0, 0], shR: { d: [0.15, -1, 0.22] }, elR: [0], shL: { d: [-0.15, -1, 0.22] }, elL: [0], ...TRAIL_LEGS, tip: 16 },
    ],
  },
  // air grab: reach, clamp, then turn the body over to slam it down (release frame)
  "gauntlets.airGrab": {
    trail: false,
    keys: [
      { p: 0, ...GUARD, feet: undefined, ...TUCK },
      { p: 1, shR: { d: [0.4, -0.2, 0.7] }, elR: [-80], shL: { d: [-0.4, -0.2, 0.7] }, elL: [-80], torso: [15, 0, 0], ...TUCK },
      { p: 1.5, shR: { d: A(12, 0.1) }, elR: [-10], shL: { d: A(-12, 0.1) }, elL: [-10], torso: [20, 0, 0], ...TUCK },
      { p: 2.4, shR: { d: [0.2, 0.9, 0.2] }, elR: [-30], shL: { d: [-0.2, 0.9, 0.2] }, elL: [-30], torso: [-15, 0, 0], ...TUCK_HIGH, tip: -10 },
      { p: 3, shR: { d: [0.15, -0.8, 0.6] }, elR: [0], shL: { d: [-0.15, -0.8, 0.6] }, elL: [0], torso: [35, 0, 0], ...TUCK_HIGH, tip: 35 },
    ],
  },
};
// Sunbreaker Max shares the haymaker track (MoveDef anim key)

/** Air copy: the same arms with tucked legs and no planted feet. */
function air(t: TrackDef): TrackDef {
  return { ...t, keys: t.keys.map(({ feet: _f, ...k }) => (k.loco ? { ...k, loco: "fall" as const } : { ...k, ...TUCK, crouch: 0, fwd: 0 })) };
}

// Spells and items: the left hand casts (the right keeps the weapon); the sword arm stays low.
const LOW_R = { shR: { d: [0.55, -0.75, -0.2] as [number, number, number] }, elR: [-20] as [number] };
const magic: Record<string, TrackDef> = {
  "magic.fire": {
    trail: false,
    keys: [
      { p: 0, torso: [8, 30, 0], shL: { d: [-0.3, -0.7, -0.4] }, elL: [-100], ...LOW_R, crouch: 0.2, feet: STANCE.wide },
      { p: 1, torso: [4, 45, 0], shL: { d: [-0.2, -0.6, -0.6] }, elL: [-120], ...LOW_R, crouch: 0.25, feet: STANCE.wide },
      { p: 1.4, torso: [14, -30, 0], shL: { d: A(-2, 0.15) }, elL: [0], ...LOW_R, crouch: 0.28, fwd: 0.1, feet: STANCE.lunge },
      { p: 2.4, torso: [12, -25, 0], shL: { d: A(-4, 0.1) }, elL: [-10], ...LOW_R, crouch: 0.25, feet: STANCE.lunge },
      { p: 3, loco: "idle" },
    ],
  },
  "magic.ice": {
    trail: false,
    keys: [
      { p: 0, torso: [8, 0, 0], shL: { d: [0.3, -0.4, 0.7] }, elL: [-110], shR: { d: [-0.3, -0.4, 0.7] }, elR: [-110], crouch: 0.25, feet: STANCE.wide },
      { p: 1, torso: [4, 0, 0], shL: { d: [0.35, -0.3, 0.6] }, elL: [-120], shR: { d: [-0.35, -0.3, 0.6] }, elR: [-120], crouch: 0.3, feet: STANCE.wide },
      { p: 1.5, torso: [14, 0, 0], shL: { d: A(-40, 0.05) }, elL: [0], shR: { d: A(40, 0.05) }, elR: [0], crouch: 0.3, fwd: 0.08, feet: STANCE.lunge },
      { p: 2.4, torso: [12, 0, 0], shL: { d: A(-45, 0) }, elL: [-10], shR: { d: A(45, 0) }, elR: [-10], crouch: 0.28, feet: STANCE.lunge },
      { p: 3, loco: "idle" },
    ],
  },
  "magic.thunder": {
    trail: false,
    keys: [
      { p: 0, torso: [0, 10, 0], shL: { d: [-0.2, 0.5, 0.2] }, elL: [-40], ...LOW_R, crouch: 0.15, feet: STANCE.wide },
      { p: 1, torso: [-12, 15, 0], shL: { d: [-0.1, 1, 0.05] }, elL: [0], ...LOW_R, crouch: 0.2, feet: STANCE.wide },
      { p: 1.4, torso: [10, -10, 0], shL: { d: A(-5, -0.35) }, elL: [0], ...LOW_R, crouch: 0.3, feet: STANCE.wide },
      { p: 2.4, torso: [8, -8, 0], shL: { d: A(-5, -0.4) }, elL: [-10], ...LOW_R, crouch: 0.28, feet: STANCE.wide },
      { p: 3, loco: "idle" },
    ],
  },
  "magic.heal": {
    trail: false,
    keys: [
      { p: 0, torso: [0, 0, 0], shL: { d: [-0.3, -0.2, 0.8] }, elL: [-100], shR: { d: [0.3, -0.2, 0.8] }, elR: [-100], crouch: 0.15, feet: STANCE.square },
      { p: 1, torso: [-12, 0, 0], head: [-25, 0, 0], shL: { d: [-0.35, 1, 0] }, elL: [-10], shR: { d: [0.35, 1, 0] }, elR: [-10], crouch: 0.05, feet: STANCE.square },
      { p: 1.5, torso: [-8, 0, 0], head: [-15, 0, 0], shL: { d: [-0.9, 0.35, 0.1] }, elL: [0], shR: { d: [0.9, 0.35, 0.1] }, elR: [0], crouch: 0.08, feet: STANCE.square },
      { p: 2.4, torso: [0, 0, 0], shL: { d: [-0.8, -0.3, 0.2] }, elL: [-10], shR: { d: [0.8, -0.3, 0.2] }, elR: [-10], crouch: 0.1, feet: STANCE.square },
      { p: 3, loco: "idle" },
    ],
  },
  // gravity (round 9, the ball forms over the hero): both hands scoop low, then heave the ball up
  // overhead at the spawn frame and hold it there, fists clenching, head back to watch it pull
  "magic.gravity": {
    trail: false,
    keys: [
      { p: 0, torso: [14, 10, 0], shL: { d: [-0.35, -0.8, 0.45] }, elL: [-40], shR: { d: [0.35, -0.8, 0.45] }, elR: [-40], crouch: 0.32, feet: STANCE.low },
      { p: 0.7, torso: [18, 5, 0], shL: { d: [-0.2, -0.6, 0.7] }, elL: [-70], shR: { d: [0.2, -0.6, 0.7] }, elR: [-70], crouch: 0.4, feet: STANCE.low },
      { p: 1, torso: [-14, 0, 0], head: [-30, 0, 0], shL: { d: [-0.3, 1, 0.25] }, elL: [-15], shR: { d: [0.3, 1, 0.25] }, elR: [-15], crouch: 0.05, feet: STANCE.low },
      { p: 1.6, torso: [-12, 0, 0], head: [-32, 0, 0], shL: { d: [-0.4, 1, 0.3] }, elL: [-55], shR: { d: [0.4, 1, 0.3] }, elR: [-55], crouch: 0.12, feet: STANCE.low },
      { p: 2.4, torso: [-8, 0, 0], head: [-26, 0, 0], shL: { d: [-0.45, 0.9, 0.3] }, elL: [-70], shR: { d: [0.45, 0.9, 0.3] }, elR: [-70], crouch: 0.15, feet: STANCE.low },
      { p: 3, loco: "idle" },
    ],
  },
  // aero (round 9): arms crossed tight at the chest, then flung wide with a spin of the torso as the
  // wind barrier bursts out, palms out, and the arms settle wide while it takes
  "magic.aero": {
    trail: false,
    keys: [
      { p: 0, torso: [16, 35, 0], shL: { d: [0.35, -0.25, 0.6] }, elL: [-125], shR: { d: [-0.35, -0.25, 0.6] }, elR: [-125], crouch: 0.3, feet: STANCE.square },
      { p: 0.8, torso: [20, 50, 0], head: [8, 0, 0], shL: { d: [0.4, -0.2, 0.5] }, elL: [-135], shR: { d: [-0.4, -0.2, 0.5] }, elR: [-135], crouch: 0.38, feet: STANCE.square },
      { p: 1, torso: [-6, -30, 0], head: [-12, 0, 0], shL: { d: [-1, 0.25, 0.15] }, elL: [-5], shR: { d: [1, 0.25, 0.15] }, elR: [-5], crouch: 0.08, feet: STANCE.low },
      { p: 1.6, torso: [-4, -20, 0], head: [-8, 0, 0], shL: { d: [-1, 0.05, 0.2] }, elL: [-10], shR: { d: [1, 0.05, 0.2] }, elR: [-10], crouch: 0.12, feet: STANCE.low },
      { p: 2.4, torso: [2, -8, 0], shL: { d: [-0.9, -0.3, 0.2] }, elL: [-15], shR: { d: [0.9, -0.3, 0.2] }, elR: [-15], crouch: 0.14, feet: STANCE.low },
      { p: 3, loco: "idle" },
    ],
  },
  // magnet (round 9, KH2): the left hand reaches out high toward the orb, fingers splayed, then yanks
  // back to the chest as the orb snatches the group: a reel-in, weight on the back foot
  "magic.magnet": {
    trail: false,
    keys: [
      { p: 0, torso: [6, 25, 0], shL: { d: [-0.35, -0.3, 0.5] }, elL: [-90], ...LOW_R, crouch: 0.18, feet: STANCE.wide },
      { p: 1, torso: [10, -15, 0], head: [-8, 0, 0], shL: { d: A(-4, 0.45) }, elL: [0], ...LOW_R, crouch: 0.22, fwd: 0.08, feet: STANCE.wide },
      { p: 1.35, torso: [-10, 20, 0], head: [-6, 0, 0], shL: { d: [-0.3, -0.1, 0.55] }, elL: [-130], ...LOW_R, crouch: 0.3, fwd: -0.08, feet: STANCE.wide },
      { p: 2.4, torso: [-8, 18, 0], shL: { d: [-0.3, -0.15, 0.5] }, elL: [-125], ...LOW_R, crouch: 0.28, feet: STANCE.wide },
      { p: 3, loco: "idle" },
    ],
  },
  // item: the left hand tips a vial to the mouth, head back
  "item.use": {
    trail: false,
    keys: [
      { p: 0, torso: [5, 0, 0], shL: { d: [-0.3, -0.7, 0.4] }, elL: [-60], ...LOW_R, crouch: 0.1, feet: STANCE.square },
      { p: 0.7, torso: [-5, 0, 0], head: [-10, 0, 0], shL: { d: [-0.25, -0.35, 0.9] }, elL: [-140], ...LOW_R, crouch: 0.08, feet: STANCE.square },
      { p: 1, torso: [-12, 0, 0], head: [-30, 0, 0], shL: { d: [-0.2, -0.2, 0.95] }, elL: [-150], ...LOW_R, crouch: 0.06, feet: STANCE.square },
      { p: 2, torso: [-10, 0, 0], head: [-25, 0, 0], shL: { d: [-0.2, -0.2, 0.95] }, elL: [-150], ...LOW_R, crouch: 0.06, feet: STANCE.square },
      { p: 2.6, torso: [4, 0, 0], shL: { d: [-0.5, -0.5, 0.4] }, elL: [-30], ...LOW_R, crouch: 0.12, feet: STANCE.square },
      { p: 3, loco: "idle" },
    ],
  },
};

// Reaction commands: short, flashy, readable at a glance.
const reactions: Record<string, TrackDef> = {
  // counter: warp in, one wide flat slash across the staggered enemy
  "react.counter": {
    keys: [
      { p: 0, torso: [12, 60, -5], shR: { d: A(118, 0.3) }, elR: [-12], shL: { d: [-0.3, -0.45, 0.8] }, elL: [-50], crouch: 0.3, feet: STANCE.wide },
      { p: 1, torso: [10, 66, -6], shR: { d: A(125, 0.35) }, elR: [-12], shL: { d: [-0.3, -0.45, 0.8] }, elL: [-50], crouch: 0.32, feet: STANCE.wide },
      { p: 1.5, torso: [20, -10, 0], shR: { d: A(0, 0) }, elR: [0], shL: { d: [-0.45, -0.5, 0] }, elL: [-35], crouch: 0.4, fwd: 0.1, feet: STANCE.lunge },
      { p: 2, torso: [24, -60, 4], shR: { d: A(-110, -0.25) }, elR: [0], shL: { d: [-0.3, -0.6, -0.6] }, elL: [-30], crouch: 0.45, fwd: 0.12, feet: STANCE.lunge },
      { p: 2.6, torso: [20, -55, 3], shR: { d: A(-118, -0.4) }, elR: [-15], crouch: 0.4, feet: STANCE.lunge },
      { p: 3, loco: "idle" },
    ],
  },
  // finisher: crouched coil, then a rising spin cut that throws the enemy skyward
  "react.finisher": {
    activeEase: "lin",
    keys: [
      { p: 0, torso: [30, 30, 0], shR: { d: [0.45, -0.8, -0.35] }, elR: [-8], shL: { d: [-0.3, -0.4, 0.8] }, elL: [-40], crouch: 0.4, feet: STANCE.wide },
      { p: 1, torso: [36, 36, 0], shR: { d: [0.4, -0.85, -0.45] }, elR: [-5], shL: { d: [-0.3, -0.4, 0.8] }, elL: [-40], crouch: 0.5, feet: STANCE.wide },
      { p: 1.3, torso: [10, 10, 0], shR: { d: A(60, 0) }, elR: [0], shL: { d: [-0.8, 0, -0.2] }, elL: [-5], crouch: 0.3, spin: 180, feet: STANCE.square },
      { p: 1.7, torso: [-10, -5, 0], shR: { d: [0.1, 0.8, 0.6] }, elR: [0], shL: { d: [-0.8, 0, -0.3] }, elL: [-5], crouch: 0.05, spin: 360, feet: STANCE.square },
      { p: 2, torso: [-20, -10, 0], shR: { d: [0.05, 1, 0.1] }, elR: [0], shL: { d: [-0.6, -0.5, -0.3] }, elL: [-20], crouch: -0.05, spin: 380, feet: STANCE.square },
      { p: 2.6, torso: [-10, -8, 0], shR: { d: [0.15, 0.9, 0.2] }, elR: [-30], crouch: 0.05, spin: 370, feet: STANCE.wide },
      { p: 3, loco: "idle", spin: 360 },
    ],
  },
  // shield crash: both hands overhead, a crushing blow into the shield
  "react.shieldCrash": {
    keys: [
      { p: 0, torso: [-8, 10, 0], shR: { d: [0.2, 0.9, -0.4] }, elR: [-40], grip: 1, crouch: 0.2, feet: STANCE.wide },
      { p: 1, torso: [-20, 5, 0], shR: { d: [0.06, 1, -0.55] }, elR: [-40], grip: 1, crouch: 0.2, feet: STANCE.wide },
      { p: 1.35, torso: [20, 0, 0], shR: { d: [0.04, 0.2, 1] }, elR: [0], grip: 1, crouch: 0.35, fwd: 0.1, feet: STANCE.lunge },
      { p: 2, torso: [44, 0, 0], shR: { d: [0.03, -0.65, 0.75] }, elR: [0], grip: 1, crouch: 0.52, fwd: 0.18, feet: STANCE.lunge },
      { p: 2.6, torso: [30, -5, 0], shR: { d: [0.2, -0.6, 0.6] }, elR: [-10], grip: 0.3, crouch: 0.36, feet: STANCE.lunge },
      { p: 3, loco: "idle" },
    ],
  },
  // snare: the left hand casts a line up at the wisp, then yanks it down to the floor
  "react.snare": {
    trail: false,
    keys: [
      { p: 0, torso: [0, 20, 0], shL: { d: [-0.3, 0.3, 0.6] }, elL: [-60], ...LOW_R, crouch: 0.2, feet: STANCE.wide },
      { p: 1, torso: [-15, 10, 0], shL: { d: [-0.1, 0.85, 0.5] }, elL: [0], ...LOW_R, crouch: 0.15, feet: STANCE.wide },
      { p: 1.5, torso: [25, -20, 0], shL: { d: [-0.3, -0.5, -0.8] }, elL: [-60], ...LOW_R, crouch: 0.45, feet: STANCE.wideR },
      { p: 2.5, torso: [20, -15, 0], shL: { d: [-0.35, -0.6, -0.6] }, elL: [-50], ...LOW_R, crouch: 0.4, feet: STANCE.wideR },
      { p: 3, loco: "idle" },
    ],
  },
};

// Abilities (equippable finishers).
const abilities: Record<string, TrackDef> = {
  // Explosion (KH2): coil low with the blade swept back, then two flat spins with the blade and the
  // free arm thrown wide while the burst goes off, rising a little onto the toes
  "ability.explosion": {
    activeEase: "lin",
    keys: [
      { p: 0, torso: [20, -40, 0], shR: { d: A(-100, -0.2) }, elR: [-10], shL: { d: [0.2, -0.6, 0.6] }, elL: [-60], crouch: 0.35, feet: STANCE.wide },
      { p: 1, torso: [24, -55, 0], shR: { d: A(-115, -0.25) }, elR: [-10], shL: { d: [0.2, -0.6, 0.6] }, elL: [-60], crouch: 0.42, spin: -20, feet: STANCE.wide },
      { p: 1.1, torso: [4, 15, 0], shR: { d: A(80, 0.05) }, elR: [0], shL: { d: [-0.95, 0.1, -0.2] }, elL: [-5], crouch: 0.1, spin: 60 },
      { p: 2, torso: [0, 15, 0], shR: { d: A(85, 0.1) }, elR: [0], shL: { d: [-0.95, 0.15, -0.2] }, elL: [-5], crouch: -0.05, spin: 720 },
      { p: 2.5, ease: "out", torso: [8, 20, 0], shR: { d: A(100, -0.1) }, elR: [-15], shL: { d: [-0.6, -0.4, 0] }, elL: [-20], crouch: 0.15, spin: 740, feet: STANCE.wide },
      { p: 3, loco: "idle", spin: 720 },
    ],
  },
};

export const ARSENAL_TRACKS: Record<string, TrackDef> = { ...gauntlets, ...magic, ...reactions, ...abilities };
