import { heavyBranches } from "../combo";
import type { ComboEdge, HitDef, HitShape, MoveDef, ProjectileDef, Vec3 } from "../types";

/**
 * Scythe moveset (decision round 9: big set, crowd-control focus; the user revises after trying it).
 * Same conventions as blade.ts: frame data is a first pass, the view derives pose timing from it, anim
 * keys = move ids. The scythe is the slow, wide weapon: every light swing is a 180-220 degree front arc
 * with ~3.2 m reach (blade: ~150 degrees, 2.3 m), startup 8 frames (blade 6), and the crowd tools are a
 * hook that drags a group in, a full-circle reap and a thrown scythe that orbits the lock target (round 11; the
 * hero when unlocked).
 *
 * Inputs ("lock" = locked on, stick relative to the target; H = heavy / RMB):
 * - attack x4 ................ Dusk Reap, Night Reap, Harvest Moon (rising), Sunset Requiem (220 degree finisher, splash)
 * - s1, pause, attack ........ Eclipse Reap: two full-circle spins (360)
 * - s1 s2, pause, attack ..... Orbit Reaper: the scythe is thrown and circles the lock target (unlocked: the hero)
 *                              ~2.5 s, hitting whoever comes close (round 11: the hook's old pause slot)
 * - lock + toward / far ...... Comet Reap: dash in, wide arc on arrival (gap-closer)
 * - lock + away .............. Rising Crescent launcher (hold attack to follow)
 * - lock + side .............. Horizon Reap: one flat 260 degree sweep (round 11)
 * - hold attack, release ..... Eclipse Harvest (lvl 1, overhead 200 degree slam, breaks guards) / Grim Eclipse (lvl 2, double 360)
 * - air: attack x3 ........... Night Scythe I / II, Falling Crescent
 * - air: lock + toward ....... Star Wheel air spin (360 multi-hit)
 * - air: lock + away ......... Reaper's Fall plunge (360 landing reap, splash)
 * - H H H .................... Dusk Harvest, Night Harvest, Twilight Reaping (two 360 spins, knockback + splash)
 * - L H / L L H / L L L H .... Crescent Reversal, Rising Harvest (launch), Requiem Cleave; round 11: a heavy off any
 *                              light step (Comet / Horizon Reap -> Crescent Reversal, Eclipse Reap -> Rising Harvest,
 *                              the finisher -> Twilight Reaping)
 * - H L ...................... Night Sickle (H L H = Night Harvest)
 * - lock + away + H .......... Moonrise Harvest (heavy launcher, hold heavy to follow)
 * - lock + toward + H ........ Comet Harvest (charging heavy)
 * - lock + side + H .......... Harvest Hook: hooks everything in a 200 degree arc, yanks it in, then cuts the pile
 * - air: H ................... Eclipse Fall (air heavy slam)
 */

const arc = (rMax: number, a0: number, a1: number, y0 = 0.1, y1 = 2.3): HitShape => ({ kind: "arc", rMin: 0, rMax, a0, a1, y0, y1 });
const ball = (z: number, y: number, r: number): HitShape => ({ kind: "sphere", at: { x: 0, y, z }, r });

/** Common reap: flinch, small push (a bit more than the blade: the scythe is heavier). */
const reap = (from: number, to: number, shape: HitShape, damage: number, extra: Partial<HitDef> = {}): HitDef => ({
  from, to, shape, damage, reaction: "flinch", push: { back: 1.8, up: 0 }, stun: 24, style: 11, ...extra,
});

const move = (m: Omit<MoveDef, "weapon" | "anim" | "air"> & Partial<Pick<MoveDef, "anim" | "air">>): MoveDef => ({
  weapon: "scythe", anim: m.id, air: false, ...m,
});

/** Hook-and-drag tuning: victims end `to` m from the hero; their bearing off the facing shrinks by `bunch`. */
export const HOOK = { to: 1.6, frames: 12, bunch: 0.45 } as const;

const AIR_HANG = (end: number, at: number) => [{ from: 0, to: at, up: 0.3 }, { from: at, to: end, gravity: 0.25 }];

