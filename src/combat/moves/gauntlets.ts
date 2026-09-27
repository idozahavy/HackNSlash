import { heavyBranches } from "../combo";
import type { ComboEdge, HitDef, HitShape, MoveDef, ProjectileDef } from "../types";
import { GRAPPLE_COMBOS, GRAPPLE_MOVES } from "./grapple";

/**
 * Gauntlets moveset (decisions 5b / 6: fast fists + grapple, big set). Same conventions as blade.ts:
 * frame data is a first pass, the view derives pose timing from it, anim keys = move ids.
 *
 * Inputs (existing command set; "lock" = locked on, stick relative to the target):
 * - attack x6 ........................ jab string gauntlets.j1-j6 (Rising Knuckle finisher knocks away)
 * - j1, pause, attack ................ Hundred Fists rush
 * - j1 j2, pause, attack ............. Spinning Backfist (pause branch 2; 360 degrees)
 * - lock + toward + attack / far ...... Comet Straight (dashing straight punch, also the gap-closer)
 * - lock + away + attack ............. Rising Sun uppercut launcher (hold attack to follow the enemy up)
 * - hold attack, release ............. Sunbreaker haymaker (lvl 1) / Sunbreaker Max (lvl 2); both break guards
 * - lock + side + attack, or attack on a staggered enemy .. Grapple (grab) -> Hold
 *   - while holding: attack (or toward / side) = Twilight Toss (throw: the enemy flies and hits others)
 *   - while holding: away (stick pulled back, lock not needed) + attack = Horizon Suplex (slam behind + shock)
 *   - holding with no input: auto throw when the hold runs out
 *   - round 9 (grapple.ts): heavy = giant swing, away + heavy = sky toss, toward + heavy = bowling,
 *     side + heavy = ground slam, guard = human shield
 * - air: attack x4 ................... Sky Jab I / II, Sky Hook, Sky Hammer (juggles, then knocks down)
 * - air: lock + toward + attack ...... Falling Comet dive kick
 * - air: lock + away + attack ........ Earthshaker ground pound (dives, landing shockwave all round)
 * - air: lock + side + attack ........ Sky Grapple air grab (grab, then slam it into the floor; + heavy = air piledriver)
 */

const arc = (rMax: number, a0: number, a1: number, y0 = 0.2, y1 = 2.1): HitShape => ({ kind: "arc", rMin: 0, rMax, a0, a1, y0, y1 });
const ball = (z: number, y: number, r: number): HitShape => ({ kind: "sphere", at: { x: 0, y, z }, r });

/** Common punch: flinch, small push. */
const punch = (from: number, to: number, shape: HitShape, damage: number, extra: Partial<HitDef> = {}): HitDef => ({
  from, to, shape, damage, reaction: "flinch", push: { back: 1, up: 0 }, stun: 16, style: 7, ...extra,
});

const move = (m: Omit<MoveDef, "weapon" | "anim" | "air"> & Partial<Pick<MoveDef, "anim" | "air">>): MoveDef => ({
  weapon: "gauntlets", anim: m.id, air: false, ...m,
});

const jab = (id: string, name: string, frames: number, hit: HitDef, step = 3): MoveDef =>
  move({ id, name, frames, cancelFrom: Math.ceil(frames / 2), motion: [{ from: 0, to: 4, forward: step }], hits: [hit] });

