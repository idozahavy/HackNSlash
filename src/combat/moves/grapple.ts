import type { ComboEdge, HitDef, HitShape, MoveDef, Vec3 } from "../types";

/**
 * Gauntlets grapple, round 9 (decision round 9 "Grapple": sky toss, giant swing, human shield / bowling, air
 * piledriver + ground slam, and throws aimed at other enemies). Spread into GAUNTLET_MOVES / GAUNTLET_COMBOS.
 *
 * Input map while holding a grabbed enemy (Hold, or Human Shield; "stick" = relative to the lock target, or
 * to the facing when unlocked, the same as the existing Twilight Toss / Horizon Suplex commands):
 * - attack / toward / side ........ Twilight Toss (existing throw; now aimed: homes on the nearest enemy ahead)
 * - away + attack .................. Horizon Suplex (existing)
 * - heavy .......................... Twilight Cyclone: giant swing, the body sweeps everyone around, let go
 *                                    toward the stick (aimed at the nearest enemy that way)
 * - away + heavy ................... Heaven's Toss: sky toss straight up into a juggle; hold heavy (or tap jump)
 *                                    to go up after it and keep the air combo going
 * - toward + heavy ................. Dusk Bowler: bowled along the ground through a line of enemies (aimed)
 * - side + heavy ................... Earthbreaker: slammed left, right, left into the floor, shockwave each time
 * - guard .......................... Human Shield: the hero walks slowly holding it up in front; enemy shots and
 *                                    blows from the front hit it instead; any throw command above ends it, else
 *                                    it is shoved away (Twilight Toss) when the hold runs out
 * Air grab (Sky Grapple, air lock + side + attack) + heavy ... Starfall Driver: air piledriver, the hero flips the
 *                                    victim under him and drives it head-first into the floor (landing shockwave)
 *
 * Frame data is a first pass, tuned by feel like every other move file. Anim keys = move ids (grappleAnims.ts).
 *
 * Round 11 (decisions "Grapple throws / facing", "Sky toss"): aimed throws home hard and keep their speed until
 * they reach their mark (THROW_AIM), the hero turns with his lock target while holding (not the held victim, and
 * not a lock that hopped by itself: sim/player.ts grappleLock), and the sky toss goes ~4 m above the release.
 */

const arc = (rMax: number, a0: number, a1: number, y0 = 0.2, y1 = 2.1): HitShape => ({ kind: "arc", rMin: 0, rMax, a0, a1, y0, y1 });
const ball = (x: number, y: number, z: number, r: number): HitShape => ({ kind: "sphere", at: { x, y, z }, r });
const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Same defaults as gauntlets.ts's punch (a local copy: gauntlets.ts imports this file). */
const punch = (from: number, to: number, shape: HitShape, damage: number, extra: Partial<HitDef> = {}): HitDef => ({
  from, to, shape, damage, reaction: "flinch", push: { back: 1, up: 0 }, stun: 16, style: 7, ...extra,
});
const onVictim = (damage: number, extra: Partial<HitDef>): HitDef => punch(0, 1, ball(0, 1, 0, 1), damage, { heavy: true, ...extra });

const move = (m: Omit<MoveDef, "weapon" | "anim" | "air"> & Partial<Pick<MoveDef, "anim" | "air">>): MoveDef => ({
  weapon: "gauntlets", anim: m.id, air: false, ...m,
});

export const HOLD = "gauntlets.hold";
export const SHIELD_MOVE = "gauntlets.shield";
export const AIR_GRAB = "gauntlets.airGrab";

// giant swing: the body is swung at arm's length (2 m out, waist high) through ~3 turns
const SWING = at(0, 0.75, 2.0);
/** One sweep window of the swung body (5 windows: each enemy can be clipped once per window). */
const sweep = (from: number): HitDef =>
  punch(from, from + 9, ball(0, 0.8, 2.0, 1.15), 7, { reaction: "knockback", push: { back: 8, up: 3.5 }, stun: 32, heavy: true, style: 6 });

// ground slam: overhead, then down on the right / left side of the hero
const OVER = at(0, 2.5, 0.15);
const RIGHT = at(1.45, 0.05, 0.55);
const LEFT = at(-1.45, 0.05, 0.55);
const shock = (from: number, side: Vec3): HitDef =>
  punch(from, from + 3, ball(side.x, 0.4, side.z, 1.9), 8, { reaction: "knockback", push: { back: 5, up: 5 }, stun: 30, heavy: true, style: 6 });
const slam = (damage: number): HitDef => onVictim(damage, { reaction: "slam", push: { back: 0, up: -4 }, stun: 60, style: 10 });