export const SCYTHE_MOVES: readonly MoveDef[] = [
  // ground string: attack x4, every swing a wide front arc
  move({ id: "scythe.s1", name: "Dusk Reap", frames: 30, cancelFrom: 16, motion: [{ from: 0, to: 8, forward: 3 }], hits: [reap(8, 13, arc(3.2, -100, 80), 11, { sweep: "rl" })] }),
  move({ id: "scythe.s2", name: "Night Reap", frames: 30, cancelFrom: 16, motion: [{ from: 0, to: 8, forward: 3 }], hits: [reap(8, 13, arc(3.2, -80, 100), 11, { sweep: "lr" })] }),
  move({
    id: "scythe.s3", name: "Harvest Moon", frames: 34, cancelFrom: 19, motion: [{ from: 0, to: 9, forward: 3.5 }],
    hits: [reap(9, 14, arc(3.3, -110, 110, 0.1, 2.8), 13, { push: { back: 2, up: 2.5 }, stun: 26, style: 12, sweep: "rl" })],
  }),
  move({
    id: "scythe.s4", name: "Sunset Requiem", frames: 50, cancelFrom: 34, motion: [{ from: 2, to: 12, forward: 5 }],
    hits: [reap(12, 19, arc(3.5, -110, 110), 24, { reaction: "knockback", push: { back: 9, up: 3.5 }, stun: 34, heavy: true, style: 26, splash: { radius: 3.5, stun: 22, push: 3.5, damage: 3 }, sweep: "rl" })],
  }),
  // gap-closer (far, and lock + toward): dash with the blade trailing, a wide arc on arrival
  move({
    id: "scythe.lunge", name: "Comet Reap", frames: 42, cancelFrom: 28, trackUntil: 16, motion: [{ from: 2, to: 18, forward: 20, stopOnHit: true }],
    hits: [
      reap(5, 18, ball(1.4, 1.0, 1.2), 6, { push: { back: 1, up: 0 }, stun: 22, style: 8 }),
      reap(19, 25, arc(3.2, -100, 100), 13, { push: { back: 3, up: 0 }, stun: 26, style: 12, sweep: "rl" }),
    ],
  }),
  // pause branches
  move({
    id: "scythe.reap", name: "Eclipse Reap", frames: 52, cancelFrom: 38,
    hits: [
      reap(9, 15, arc(3.3, -180, 180), 12, { reaction: "knockback", push: { back: 4, up: 1.5 }, stun: 26, style: 16 }),
      reap(22, 29, arc(3.5, -180, 180), 16, { reaction: "knockback", push: { back: 7, up: 3 }, stun: 30, heavy: true, style: 20, splash: { radius: 3.5, stun: 22, push: 3.5, damage: 3 } }),
    ],
  }),
  move({
    id: "scythe.hook", name: "Harvest Hook", frames: 54, cancelFrom: 40, trackUntil: 9,
    hits: [
      // the hook: stagger (no push), then the sim drags every victim in (HitDef.hook)
      reap(10, 15, arc(3.7, -100, 100, 0, 2.4), 6, { reaction: "stagger", push: { back: 0, up: 0 }, stun: 40, style: 12, hook: { to: HOOK.to, frames: HOOK.frames } }),
      // the cut through the pile
      reap(28, 33, arc(2.7, -120, 120), 16, { reaction: "knockback", push: { back: 7, up: 2.5 }, stun: 30, heavy: true, style: 20, splash: { radius: 3, stun: 20, push: 3, damage: 3 }, sweep: "rl" }),
    ],
  }),
  // lock-on commands (round 11: lock + side is a wide sweep; the throw moved to the s1 s2 pause branch)
  move({
    id: "scythe.sweep", name: "Horizon Reap", frames: 40, cancelFrom: 25, motion: [{ from: 0, to: 9, forward: 3 }],
    hits: [reap(10, 17, arc(3.6, -130, 130), 13, { push: { back: 3, up: 0 }, stun: 26, style: 13, sweep: "rl" })],
  }),
  move({
    id: "scythe.launcher", name: "Rising Crescent", frames: 42, cancelFrom: 27, follow: { at: 12, up: 13.5 },
    hits: [reap(8, 13, arc(2.9, -60, 60, 0, 2.8), 14, { reaction: "launch", push: { back: 0.4, up: 13.5 }, stun: 45, style: 15 })],
  }),
  move({ id: "scythe.throw", name: "Orbit Reaper", frames: 34, cancelFrom: 22, spawn: { at: 11, kind: "scytheOrbit" }, hits: [] }),
  // charge: hold attack past the move it started, release at level 1 / 2
  move({
    id: "scythe.charge", name: "Eclipse Harvest", frames: 50, cancelFrom: 36, motion: [{ from: 4, to: 12, forward: 5 }],
    hits: [reap(13, 19, arc(3.4, -100, 100, 0, 3), 34, { reaction: "stagger", push: { back: 3, up: 0 }, stun: 60, heavy: true, breaksGuard: true, style: 30, splash: { radius: 4, stun: 26, push: 4, damage: 4 } })],
  }),
  move({
    id: "scythe.charge2", name: "Grim Eclipse", frames: 62, cancelFrom: 46,
    hits: [
      reap(12, 18, arc(3.5, -180, 180), 20, { reaction: "knockback", push: { back: 5, up: 2 }, stun: 30, heavy: true, breaksGuard: true, style: 20 }),
      reap(26, 33, arc(3.8, -180, 180), 30, { reaction: "knockback", push: { back: 10, up: 4 }, stun: 36, heavy: true, breaksGuard: true, style: 30, splash: { radius: 4.5, stun: 28, push: 4.5, damage: 5 } }),
    ],
  }),
  // air string: attack x3, hangs in the air
  move({
    id: "scythe.a1", name: "Night Scythe", air: true, float: true, frames: 26, cancelFrom: 13, motion: AIR_HANG(26, 13),
    hits: [reap(6, 10, arc(3, -95, 80, -1.2, 2.3), 10, { reaction: "juggle", push: { back: 0.6, up: 2.5 }, stun: 26, sweep: "rl" })],
  }),
  move({
    id: "scythe.a2", name: "Night Scythe II", air: true, float: true, frames: 26, cancelFrom: 13, motion: AIR_HANG(26, 13),
    hits: [reap(6, 10, arc(3, -80, 95, -1.2, 2.3), 10, { reaction: "juggle", push: { back: 0.6, up: 2.5 }, stun: 26, sweep: "lr" })],
  }),
  move({
    id: "scythe.a3", name: "Falling Crescent", air: true, float: true, frames: 34, cancelFrom: 23, motion: [{ from: 0, to: 13, up: 0.3 }, { from: 13, to: 34, gravity: 0.6 }],
    hits: [reap(8, 13, arc(3.2, -110, 110, -1.4, 2.3), 16, { reaction: "knockback", push: { back: 8, up: -3 }, stun: 30, heavy: true, style: 18, sweep: "rl" })],
  }),
  move({
    id: "scythe.airSpin", name: "Star Wheel", air: true, float: true, frames: 44, cancelFrom: 36, motion: [{ from: 0, to: 38, forward: 4, up: 0.3 }],
    hits: [reap(6, 36, arc(3, -180, 180, -1, 2.2), 4, { every: 6, reaction: "juggle", push: { back: 0.5, up: 2 }, stun: 22, style: 4 })],
  }),
  move({
    id: "scythe.plunge", name: "Reaper's Fall", air: true, frames: 90, cancelFrom: 90, motion: [{ from: 0, to: 6, up: 2 }, { from: 6, to: 90, up: -28 }],
    hits: [reap(6, 90, ball(0.8, 0.2, 1.2), 12, { reaction: "slam", push: { back: 1, up: -18 }, stun: 30, heavy: true, style: 12 })],
    landHit: reap(0, 5, arc(3.6, -180, 180, 0, 1.6), 22, { reaction: "knockback", push: { back: 6, up: 5 }, stun: 30, heavy: true, style: 18, splash: { radius: 4, stun: 22, push: 3.5, damage: 3 } }),
    landRecovery: 24,
  }),
  // heavy string H H H: wide heavy arcs, the ender is two full 360 spins that knock everyone back and splash
  move({
    id: "scythe.h1", name: "Dusk Harvest", frames: 40, cancelFrom: 26, motion: [{ from: 0, to: 10, forward: 4 }],
    hits: [reap(10, 16, arc(3.3, -110, 90, 0, 2.6), 18, { push: { back: 1.5, up: 0 }, stun: 28, heavy: true, style: 14, sweep: "rl" })],
  }),
  move({
    id: "scythe.h2", name: "Night Harvest", frames: 42, cancelFrom: 28, motion: [{ from: 0, to: 10, forward: 4 }],
    hits: [reap(10, 16, arc(3.3, -90, 110, 0, 2.6), 20, { push: { back: 1.5, up: 0 }, stun: 30, heavy: true, style: 16, sweep: "lr" })],
  }),
  move({
    id: "scythe.h3", name: "Twilight Reaping", frames: 58, cancelFrom: 42,
    hits: [
      reap(11, 17, arc(3.5, -180, 180), 16, { reaction: "knockback", push: { back: 6, up: 1.5 }, stun: 30, heavy: true, style: 20 }),
      reap(25, 32, arc(3.7, -180, 180), 22, { reaction: "knockback", push: { back: 10, up: 3 }, stun: 34, heavy: true, style: 26, splash: { radius: 4.5, stun: 26, push: 4, damage: 4 } }),
    ],
  }),
  // light / heavy mixes
  move({
    id: "scythe.hl", name: "Night Sickle", frames: 32, cancelFrom: 19, motion: [{ from: 0, to: 8, forward: 4 }],
    hits: [reap(8, 12, arc(3.1, -90, 90), 14, { push: { back: 2, up: 0 }, stun: 22, style: 12, sweep: "lr" })],
  }),
  move({
    id: "scythe.lh", name: "Crescent Reversal", frames: 38, cancelFrom: 25, motion: [{ from: 0, to: 9, forward: 4 }],
    hits: [reap(9, 14, arc(3.3, -110, 110, 0, 2.4), 20, { reaction: "knockback", push: { back: 5, up: 2 }, stun: 30, heavy: true, style: 18, sweep: "lr" })],
  }),
  move({
    id: "scythe.llh", name: "Rising Harvest", frames: 42, cancelFrom: 27, motion: [{ from: 0, to: 10, forward: 4 }],
    hits: [reap(10, 15, arc(3, -70, 70, 0, 3), 24, { reaction: "launch", push: { back: 2, up: 9 }, stun: 38, heavy: true, style: 20, sweep: "rl" })],
  }),
  move({
    id: "scythe.lllh", name: "Requiem Cleave", frames: 48, cancelFrom: 33, motion: [{ from: 0, to: 11, forward: 5 }],
    hits: [reap(11, 17, arc(3.4, -90, 90, 0, 2.6), 28, { reaction: "knockback", push: { back: 8, up: 3 }, stun: 34, heavy: true, style: 24 })],
  }),
  // heavy launcher (lock + away + heavy): the hero follows the victim up while heavy is held
  move({
    id: "scythe.heavyLauncher", name: "Moonrise Harvest", frames: 46, cancelFrom: 31, follow: { at: 10, up: 17 },
    hits: [reap(9, 14, arc(3, -60, 60, 0, 2.8), 20, { reaction: "launch", push: { back: 0.4, up: 17 }, stun: 50, heavy: true, style: 22, splash: { radius: 3.5, stun: 20, push: 3, damage: 3 } })],
  }),
  // heavyToward (lock + toward + heavy): a charging heavy reap
  move({
    id: "scythe.heavyToward", name: "Comet Harvest", frames: 48, cancelFrom: 33, trackUntil: 18, motion: [{ from: 3, to: 22, forward: 26, stopOnHit: true }],
    hits: [reap(5, 24, ball(1.5, 1.1, 1.2), 26, { reaction: "knockback", push: { back: 11, up: 2 }, stun: 34, heavy: true, style: 22 })],
  }),
  // air heavy: an overhead crescent driven down
  move({
    id: "scythe.airHeavy", name: "Eclipse Fall", air: true, float: true, frames: 38, cancelFrom: 27, motion: [{ from: 0, to: 12, up: 0.3 }, { from: 12, to: 38, gravity: 0.7 }],
    hits: [reap(9, 14, arc(3.2, -110, 110, -1.4, 2.4), 22, { reaction: "slam", push: { back: 6, up: -8 }, stun: 34, heavy: true, style: 22, sweep: "rl" })],
  }),
];

