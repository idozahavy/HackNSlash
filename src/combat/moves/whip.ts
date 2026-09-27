import { heavyBranches } from "../combo";
import type { ComboEdge, HitDef, HitShape, MoveDef, ProjectileDef } from "../types";

/**
 * Whip moveset (decision round 9: big set, crowd-control focus; the user revises it after trying it).
 * Same conventions as blade.ts: frame data is a first pass, the view derives pose timing and the lash
 * curve from it, anim keys = move ids.
 *
 * The whip trades startup for reach: its lashes connect 2-4 frames later than the blade's cuts but hit
 * 5-6 m out (the blade reaches ~2.5 m), and most of them sweep wide arcs that catch a whole group. Its
 * signature is moving bodies around: pulling one enemy in, reeling the hero to one, piling a group up.
 *
 * Inputs ("lock" = locked on, stick relative to the target; same command slots as the other weapons; H = heavy):
 * - attack x5 ........................ Dusk Lash, Night Lash, Star Crack, Twilight Figure, Sunset Crack (finisher)
 * - l1, pause, attack ................ Orbit Lash: 360 spin lash, two turns, knocks the ring back
 * - l1 l2, pause, attack ............. Nightfall Gather: wide lash that drags everything it catches into a
 *                                       pile in front of the hero, then cracks the pile
 * - lock + toward + attack / far ...... Comet Lash: dash in cracking the lash ahead, stops as it lands (gap-closer)
 * - lock + side + attack ............. Horizon Lash: a flat 220 degree sweep at full reach
 * - lock + away + attack ............. Moonrise Lash: yank the target in and up (launcher; hold to follow)
 * - hold attack, release ............. Eclipse Crack (lvl 1, long straight crack) / Eclipse Tempest (lvl 2, 360);
 *                                       both break guards and stagger the crowd
 * - air: attack x3 ................... Sky Lash I / II, Meteor Crack
 * - air: lock + toward / away ........ Nebula Whirl (air 360 spin lash)
 * - heavy x3 ......................... Dusk Rend, Night Rend, Twilight Cyclone (360 ender, knockback + splash)
 * - a heavy off any light step ....... Dusk Hook (pull + slam) after l1 / Comet / Horizon, Rising Star Lash (launch)
 *                                       after l2 / Orbit, Starfall Scourge after l3 / l4 / Gather, Twilight Cyclone
 *                                       after the finisher; H L = Night Flick, H L H = Night Rend
 * - lock + toward + H ................ Comet Tether: latch on and reel the hero to the target, strike on arrival
 * - lock + side + H .................. Dusk Snare: pull the target to the hero (a brute is too heavy: the hero is
 *                                       reeled to it instead)
 * - lock + away + H .................. Lunar Noose (heavy launcher)
 * - air: H ........................... Meteor Scourge (slam); air: lock + toward + H = Sky Tether (air reel),
 *                                       air: lock + side + H = Sky Snare (air pull)
 * Round 11 (decision "Whip / scythe commands"): the pulls and the reel moved from light to lock + direction +
 * heavy; the light lock commands became blade-style strikes; the old heavy dash (Comet Reaver) is gone.
 */

const arc = (rMax: number, a0: number, a1: number, y0 = 0, y1 = 2.2, rMin = 0): HitShape => ({ kind: "arc", rMin, rMax, a0, a1, y0, y1 });

/** Common lash: flinch, small push. */
const lash = (from: number, to: number, shape: HitShape, damage: number, extra: Partial<HitDef> = {}): HitDef => ({
  from, to, shape, damage, reaction: "flinch", push: { back: 1.2, up: 0 }, stun: 22, style: 9, ...extra,
});

/** The whip's latch for reels (Comet Tether and kin): a long narrow crack that only hooks, the arrival strike does the damage. */
const latch = (from: number, to: number, reach: number, y0 = -0.5, y1 = 3): HitDef =>
  lash(from, to, arc(reach, -9, 9, y0, y1), 3, { push: { back: 0, up: 0 }, stun: 34, style: 4, reel: { frames: 20, gap: 0.5 } });

const move = (m: Omit<MoveDef, "weapon" | "anim" | "air"> & Partial<Pick<MoveDef, "anim" | "air">>): MoveDef => ({
  weapon: "whip", anim: m.id, air: false, ...m,
});