export const GAUNTLET_MOVES: readonly MoveDef[] = [
  // 6-hit jab string
  jab("gauntlets.j1", "Dawn Jab", 16, punch(4, 7, arc(1.9, -40, 40), 6)),
  jab("gauntlets.j2", "Dusk Jab", 16, punch(4, 7, arc(1.9, -40, 40), 6)),
  jab("gauntlets.j3", "Cross", 18, punch(5, 8, arc(2, -45, 45), 7)),
  jab("gauntlets.j4", "Hook", 20, punch(6, 9, arc(2.1, -80, 40), 8, { push: { back: 1.5, up: 0 }, sweep: "lr" })),
  jab("gauntlets.j5", "Body Blow", 22, punch(6, 9, arc(2, -45, 45, 0.1, 1.6), 8, { push: { back: 2, up: 0 }, stun: 18 })),
  move({
    id: "gauntlets.j6", name: "Rising Knuckle", frames: 36, cancelFrom: 24, motion: [{ from: 2, to: 8, forward: 5 }],
    hits: [punch(9, 13, arc(2.3, -50, 50, 0.1, 2.6), 16, { reaction: "knockback", push: { back: 8, up: 3 }, stun: 32, heavy: true, style: 18, splash: { radius: 3.5, stun: 22, push: 3.5, damage: 3 } })],
  }),
  // pause branches
  move({
    id: "gauntlets.hundred", name: "Hundred Fists", frames: 70, cancelFrom: 62, motion: [{ from: 6, to: 52, forward: 1.5 }],
    hits: [
      punch(8, 52, ball(1.3, 1.2, 1.0), 2, { every: 3, push: { back: 0.2, up: 0 }, stun: 10, style: 2 }),
      punch(56, 60, ball(1.4, 1.2, 1.1), 12, { reaction: "knockback", push: { back: 8, up: 1.5 }, stun: 30, heavy: true, style: 15 }),
    ],
  }),
  move({
    id: "gauntlets.backfist", name: "Spinning Backfist", frames: 40, cancelFrom: 28,
    hits: [punch(10, 15, arc(2.6, -180, 180), 14, { reaction: "knockback", push: { back: 6, up: 2 }, stun: 28, heavy: true, style: 18 })],
  }),
  // lock-on commands
  move({
    id: "gauntlets.straight", name: "Comet Straight", frames: 40, cancelFrom: 28, trackUntil: 16, motion: [{ from: 3, to: 17, forward: 24, stopOnHit: true }],
    hits: [punch(4, 19, ball(1.2, 1.2, 0.9), 16, { reaction: "knockback", push: { back: 9, up: 1.5 }, stun: 28, heavy: true, style: 18 })],
  }),
  move({
    id: "gauntlets.uppercut", name: "Rising Sun", frames: 40, cancelFrom: 26, follow: { at: 12, up: 13.5 },
    hits: [punch(7, 12, arc(2, -45, 45, 0, 2.6), 13, { reaction: "launch", push: { back: 0.4, up: 13.5 }, stun: 45, style: 15 })],
  }),
  // charge
  move({
    id: "gauntlets.haymaker", name: "Sunbreaker", frames: 50, cancelFrom: 36, motion: [{ from: 4, to: 12, forward: 5 }],
    hits: [punch(12, 17, arc(2.4, -35, 35, 0, 2.6), 38, { reaction: "stagger", push: { back: 3, up: 0 }, stun: 60, heavy: true, breaksGuard: true, style: 30, splash: { radius: 4, stun: 26, push: 4, damage: 4 } })],
  }),
  move({
    id: "gauntlets.haymaker2", name: "Sunbreaker Max", anim: "gauntlets.haymaker", frames: 58, cancelFrom: 42, motion: [{ from: 4, to: 14, forward: 7 }],
    hits: [punch(13, 18, arc(2.6, -40, 40, 0, 2.8), 48, { reaction: "knockback", push: { back: 12, up: 4 }, stun: 40, heavy: true, breaksGuard: true, style: 36, splash: { radius: 4, stun: 26, push: 4, damage: 5 } })],
  }),
  // grapple
  move({
    id: "gauntlets.grab", name: "Grapple", frames: 26, cancelFrom: 26, trackUntil: 6, motion: [{ from: 0, to: 6, forward: 4, stopOnHit: true }],
    hits: [punch(6, 11, ball(1, 1.1, 0.75), 2, { reaction: "grab", push: { back: 0, up: 0 }, stun: 60, style: 5 })],
  }),
  move({ id: "gauntlets.hold", name: "Hold", frames: 50, cancelFrom: 4, holds: true, next: "gauntlets.throw", hits: [] }),
  move({
    id: "gauntlets.throw", name: "Twilight Toss", frames: 32, cancelFrom: 24, holds: true,
    release: { at: 10, thrown: true, hit: punch(0, 1, ball(0, 1, 1), 12, { reaction: "knockback", push: { back: 15, up: 3.5 }, stun: 40, heavy: true, style: 20 }) },
    hits: [],
  }),
  move({
    id: "gauntlets.suplex", name: "Horizon Suplex", frames: 48, cancelFrom: 36, holds: true,
    release: { at: 22, to: { x: 0, y: 0.4, z: -1.2 }, hit: punch(0, 1, ball(0, 1, 1), 30, { reaction: "slam", push: { back: 1, up: -18 }, stun: 50, heavy: true, style: 30 }) },
    hits: [punch(22, 26, arc(2.8, -180, 180, 0, 1.5), 10, { reaction: "knockback", push: { back: 5, up: 4 }, stun: 30, heavy: true, style: 10 })],
  }),
  // air
  move({
    id: "gauntlets.a1", name: "Sky Jab I", air: true, float: true, frames: 20, cancelFrom: 10, motion: [{ from: 0, to: 10, up: 0.3 }, { from: 10, to: 20, gravity: 0.25 }],
    hits: [punch(4, 7, arc(2, -45, 45, -0.8, 2.2), 6, { reaction: "juggle", push: { back: 0.5, up: 2.5 }, stun: 24 })],
  }),
  move({
    id: "gauntlets.a2", name: "Sky Jab II", air: true, float: true, frames: 20, cancelFrom: 10, motion: [{ from: 0, to: 10, up: 0.3 }, { from: 10, to: 20, gravity: 0.25 }],
    hits: [punch(4, 7, arc(2, -45, 45, -0.8, 2.2), 6, { reaction: "juggle", push: { back: 0.5, up: 2.5 }, stun: 24 })],
  }),
  move({
    id: "gauntlets.a3", name: "Sky Hook", air: true, float: true, frames: 22, cancelFrom: 11, motion: [{ from: 0, to: 11, up: 0.3 }, { from: 11, to: 22, gravity: 0.25 }],
    hits: [punch(5, 8, arc(2.1, -80, 40, -0.8, 2.2), 7, { reaction: "juggle", push: { back: 0.6, up: 2.5 }, stun: 26, sweep: "lr" })],
  }),
  move({
    id: "gauntlets.a4", name: "Sky Hammer", air: true, float: true, frames: 30, cancelFrom: 20, motion: [{ from: 0, to: 10, up: 0.3 }, { from: 10, to: 30, gravity: 0.6 }],
    hits: [punch(7, 11, arc(2.3, -60, 60, -1, 2.2), 14, { reaction: "knockback", push: { back: 7, up: -4 }, stun: 30, heavy: true, style: 16 })],
  }),
  move({
    id: "gauntlets.diveKick", name: "Falling Comet", air: true, frames: 40, cancelFrom: 28, trackUntil: 6, motion: [{ from: 0, to: 4, up: 1 }, { from: 4, to: 26, forward: 16, up: -12, stopOnHit: true }],
    hits: [punch(4, 26, ball(0.9, 0.2, 0.75), 14, { reaction: "knockback", push: { back: 7, up: -2 }, stun: 30, heavy: true, style: 16 })],
  }),
  move({
    id: "gauntlets.groundPound", name: "Earthshaker", air: true, frames: 90, cancelFrom: 90, motion: [{ from: 0, to: 8, up: 3 }, { from: 8, to: 90, up: -30 }],
    hits: [punch(8, 90, ball(0.4, 0.2, 1.1), 10, { reaction: "slam", push: { back: 1, up: -18 }, stun: 30, heavy: true, style: 10 })],
    landHit: punch(0, 4, arc(3.8, -180, 180, 0, 1.6), 22, { reaction: "knockback", push: { back: 7, up: 6 }, stun: 34, heavy: true, style: 20 }),
    landRecovery: 24,
  }),
  move({
    // cancelFrom 11 (just after the grab window, before the auto slam at 20): a heavy there is the air piledriver
    id: "gauntlets.airGrab", name: "Sky Grapple", air: true, float: true, frames: 36, cancelFrom: 11, trackUntil: 4, holds: true, motion: [{ from: 0, to: 20, up: 0.3 }],
    hits: [punch(4, 10, ball(1, 0.8, 0.8), 2, { reaction: "grab", push: { back: 0, up: 0 }, stun: 60, style: 5 })],
    release: { at: 20, to: { x: 0, y: -0.6, z: 1 }, hit: punch(0, 1, ball(0, 1, 1), 22, { reaction: "slam", push: { back: 1, up: -20 }, stun: 40, heavy: true, style: 25 }) },
  }),
  // heavy string (round 9): H H H, ender is a 360 spin punch that knocks everyone back and staggers the crowd
  move({
    id: "gauntlets.h1", name: "Dawn Crusher", frames: 34, cancelFrom: 22, motion: [{ from: 0, to: 8, forward: 4 }],
    hits: [punch(8, 12, arc(2.3, -50, 50, 0, 2.6), 18, { reaction: "flinch", push: { back: 2, up: 0 }, stun: 26, heavy: true, style: 14 })],
  }),
  move({
    id: "gauntlets.h2", name: "Dusk Crusher", frames: 36, cancelFrom: 24, motion: [{ from: 0, to: 8, forward: 4 }],
    hits: [punch(8, 12, arc(2.3, -50, 50, 0, 2.6), 20, { reaction: "flinch", push: { back: 2, up: 0 }, stun: 28, heavy: true, style: 16 })],
  }),
  move({
    id: "gauntlets.h3", name: "Solar Maelstrom", frames: 50, cancelFrom: 38,
    hits: [
      punch(9, 14, arc(2.7, -180, 180), 16, { reaction: "knockback", push: { back: 6, up: 1.5 }, stun: 30, heavy: true, style: 20 }),
      punch(22, 27, arc(2.9, -180, 180), 20, { reaction: "knockback", push: { back: 9, up: 3 }, stun: 34, heavy: true, style: 26, splash: { radius: 4.5, stun: 26, push: 4, damage: 4 } }),
    ],
  }),
  // light / heavy mixes: each a distinct move with its own identity
  move({
    id: "gauntlets.hl", name: "Dawn Follow", frames: 28, cancelFrom: 17, motion: [{ from: 0, to: 6, forward: 4 }],
    hits: [punch(6, 10, arc(2.1, -60, 60), 14, { push: { back: 2, up: 0 }, stun: 22, style: 12 })],
  }),
  move({
    id: "gauntlets.lh", name: "Dusk Cross", frames: 34, cancelFrom: 22, motion: [{ from: 0, to: 7, forward: 4 }],
    hits: [punch(7, 11, arc(2.4, -80, 80, 0, 2.4), 20, { reaction: "knockback", push: { back: 5, up: 2 }, stun: 30, heavy: true, style: 18 })],
  }),
  move({
    id: "gauntlets.llh", name: "Rising Haymaker", frames: 38, cancelFrom: 24, motion: [{ from: 0, to: 8, forward: 4 }],
    hits: [punch(8, 12, arc(2.5, -55, 55, 0, 2.8), 24, { reaction: "launch", push: { back: 2, up: 9 }, stun: 38, heavy: true, style: 20 })],
  }),
  move({
    id: "gauntlets.lllh", name: "Horizon Crusher", frames: 44, cancelFrom: 30, motion: [{ from: 0, to: 9, forward: 5 }],
    hits: [punch(9, 14, arc(2.7, -65, 65, 0, 2.6), 28, { reaction: "knockback", push: { back: 8, up: 3 }, stun: 34, heavy: true, style: 24 })],
  }),
  // heavy launcher (lock + away + heavy): bigger than Rising Sun, the hero follows the victim up
  move({
    id: "gauntlets.heavyLauncher", name: "Solar Ascension", frames: 42, cancelFrom: 28, follow: { at: 10, up: 17 },
    hits: [punch(8, 12, arc(2.4, -50, 50, 0, 2.8), 20, { reaction: "launch", push: { back: 0.4, up: 17 }, stun: 50, heavy: true, style: 22, splash: { radius: 3.5, stun: 20, push: 3, damage: 3 } })],
  }),
  // heavyToward (lock + toward + heavy): a charging heavy straight, bigger than Comet Straight
  move({
    id: "gauntlets.heavyToward", name: "Comet Crusher", frames: 44, cancelFrom: 30, trackUntil: 18, motion: [{ from: 3, to: 20, forward: 28, stopOnHit: true }],
    hits: [punch(4, 22, ball(1.3, 1.2, 0.95), 26, { reaction: "knockback", push: { back: 11, up: 2 }, stun: 34, heavy: true, style: 22 })],
  }),
  // air heavy: a two-fisted hammer, bigger than Sky Hammer
  move({
    id: "gauntlets.airHeavy", name: "Sky Crusher", air: true, float: true, frames: 34, cancelFrom: 24, motion: [{ from: 0, to: 11, up: 0.3 }, { from: 11, to: 34, gravity: 0.65 }],
    hits: [punch(9, 14, arc(2.6, -70, 70, -1, 2.4), 24, { reaction: "slam", push: { back: 6, up: -8 }, stun: 34, heavy: true, style: 22 })],
  }),
  // round 9 grapple: giant swing, sky toss, bowling, ground slam, human shield, air piledriver
  ...GRAPPLE_MOVES,
];

