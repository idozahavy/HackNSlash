import type { ComboEdge, HitDef, HitShape, MoveDef, ProjectileDef } from "../types";

/**
 * Blade moveset (decision round 5a: big set). Frame data is a first pass; tune it by feel.
 * The view derives its pose timing from these numbers (windup until the first hit's `from`,
 * swing through the active frames, recovery after), so retuning here keeps animation in sync.
 */

const arc = (rMax: number, a0: number, a1: number, y0 = 0.1, y1 = 2.1): HitShape => ({ kind: "arc", rMin: 0, rMax, a0, a1, y0, y1 });
const ball = (z: number, y: number, r: number): HitShape => ({ kind: "sphere", at: { x: 0, y, z }, r });

/** Common slash: flinch, small push. */
const slash = (from: number, to: number, shape: HitShape, damage: number, extra: Partial<HitDef> = {}): HitDef => ({
  from, to, shape, damage, reaction: "flinch", push: { back: 1.5, up: 0 }, stun: 20, style: 10, ...extra,
});

const move = (m: Omit<MoveDef, "weapon" | "anim" | "air"> & Partial<Pick<MoveDef, "anim" | "air">>): MoveDef => ({
  weapon: "blade", anim: m.id, air: false, ...m,
});

export const BLADE_MOVES: readonly MoveDef[] = [
  // ground string: attack x4
  move({ id: "blade.s1", name: "Dusk Cut", frames: 26, cancelFrom: 13, motion: [{ from: 0, to: 7, forward: 3.5 }], hits: [slash(6, 10, arc(2.3, -80, 70), 10)] }),
  move({ id: "blade.s2", name: "Return Cut", frames: 26, cancelFrom: 13, motion: [{ from: 0, to: 7, forward: 3.5 }], hits: [slash(6, 10, arc(2.3, -70, 80), 10)] }),
  move({ id: "blade.s3", name: "Rising Cut", frames: 28, cancelFrom: 15, motion: [{ from: 0, to: 8, forward: 4 }], hits: [slash(7, 11, arc(2.4, -60, 60, 0.1, 2.6), 12, { push: { back: 2, up: 2.5 }, stun: 24 })] }),
  move({
    id: "blade.s4", name: "Sunset Cleave", frames: 44, cancelFrom: 30, motion: [{ from: 2, to: 10, forward: 6 }],
    hits: [slash(10, 15, arc(2.8, -120, 120), 24, { reaction: "knockback", push: { back: 10, up: 4 }, stun: 34, heavy: true, style: 25 })],
  }),
  // KH gap-closer: unlocked attack at a far target
  move({
    id: "blade.lunge", name: "Dusk Rush", frames: 34, cancelFrom: 22, trackUntil: 16, motion: [{ from: 2, to: 19, forward: 22, stopOnHit: true }],
    hits: [slash(5, 21, ball(1.1, 1.0, 1.1), 12, { push: { back: 2.5, up: 0 }, stun: 22, style: 12 })],
  }),
  // pause branches: s1 . attack / s1 s2 . attack
  move({
    id: "blade.sweep", name: "Crescent Sweep", frames: 46, cancelFrom: 34,
    hits: [
      slash(8, 14, arc(2.7, -180, 180), 12, { reaction: "knockback", push: { back: 4, up: 1.5 }, stun: 26, style: 18 }),
      slash(20, 26, arc(2.9, -180, 180), 14, { reaction: "knockback", push: { back: 7, up: 3 }, stun: 30, heavy: true, style: 20 }),
    ],
  }),
  move({
    id: "blade.flurry", name: "Star Flurry", frames: 64, cancelFrom: 56, motion: [{ from: 8, to: 44, forward: 1.5 }],
    hits: [
      slash(8, 44, ball(1.5, 1.1, 1.0), 3, { every: 4, push: { back: 0.2, up: 0 }, stun: 12, style: 3 }),
      slash(48, 52, ball(1.6, 1.1, 1.1), 14, { reaction: "knockback", push: { back: 8, up: 1 }, stun: 30, heavy: true, style: 15 }),
    ],
  }),
  // lock-on commands
  move({
    id: "blade.thrust", name: "Comet Thrust", frames: 40, cancelFrom: 28, trackUntil: 16, motion: [{ from: 3, to: 19, forward: 26, stopOnHit: true }],
    hits: [slash(4, 21, ball(1.3, 1.1, 0.95), 18, { reaction: "knockback", push: { back: 9, up: 1.5 }, stun: 28, heavy: true, style: 18 })],
  }),
  move({
    id: "blade.launcher", name: "Rising Moon", frames: 40, cancelFrom: 26, follow: { at: 12, up: 13.5 },
    hits: [slash(7, 12, arc(2.2, -45, 45, 0, 2.6), 14, { reaction: "launch", push: { back: 0.4, up: 13.5 }, stun: 45, style: 15 })],
  }),
  move({ id: "blade.throw", name: "Orbit Blade", frames: 32, cancelFrom: 20, spawn: { at: 9, kind: "bladeThrow" }, hits: [] }),
  // charge: hold attack past the move it started, release at level 1 / 2
  move({
    id: "blade.charge", name: "Eclipse Breaker", frames: 46, cancelFrom: 34, motion: [{ from: 4, to: 12, forward: 5 }],
    hits: [slash(12, 17, arc(2.8, -35, 35, 0, 3), 34, { reaction: "stagger", push: { back: 3, up: 0 }, stun: 60, heavy: true, breaksGuard: true, style: 30 })],
  }),
  move({
    id: "blade.wave", name: "Horizon Wave", anim: "blade.charge", frames: 54, cancelFrom: 40, motion: [{ from: 4, to: 12, forward: 5 }], spawn: { at: 15, kind: "wave" },
    hits: [slash(12, 17, arc(2.8, -35, 35, 0, 3), 30, { reaction: "stagger", push: { back: 3, up: 0 }, stun: 60, heavy: true, breaksGuard: true, style: 30 })],
  }),
  // air string: attack x3, hangs in the air
  move({
    id: "blade.a1", name: "Night Arc", air: true, float: true, frames: 24, cancelFrom: 12, motion: [{ from: 0, to: 12, up: 0.3 }, { from: 12, to: 24, gravity: 0.25 }],
    hits: [slash(5, 9, arc(2.3, -80, 70, -0.8, 2.2), 9, { reaction: "juggle", push: { back: 0.6, up: 2.5 }, stun: 26 })],
  }),
  move({
    id: "blade.a2", name: "Night Arc II", air: true, float: true, frames: 24, cancelFrom: 12, motion: [{ from: 0, to: 12, up: 0.3 }, { from: 12, to: 24, gravity: 0.25 }],
    hits: [slash(5, 9, arc(2.3, -70, 80, -0.8, 2.2), 9, { reaction: "juggle", push: { back: 0.6, up: 2.5 }, stun: 26 })],
  }),
  move({
    id: "blade.a3", name: "Meteor Fall", air: true, float: true, frames: 32, cancelFrom: 22, motion: [{ from: 0, to: 12, up: 0.3 }, { from: 12, to: 32, gravity: 0.6 }],
    hits: [slash(7, 11, arc(2.5, -100, 100, -1, 2.2), 16, { reaction: "knockback", push: { back: 8, up: -3 }, stun: 30, heavy: true, style: 18 })],
  }),
  move({
    id: "blade.airSpin", name: "Whirling Star", air: true, float: true, frames: 42, cancelFrom: 34, motion: [{ from: 0, to: 36, forward: 5, up: 0.3 }],
    hits: [slash(6, 34, arc(2.2, -180, 180, -0.8, 2.0), 4, { every: 5, reaction: "juggle", push: { back: 0.5, up: 2 }, stun: 22, style: 4 })],
  }),
  move({
    id: "blade.plunge", name: "Falling Star", air: true, frames: 90, cancelFrom: 90, motion: [{ from: 0, to: 6, up: 2 }, { from: 6, to: 90, up: -28 }],
    hits: [slash(6, 90, ball(0.6, 0.2, 1.1), 12, { reaction: "slam", push: { back: 1, up: -18 }, stun: 30, heavy: true, style: 12 })],
    landHit: slash(0, 4, arc(3.2, -180, 180, 0, 1.5), 20, { reaction: "knockback", push: { back: 6, up: 5 }, stun: 30, heavy: true, style: 18 }),
    landRecovery: 22,
  }),
];