export const SCYTHE_COMBOS: readonly ComboEdge[] = [
  { from: null, on: "attack", to: "scythe.s1", air: false },
  { from: null, on: "far", to: "scythe.lunge", air: false },
  { from: "scythe.s1", on: "attack", to: "scythe.s2", air: false },
  { from: "scythe.s2", on: "attack", to: "scythe.s3", air: false },
  { from: "scythe.s3", on: "attack", to: "scythe.s4", air: false },
  { from: "scythe.lunge", on: "attack", to: "scythe.s2", air: false },
  { from: "scythe.s1", on: "pause", to: "scythe.reap", air: false },
  { from: "scythe.s2", on: "pause", to: "scythe.throw", air: false },
  { from: "*", on: "toward", to: "scythe.lunge", air: false },
  { from: "*", on: "away", to: "scythe.launcher", air: false },
  { from: "*", on: "side", to: "scythe.sweep", air: false },
  { from: "scythe.sweep", on: "attack", to: "scythe.s2", air: false },
  { from: null, on: "charge1", to: "scythe.charge", air: false },
  { from: null, on: "charge2", to: "scythe.charge2", air: false },
  // air
  { from: null, on: "attack", to: "scythe.a1", air: true },
  { from: "scythe.a1", on: "attack", to: "scythe.a2", air: true },
  { from: "scythe.a2", on: "attack", to: "scythe.a3", air: true },
  { from: "*", on: "toward", to: "scythe.airSpin", air: true },
  { from: "*", on: "away", to: "scythe.plunge", air: true },
  // heavy string H H H
  { from: null, on: "heavy", to: "scythe.h1", air: false },
  { from: "scythe.h1", on: "heavy", to: "scythe.h2", air: false },
  { from: "scythe.h2", on: "heavy", to: "scythe.h3", air: false },
  // light / heavy mixes (round 11: a heavy branches off every light step): L H, L L H, L L L H, the finisher into
  // the heavy ender, Eclipse Reap, the lock strikes; H L, and H L H back into the heavy string. The thrown scythe
  // (Orbit Reaper) has none: the scythe is away until it comes back.
  ...heavyBranches({
    "scythe.lh": ["scythe.s1", "scythe.lunge", "scythe.sweep"],
    "scythe.llh": ["scythe.s2", "scythe.reap"],
    "scythe.lllh": ["scythe.s3"],
    "scythe.h3": ["scythe.s4"],
  }),
  { from: "scythe.h1", on: "attack", to: "scythe.hl", air: false },
  { from: "scythe.hl", on: "heavy", to: "scythe.h2", air: false },
  // lock-on heavy commands (the scythe is the first weapon that uses heavySide: the hook)
  { from: "*", on: "heavyToward", to: "scythe.heavyToward", air: false },
  { from: "*", on: "heavyAway", to: "scythe.heavyLauncher", air: false },
  { from: "*", on: "heavySide", to: "scythe.hook", air: false },
  // air heavy: from neutral in the air or out of any air move past its cancel frame (round 11: air string ender too)
  { from: "*", on: "heavy", to: "scythe.airHeavy", air: true },
];