export const GAUNTLET_COMBOS: readonly ComboEdge[] = [
  { from: null, on: "attack", to: "gauntlets.j1", air: false },
  { from: "gauntlets.j1", on: "attack", to: "gauntlets.j2", air: false },
  { from: "gauntlets.j2", on: "attack", to: "gauntlets.j3", air: false },
  { from: "gauntlets.j3", on: "attack", to: "gauntlets.j4", air: false },
  { from: "gauntlets.j4", on: "attack", to: "gauntlets.j5", air: false },
  { from: "gauntlets.j5", on: "attack", to: "gauntlets.j6", air: false },
  { from: "gauntlets.straight", on: "attack", to: "gauntlets.j2", air: false },
  { from: "gauntlets.j1", on: "pause", to: "gauntlets.hundred", air: false },
  { from: "gauntlets.j2", on: "pause", to: "gauntlets.backfist", air: false },
  { from: null, on: "far", to: "gauntlets.straight", air: false },
  { from: "*", on: "toward", to: "gauntlets.straight", air: false },
  { from: "*", on: "away", to: "gauntlets.uppercut", air: false },
  { from: "*", on: "side", to: "gauntlets.grab", air: false },
  { from: "*", on: "grab", to: "gauntlets.grab", air: false },
  { from: null, on: "charge1", to: "gauntlets.haymaker", air: false },
  { from: null, on: "charge2", to: "gauntlets.haymaker2", air: false },
  // holding a grabbed enemy (Hold cancels from its 4th frame)
  { from: "gauntlets.hold", on: "attack", to: "gauntlets.throw", air: false },
  { from: "gauntlets.hold", on: "toward", to: "gauntlets.throw", air: false },
  { from: "gauntlets.hold", on: "side", to: "gauntlets.throw", air: false },
  { from: "gauntlets.hold", on: "away", to: "gauntlets.suplex", air: false },
  // air
  { from: null, on: "attack", to: "gauntlets.a1", air: true },
  { from: "gauntlets.a1", on: "attack", to: "gauntlets.a2", air: true },
  { from: "gauntlets.a2", on: "attack", to: "gauntlets.a3", air: true },
  { from: "gauntlets.a3", on: "attack", to: "gauntlets.a4", air: true },
  { from: "*", on: "toward", to: "gauntlets.diveKick", air: true },
  { from: "*", on: "away", to: "gauntlets.groundPound", air: true },
  { from: "*", on: "side", to: "gauntlets.airGrab", air: true },
  // heavy string H H H (round 9)
  { from: null, on: "heavy", to: "gauntlets.h1", air: false },
  { from: "gauntlets.h1", on: "heavy", to: "gauntlets.h2", air: false },
  { from: "gauntlets.h2", on: "heavy", to: "gauntlets.h3", air: false },
  // light / heavy mixes (round 11: a heavy branches off every light step): L H, L L H, L L L H (and after j4 / j5),
  // the finisher into the heavy ender, the pause branches, Comet Straight; H L, and H L H back into the heavy string
  ...heavyBranches({
    "gauntlets.lh": ["gauntlets.j1", "gauntlets.straight"],
    "gauntlets.llh": ["gauntlets.j2", "gauntlets.hundred"],
    "gauntlets.lllh": ["gauntlets.j3", "gauntlets.j4", "gauntlets.j5", "gauntlets.backfist"],
    "gauntlets.h3": ["gauntlets.j6"],
  }),
  { from: "gauntlets.h1", on: "attack", to: "gauntlets.hl", air: false },
  { from: "gauntlets.hl", on: "heavy", to: "gauntlets.h2", air: false },
  // lock-on heavy commands
  { from: "*", on: "heavyToward", to: "gauntlets.heavyToward", air: false },
  { from: "*", on: "heavyAway", to: "gauntlets.heavyLauncher", air: false },
  // air heavy: from neutral in the air or out of any air move past its cancel frame (air string ender)
  { from: "*", on: "heavy", to: "gauntlets.airHeavy", air: true },
  // round 9 grapple commands (holding a grab, the human shield, the air grab)
  ...GRAPPLE_COMBOS,
];

export const GAUNTLET_PROJECTILES: readonly ProjectileDef[] = [];

/** Timing windows (frames); a little snappier than the blade. */
export const GAUNTLET_TIMING = {
  buffer: 12,
  chainGrace: 10,
  pauseMin: 14,
  pauseMax: 45,
  farMin: 3.5,
  farMax: 9,
  charge1: 30,
  charge2: 75,
  floatBudget: 150,
} as const;

/** Moves the hero holds a grabbed enemy through. */
export const HOLD_MOVE = "gauntlets.hold";

/** What a thrown enemy does to whatever it crashes into. */
export const THROWN_HIT: HitDef = punch(0, 1, ball(0, 1, 1), 15, { reaction: "knockback", push: { back: 7, up: 3 }, stun: 30, heavy: true, style: 15 });