export const BLADE_COMBOS: readonly ComboEdge[] = [
  { from: null, on: "attack", to: "blade.s1", air: false },
  { from: null, on: "far", to: "blade.lunge", air: false },
  { from: "blade.s1", on: "attack", to: "blade.s2", air: false },
  { from: "blade.s2", on: "attack", to: "blade.s3", air: false },
  { from: "blade.s3", on: "attack", to: "blade.s4", air: false },
  { from: "blade.lunge", on: "attack", to: "blade.s2", air: false },
  { from: "blade.thrust", on: "attack", to: "blade.s2", air: false },
  { from: "blade.s1", on: "pause", to: "blade.sweep", air: false },
  { from: "blade.s2", on: "pause", to: "blade.flurry", air: false },
  { from: "*", on: "toward", to: "blade.thrust", air: false },
  { from: "*", on: "away", to: "blade.launcher", air: false },
  { from: "*", on: "side", to: "blade.throw", air: false },
  { from: null, on: "charge1", to: "blade.charge", air: false },
  { from: null, on: "charge2", to: "blade.wave", air: false },
  { from: null, on: "attack", to: "blade.a1", air: true },
  { from: "blade.a1", on: "attack", to: "blade.a2", air: true },
  { from: "blade.a2", on: "attack", to: "blade.a3", air: true },
  { from: "*", on: "toward", to: "blade.airSpin", air: true },
  { from: "*", on: "away", to: "blade.plunge", air: true },
];

export const BLADE_PROJECTILES: readonly ProjectileDef[] = [
  {
    kind: "bladeThrow", speed: 20, life: 70, radius: 1.3, seek: { hover: 45, returns: true }, pierce: true,
    hit: slash(0, 0, ball(0, 0, 1.3), 4, { every: 6, reaction: "juggle", push: { back: 0.3, up: 1.5 }, stun: 16, style: 4 }),
  },
  {
    kind: "wave", speed: 16, life: 50, radius: 1.2, ground: true, pierce: true,
    hit: slash(0, 0, ball(0, 0.5, 1.2), 20, { reaction: "knockback", push: { back: 5, up: 5 }, stun: 30, heavy: true, style: 15 }),
  },
];

/** Timing windows for the combo graph, in frames (first pass). */
export const COMBO_TIMING = {
  /** Attack buffered up to this many frames before a move's cancel frame still counts. */
  buffer: 12,
  /** After a string move ends: tap within `chainGrace` continues the string. */
  chainGrace: 10,
  /** Tap after a pause of pauseMin..pauseMax frames following a string move takes the pause branch. */
  pauseMin: 14,
  pauseMax: 45,
  /** Unlocked attack at a target this far away becomes the gap-closer ("far"). */
  farMin: 3.5,
  farMax: 9,
  /** Frames in the charge stance for level 1 / level 2. */
  charge1: 30,
  charge2: 75,
  /** Float frames per jump (air hang budget); landing refills it. */
  floatBudget: 150,
} as const;