const AIR_HANG = [{ from: 0, to: 12, up: 0.3 }, { from: 12, to: 24, gravity: 0.25 }];

/** Target kinds too heavy to drag: a pull on them reels the hero in instead (DMC4 Snatch / Hell Hound). */
export const PULL_ANCHORED: ReadonlySet<string> = new Set(["brute"]);

export const WHIP_MOVES: readonly MoveDef[] = [
  // ground string: attack x5, alternating sweeps, a straight crack, a figure-eight and a 240 degree finisher
  move({ id: "whip.l1", name: "Dusk Lash", frames: 28, cancelFrom: 15, motion: [{ from: 0, to: 5, forward: 2 }], hits: [lash(8, 12, arc(5.5, -40, 70), 8, { sweep: "rl" })] }),
  move({ id: "whip.l2", name: "Night Lash", frames: 28, cancelFrom: 15, motion: [{ from: 0, to: 5, forward: 2 }], hits: [lash(8, 12, arc(5.5, -70, 40), 8, { sweep: "lr" })] }),
  move({
    id: "whip.l3", name: "Star Crack", frames: 30, cancelFrom: 17, motion: [{ from: 0, to: 6, forward: 2.5 }],
    hits: [lash(10, 13, arc(6.2, -14, 14, -0.2, 3), 12, { push: { back: 2, up: 0 }, stun: 26, style: 11 })],
  }),
  move({
    id: "whip.l4", name: "Twilight Figure", frames: 32, cancelFrom: 20,
    hits: [lash(7, 10, arc(5, -80, 20), 6, { stun: 20, style: 7, sweep: "rl" }), lash(14, 17, arc(5, -20, 80), 6, { stun: 22, style: 7, sweep: "lr" })],
  }),
  move({
    id: "whip.l5", name: "Sunset Crack", frames: 46, cancelFrom: 32, motion: [{ from: 2, to: 8, forward: 3 }],
    hits: [lash(11, 16, arc(6, -120, 120), 20, { reaction: "knockback", push: { back: 8, up: 3 }, stun: 34, heavy: true, style: 24, splash: { radius: 3.5, stun: 22, push: 3.5, damage: 3 }, sweep: "rl" })],
  }),
  // pause branches: l1 . attack = 360 spin lash, l1 l2 . attack = group snap
  move({
    id: "whip.spin", name: "Orbit Lash", frames: 56, cancelFrom: 42,
    hits: [
      lash(10, 30, arc(5, -180, 180), 5, { every: 10, push: { back: 1.5, up: 0 }, stun: 20, style: 6 }),
      lash(32, 36, arc(5.5, -180, 180), 12, { reaction: "knockback", push: { back: 6, up: 2.5 }, stun: 30, heavy: true, style: 18 }),
    ],
  }),
  move({
    id: "whip.gather", name: "Nightfall Gather", frames: 52, cancelFrom: 38,
    hits: [
      lash(12, 16, arc(6, -100, 100, 0, 2.4), 6, { reaction: "stagger", push: { back: 0, up: 0 }, stun: 46, style: 12, pull: { to: 2.4, frames: 12, spread: 0.9 }, sweep: "rl" }),
      lash(30, 34, arc(3.8, -50, 50), 14, { reaction: "knockback", push: { back: 5, up: 4 }, stun: 32, heavy: true, style: 18, splash: { radius: 3, stun: 20, push: 3, damage: 3 } }),
    ],
  }),
  // lock-on commands
  move({
    id: "whip.zip", name: "Comet Tether", frames: 38, cancelFrom: 26, trackUntil: 8,
    hits: [latch(6, 9, 8.5), lash(12, 16, arc(2.4, -70, 70), 14, { reaction: "knockback", push: { back: 7, up: 2 }, stun: 30, heavy: true, style: 16, sweep: "lr" })],
  }),
  move({
    id: "whip.snatch", name: "Dusk Snare", frames: 34, cancelFrom: 22,
    hits: [lash(8, 12, arc(7.5, -10, 10, -0.5, 3), 5, { push: { back: 0, up: 0 }, stun: 38, style: 12, pull: { to: 1.5, frames: 10 } })],
  }),
  move({
    id: "whip.launcher", name: "Moonrise Lash", frames: 40, cancelFrom: 26, follow: { at: 13, up: 13.5 },
    hits: [lash(8, 12, arc(4.5, -20, 20, 0, 3), 12, { reaction: "launch", push: { back: 0, up: 13.5 }, stun: 45, style: 15, pull: { to: 1.6, frames: 6 } })],
  }),
  // round 11 blade-style lock commands: a dashing crack (toward / far) and a wide flat sweep (side)
  move({
    id: "whip.lunge", name: "Comet Lash", frames: 38, cancelFrom: 26, trackUntil: 12, motion: [{ from: 2, to: 16, forward: 20, stopOnHit: true }],
    hits: [lash(5, 16, arc(4.2, -22, 22, -0.2, 2.6), 13, { reaction: "knockback", push: { back: 6, up: 1.5 }, stun: 28, heavy: true, style: 16 })],
  }),
  move({
    id: "whip.sweep", name: "Horizon Lash", frames: 36, cancelFrom: 22, motion: [{ from: 0, to: 6, forward: 2 }],
    hits: [lash(9, 15, arc(5.6, -110, 110), 11, { push: { back: 3, up: 0 }, stun: 26, style: 12, sweep: "rl" })],
  }),
  // charge: hold attack past the move it started, release at level 1 / 2
  move({
    id: "whip.charge", name: "Eclipse Crack", frames: 48, cancelFrom: 36,
    hits: [lash(12, 16, arc(7, -12, 12, -0.3, 3), 30, { reaction: "stagger", push: { back: 3, up: 0 }, stun: 60, heavy: true, breaksGuard: true, style: 30, splash: { radius: 4, stun: 26, push: 4, damage: 4 } })],
  }),
  move({
    id: "whip.charge2", name: "Eclipse Tempest", frames: 56, cancelFrom: 42,
    hits: [lash(13, 19, arc(6.5, -180, 180), 34, { reaction: "knockback", push: { back: 10, up: 4 }, stun: 40, heavy: true, breaksGuard: true, style: 34, splash: { radius: 4.5, stun: 26, push: 4, damage: 5 } })],
  }),
  // air string: attack x3, hangs in the air
  move({ id: "whip.a1", name: "Sky Lash", air: true, float: true, frames: 24, cancelFrom: 12, motion: AIR_HANG, hits: [lash(6, 10, arc(5, -40, 60, -1.6, 2.2), 7, { reaction: "juggle", push: { back: 0.5, up: 2.5 }, stun: 26, sweep: "rl" })] }),
  move({ id: "whip.a2", name: "Sky Lash II", air: true, float: true, frames: 24, cancelFrom: 12, motion: AIR_HANG, hits: [lash(6, 10, arc(5, -60, 40, -1.6, 2.2), 7, { reaction: "juggle", push: { back: 0.5, up: 2.5 }, stun: 26, sweep: "lr" })] }),
  move({
    id: "whip.a3", name: "Meteor Crack", air: true, float: true, frames: 32, cancelFrom: 22, motion: [{ from: 0, to: 12, up: 0.3 }, { from: 12, to: 32, gravity: 0.6 }],
    hits: [lash(8, 12, arc(5.5, -25, 25, -3, 2), 14, { reaction: "knockback", push: { back: 7, up: -4 }, stun: 30, heavy: true, style: 16 })],
  }),
  move({
    id: "whip.airSpin", name: "Nebula Whirl", air: true, float: true, frames: 40, cancelFrom: 32, motion: [{ from: 0, to: 34, up: 0.3 }],
    hits: [lash(6, 30, arc(4.8, -180, 180, -1.6, 2), 4, { every: 6, reaction: "juggle", push: { back: 0.4, up: 2 }, stun: 22, style: 4 })],
  }),
  move({
    id: "whip.airZip", name: "Sky Tether", air: true, float: true, frames: 34, cancelFrom: 22, trackUntil: 7, motion: [{ from: 0, to: 34, up: 0.3 }],
    hits: [latch(5, 8, 8, -3, 3), lash(11, 15, arc(2.3, -60, 60, -1, 2), 12, { reaction: "juggle", push: { back: 1.5, up: 3 }, stun: 30, heavy: true, style: 14, sweep: "lr" })],
  }),
  move({
    id: "whip.airSnatch", name: "Sky Snare", air: true, float: true, frames: 32, cancelFrom: 20, motion: [{ from: 0, to: 32, up: 0.3 }],
    hits: [lash(6, 10, arc(7, -10, 10, -3.5, 3), 5, { reaction: "juggle", push: { back: 0, up: 1.5 }, stun: 36, style: 12, pull: { to: 1.4, frames: 10 } })],
  }),
  // heavy string H H H (round 9): a heavy straight crack, a heavy flat sweep, then a two-turn 360 ender
  move({
    id: "whip.h1", name: "Dusk Rend", frames: 40, cancelFrom: 26, motion: [{ from: 0, to: 8, forward: 2.5 }],
    hits: [lash(11, 15, arc(6.2, -16, 16, -0.2, 3.2), 18, { push: { back: 2, up: 0 }, stun: 28, heavy: true, style: 14 })],
  }),
  move({
    id: "whip.h2", name: "Night Rend", frames: 42, cancelFrom: 28, motion: [{ from: 0, to: 8, forward: 2.5 }],
    hits: [lash(11, 15, arc(5.8, -90, 90), 20, { push: { back: 2, up: 0 }, stun: 30, heavy: true, style: 16, sweep: "rl" })],
  }),
  move({
    id: "whip.h3", name: "Twilight Cyclone", frames: 56, cancelFrom: 42,
    hits: [
      lash(11, 17, arc(5.5, -180, 180), 16, { reaction: "knockback", push: { back: 6, up: 1.5 }, stun: 30, heavy: true, style: 20 }),
      lash(25, 31, arc(6, -180, 180), 20, { reaction: "knockback", push: { back: 9, up: 3 }, stun: 34, heavy: true, style: 26, splash: { radius: 4.5, stun: 26, push: 4, damage: 4 } }),
    ],
  }),
  // light / heavy mixes
  move({
    id: "whip.lh", name: "Dusk Hook", frames: 38, cancelFrom: 24,
    hits: [lash(9, 13, arc(5.5, -40, 40), 16, { reaction: "slam", push: { back: 0, up: -8 }, stun: 34, heavy: true, style: 18, pull: { to: 1.8, frames: 8 } })],
  }),
  move({
    id: "whip.llh", name: "Rising Star Lash", frames: 40, cancelFrom: 26,
    hits: [lash(10, 14, arc(5, -30, 30, 0, 3.4), 22, { reaction: "launch", push: { back: 1, up: 9 }, stun: 38, heavy: true, style: 20 })],
  }),
  move({
    id: "whip.lllh", name: "Starfall Scourge", frames: 46, cancelFrom: 32, motion: [{ from: 0, to: 9, forward: 3 }],
    hits: [lash(11, 16, arc(6.5, -30, 30, -0.2, 3.2), 28, { reaction: "knockback", push: { back: 8, up: 3 }, stun: 34, heavy: true, style: 24 })],
  }),
  move({ id: "whip.hl", name: "Night Flick", frames: 28, cancelFrom: 16, hits: [lash(6, 9, arc(5.5, -45, 45), 12, { stun: 22, style: 12, sweep: "lr" })] }),
  // heavy launcher (lock + away + heavy): hooks the target in and hoists it higher; the hero follows on a held heavy
  move({
    id: "whip.heavyLauncher", name: "Lunar Noose", frames: 44, cancelFrom: 30, follow: { at: 11, up: 17 },
    hits: [lash(9, 14, arc(5, -25, 25, 0, 3), 20, { reaction: "launch", push: { back: 0, up: 17 }, stun: 50, heavy: true, style: 22, splash: { radius: 3.5, stun: 20, push: 3, damage: 3 }, pull: { to: 1.6, frames: 7 } })],
  }),
  // air heavy: a downward crack that slams
  move({
    id: "whip.airHeavy", name: "Meteor Scourge", air: true, float: true, frames: 36, cancelFrom: 26, motion: [{ from: 0, to: 12, up: 0.3 }, { from: 12, to: 36, gravity: 0.7 }],
    hits: [lash(9, 14, arc(5.5, -35, 35, -3.5, 2), 22, { reaction: "slam", push: { back: 5, up: -8 }, stun: 34, heavy: true, style: 22 })],
  }),
];