export const SCYTHE_PROJECTILES: readonly ProjectileDef[] = [
  {
    // the thrown scythe circles the lock target, else the hero (~2.5 s at ~1.4 turns / s), hitting whoever comes within its ring
    kind: "scytheOrbit", speed: 0, life: 150, radius: 1.15, pierce: true, orbit: { radius: 2.5, spin: 9, frames: 150, y: -0.15 },
    hit: reap(0, 0, ball(0, 0, 1.15), 5, { every: 16, push: { back: 2.5, up: 0 }, stun: 18, style: 5 }),
  },
];

/** Timing windows (frames): the blade's, with a little more chain grace for the slower swings. */
export const SCYTHE_TIMING = {
  buffer: 12,
  chainGrace: 12,
  pauseMin: 14,
  pauseMax: 45,
  farMin: 3.5,
  farMax: 9,
  charge1: 30,
  charge2: 75,
  floatBudget: 150,
} as const;

/**
 * Where a hooked victim is dragged to: `to` m from the attacker at `from` (facing `yaw`), on the victim's
 * bearing with its angle off the facing scaled by `bunch` (0 = straight ahead, 1 = keep the bearing), so a
 * spread-out group ends up bunched in front of the blade. A victim already closer than `to` stays where it
 * is (returns false). Writes x / z into `out`.
 */
export function hookGoal(from: Vec3, yaw: number, victim: Vec3, to: number, bunch: number, out: { x: number; z: number }): boolean {
  const dx = victim.x - from.x;
  const dz = victim.z - from.z;
  if (Math.hypot(dx, dz) <= to) return false;
  let rel = Math.atan2(dx, dz) - yaw;
  rel -= Math.round(rel / (Math.PI * 2)) * Math.PI * 2;
  const a = yaw + rel * bunch;
  out.x = from.x + Math.sin(a) * to;
  out.z = from.z + Math.cos(a) * to;
  return true;
}