export const GRAPPLE_MOVES: readonly MoveDef[] = [
  move({
    id: "gauntlets.giantSwing", name: "Twilight Cyclone", frames: 86, cancelFrom: 80, holds: true,
    motion: [{ from: 4, to: 14, turn: 500 }, { from: 14, to: 58, turn: 1250 }, { from: 58, to: 68, turn: 600 }],
    carry: [{ at: 12, to: SWING }, { at: 66, to: SWING }],
    hits: [sweep(12), sweep(22), sweep(32), sweep(42), sweep(52)],
    release: {
      at: 68, stick: true, thrown: true, to: at(0, 0.9, 1.6),
      hit: onVictim(18, { reaction: "knockback", push: { back: 17, up: 4 }, stun: 44, style: 26 }),
    },
  }),
  move({
    id: "gauntlets.skyToss", name: "Heaven's Toss", frames: 42, cancelFrom: 30, interruptFrom: 20, holds: true,
    // round 11: up 15.5 = ~4 m above the release point (victim gravity 30); the follow jump rises ~5.1 m to meet it
    carry: [{ at: 6, to: at(0, 0.1, 0.95) }, { at: 14, to: at(0, 2.3, 0.35) }],
    release: { at: 15, to: at(0, 2.4, 0.5), hit: onVictim(14, { reaction: "launch", push: { back: 0.3, up: 15.5 }, stun: 90, style: 22 }) },
    follow: { at: 18, up: 17.5 },
    hits: [],
  }),
  move({
    id: "gauntlets.bowling", name: "Dusk Bowler", frames: 46, cancelFrom: 32, holds: true,
    carry: [{ at: 10, to: at(0.55, 0.35, -0.5) }, { at: 16, to: at(0.2, 0.15, 1.3) }],
    release: {
      at: 17, thrown: true, roll: { speed: 16, frames: 42 }, to: at(0, 0, 1.3),
      hit: onVictim(12, { reaction: "knockback", push: { back: 16, up: 0 }, stun: 50, style: 20 }),
    },
    hits: [],
  }),
  move({
    id: "gauntlets.groundSlam", name: "Earthbreaker", frames: 98, cancelFrom: 92, holds: true,
    carry: [
      { at: 12, to: OVER }, { at: 20, to: RIGHT }, { at: 23, to: RIGHT }, { at: 32, to: OVER }, { at: 40, to: LEFT }, { at: 43, to: LEFT },
      { at: 52, to: OVER }, { at: 60, to: RIGHT }, { at: 63, to: RIGHT }, { at: 72, to: OVER }, { at: 82, to: LEFT },
    ],
    heldHits: [{ at: 20, hit: slam(9) }, { at: 40, hit: slam(9) }, { at: 60, hit: slam(10) }],
    hits: [shock(20, RIGHT), shock(40, LEFT), shock(60, RIGHT), shock(82, LEFT)],
    release: { at: 82, to: LEFT, hit: onVictim(24, { reaction: "slam", push: { back: 1, up: -12 }, stun: 60, style: 28 }) },
  }),
  move({
    id: SHIELD_MOVE, name: "Human Shield", frames: 150, cancelFrom: 6, holds: true, walk: 0.45, shield: true, next: "gauntlets.throw",
    carry: [{ at: 8, to: at(0, 0.45, 1.05) }],
    hits: [],
  }),
  move({
    id: "gauntlets.piledriver", name: "Starfall Driver", air: true, frames: 100, cancelFrom: 100, holds: true,
    motion: [{ from: 0, to: 10, up: 5 }, { from: 10, to: 100, up: -34 }],
    carry: [{ at: 10, to: at(0, 1.6, 0.2) }, { at: 16, to: at(0, -1.3, 0.3) }],
    landHit: punch(0, 4, arc(3.8, -180, 180, 0, 1.6), 16, { reaction: "knockback", push: { back: 8, up: 6 }, stun: 34, heavy: true, style: 18 }),
    landRecovery: 28,
    release: { at: -1, onLand: true, to: at(0, 0, 0.6), hit: onVictim(36, { reaction: "slam", push: { back: 1, up: -10 }, stun: 70, style: 34 }) },
    hits: [],
  }),
];

/** Throw commands out of a hold: the same from the Hold and from the Human Shield. */
const holdEdges = (from: string): ComboEdge[] => [
  { from, on: "heavy", to: "gauntlets.giantSwing", air: false },
  { from, on: "heavyAway", to: "gauntlets.skyToss", air: false },
  { from, on: "heavyToward", to: "gauntlets.bowling", air: false },
  { from, on: "heavySide", to: "gauntlets.groundSlam", air: false },
];

export const GRAPPLE_COMBOS: readonly ComboEdge[] = [
  ...holdEdges(HOLD),
  ...holdEdges(SHIELD_MOVE),
  { from: SHIELD_MOVE, on: "attack", to: "gauntlets.throw", air: false },
  { from: SHIELD_MOVE, on: "toward", to: "gauntlets.throw", air: false },
  { from: SHIELD_MOVE, on: "side", to: "gauntlets.throw", air: false },
  { from: SHIELD_MOVE, on: "away", to: "gauntlets.suplex", air: false },
  { from: AIR_GRAB, on: "heavy", to: "gauntlets.piledriver", air: true },
];

/** What a bowled enemy does to the ones it bowls over: they fly up like pins. */
export const BOWL_HIT: HitDef = punch(0, 1, ball(0, 1, 0, 1), 14, { reaction: "knockback", push: { back: 6, up: 7.5 }, stun: 40, heavy: true, style: 16 });

/**
 * Aimed throws (round 9): the target search cone (half angle, deg), range (m) and homing turn rate (rad/s). Round 11
 * ("almost always connect"): a much stronger turn (was 3.5 rad/s) and, while it has a mark it has not hit, the body
 * keeps at least `minSpeed` m/s along the ground (no friction stall short of the mark; 14 m in the 60 throw frames).
 */
export const THROW_AIM = { cone: 35, range: 14, homing: 14, minSpeed: 14 } as const;