export const WHIP_COMBOS: readonly ComboEdge[] = [
  { from: null, on: "attack", to: "whip.l1", air: false },
  { from: "whip.l1", on: "attack", to: "whip.l2", air: false },
  { from: "whip.l2", on: "attack", to: "whip.l3", air: false },
  { from: "whip.l3", on: "attack", to: "whip.l4", air: false },
  { from: "whip.l4", on: "attack", to: "whip.l5", air: false },
  { from: "whip.l1", on: "pause", to: "whip.spin", air: false },
  { from: "whip.l2", on: "pause", to: "whip.gather", air: false },
  // lock-on commands (and the unlocked gap-closer), then the string carries on from its second lash
  { from: null, on: "far", to: "whip.lunge", air: false },
  { from: "*", on: "toward", to: "whip.lunge", air: false },
  { from: "*", on: "side", to: "whip.sweep", air: false },
  { from: "*", on: "away", to: "whip.launcher", air: false },
  { from: "whip.lunge", on: "attack", to: "whip.l2", air: false },
  { from: "whip.sweep", on: "attack", to: "whip.l2", air: false },
  { from: "whip.zip", on: "attack", to: "whip.l2", air: false },
  { from: "whip.snatch", on: "attack", to: "whip.l2", air: false },
  { from: null, on: "charge1", to: "whip.charge", air: false },
  { from: null, on: "charge2", to: "whip.charge2", air: false },
  // air
  { from: null, on: "attack", to: "whip.a1", air: true },
  { from: "whip.a1", on: "attack", to: "whip.a2", air: true },
  { from: "whip.a2", on: "attack", to: "whip.a3", air: true },
  { from: "*", on: "toward", to: "whip.airSpin", air: true },
  { from: "*", on: "away", to: "whip.airSpin", air: true },
  { from: "whip.airZip", on: "attack", to: "whip.a2", air: true },
  { from: "whip.airSnatch", on: "attack", to: "whip.a2", air: true },
  // heavy string H H H (round 9)
  { from: null, on: "heavy", to: "whip.h1", air: false },
  { from: "whip.h1", on: "heavy", to: "whip.h2", air: false },
  { from: "whip.h2", on: "heavy", to: "whip.h3", air: false },
  // H L, and H L H back into the heavy string
  { from: "whip.h1", on: "attack", to: "whip.hl", air: false },
  { from: "whip.hl", on: "heavy", to: "whip.h2", air: false },
  // round 11: a heavy branches off every light step (string, pause branches, the lock strikes)
  ...heavyBranches({
    "whip.lh": ["whip.l1", "whip.lunge", "whip.sweep"],
    "whip.llh": ["whip.l2", "whip.spin"],
    "whip.lllh": ["whip.l3", "whip.l4", "whip.gather"],
    "whip.h3": ["whip.l5"],
  }),
  // lock-on heavy commands (round 11: the reel and the pull live here)
  { from: "*", on: "heavyToward", to: "whip.zip", air: false },
  { from: "*", on: "heavySide", to: "whip.snatch", air: false },
  { from: "*", on: "heavyAway", to: "whip.heavyLauncher", air: false },
  // air heavy: from neutral in the air or out of any air move past its cancel frame; lock + toward / side = reel / pull
  { from: "*", on: "heavy", to: "whip.airHeavy", air: true },
  { from: "*", on: "heavyToward", to: "whip.airZip", air: true },
  { from: "*", on: "heavySide", to: "whip.airSnatch", air: true },
];

export const WHIP_PROJECTILES: readonly ProjectileDef[] = [];

/** Timing windows (frames). The gap-closer starts past the lash's own reach (the blade's starts at 3.5 m). */
export const WHIP_TIMING = {
  buffer: 12,
  chainGrace: 10,
  pauseMin: 14,
  pauseMax: 45,
  farMin: 6,
  farMax: 9,
  charge1: 30,
  charge2: 75,
  floatBudget: 150,
} as const;

/** Reel (the hero flying to a latched target): top speed, m/s, and the height of its arc at mid-flight, m. */
export const REEL_SPEED = 30;
export const REEL_HOP = 0.8;
