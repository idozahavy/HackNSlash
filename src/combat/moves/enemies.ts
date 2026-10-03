import type { SlotProfile } from "../director";
import type { GunBarrel } from "../guns";
import type { StaggerDecayDef } from "../stagger";
import type { EnemyKind, HitDef, HitShape, MoveDef, ProjectileDef, Weapon } from "../types";

/**
 * Sandbox enemies (decision round 4a): stats, attacks and projectiles. First-pass numbers; tune by feel.
 *
 * Every enemy attack is a plain MoveDef (same frame data as the hero's moves: windup until the first
 * hit's `from` / the spawn frame, active frames, recovery), wrapped in an EnemyAttack that adds the
 * telegraph and AI bookkeeping. The view derives poses from the same numbers.
 *
 * `weapon` on enemy moves only picks the hit family for sound and sparks: blade = slash (claws),
 * gauntlets = blunt (shield), guns = shot (bullets, orbs).
 */

const arc = (rMax: number, a0: number, a1: number, y0 = 0, y1 = 2): HitShape => ({ kind: "arc", rMin: 0, rMax, a0, a1, y0, y1 });
const ball = (z: number, y: number, r: number): HitShape => ({ kind: "sphere", at: { x: 0, y, z }, r });

/** Enemy hit: flinch by default. `style` is 0: enemies do not feed the hero's style meter. */
const hit = (from: number, to: number, shape: HitShape, damage: number, extra: Partial<HitDef> = {}): HitDef => ({
  from, to, shape, damage, reaction: "flinch", push: { back: 2, up: 0 }, stun: 18, style: 0, ...extra,
});

const move = (weapon: Weapon, m: Omit<MoveDef, "weapon" | "anim" | "air" | "cancelFrom">): MoveDef => ({
  weapon, anim: m.id, air: false, cancelFrom: m.frames, ...m,
});

export interface EnemyAttack {
  /** Same as move.id. */
  id: string;
  move: MoveDef;
  /** Telegraph: frames of visible warning before the first dangerous frame (enemyTell fires when it starts). */
  tell: number;
  /** Melee (false = ranged: counts toward the attack director's ranged cap; every attack needs a slot either way). */
  melee: boolean;
  /** Frames before the next attack, rolled in [min, max] when this one ends. */
  cooldown: readonly [number, number];
  /** Light hits (flinch / juggle weight) do not interrupt this attack; they still deal damage. */
  armor?: boolean;
  /** Ranged: the aim stops tracking this many frames before the shot, so a sidestep dodges it. */
  aimLock?: number;
}

export interface EnemyStats {
  kind: EnemyKind;
  hp: number;
  /** Hurt capsule (feet at pos). */
  radius: number;
  height: number;
  /** Walk speed (m/s). The hero runs at 11.25 (decision #13; was 7.5). */
  speed: number;
  /** Turn rate (rad/s); slow turners can be flanked. */
  turnRate: number;
  /** Feet height while hovering (wisp); 0 = walks on the floor. */
  hover: number;
  /** Frames lying down after a knockdown. */
  downFrames: number;
  /** Frontal shield guard (shield brute). */
  guards: boolean;
  /**
   * Muzzle / cast point in local space (x right, y up, z forward) for ranged attacks. With a `barrel` the shot leaves the
   * barrel's muzzle instead and this is only the point its range is measured from (the old muzzle: the same reach).
   */
  muzzle: { x: number; y: number; z: number };
  /**
   * A gun held out along the aim (gunner, playtest 2 #14): its shots leave the drawn muzzle (GunnerRig's gunMuzzle) and
   * it aims from the barrel's pivot (combat/guns.ts GunBarrel), measured on the rig in its aiming stance.
   */
  barrel?: GunBarrel;
  attacks: readonly EnemyAttack[];
  /** How it asks the attack director for slots (combat/director.ts): slot points per attack and its priority. */
  slot: SlotProfile;
  /** Low-HP stagger decay (combat/stagger.ts), or none. */
  lowHpStagger?: StaggerDecayDef;
}

export const ENEMY_MOVES = {
  /** Quick swipe; short step in. */
  impClaw: move("blade", {
    id: "imp.claw", name: "Imp Claw", frames: 34, trackUntil: 12, motion: [{ from: 10, to: 17, forward: 3 }],
    hits: [hit(16, 20, arc(1.5, -60, 60, 0, 1.6), 6, { push: { back: 2, up: 0 }, stun: 16 })],
  }),
  /** Pounce from a few metres out (travels ~2.8 m); stops on contact. */
  impLunge: move("blade", {
    id: "imp.lunge", name: "Imp Pounce", frames: 48, trackUntil: 16, motion: [{ from: 18, to: 31, forward: 13, stopOnHit: true }],
    hits: [hit(19, 32, ball(0.7, 0.7, 0.6), 8, { push: { back: 3, up: 0 }, stun: 20 })],
  }),
  /** Slow orb from above. */
  wispCast: move("guns", { id: "wisp.cast", name: "Wisp Orb", frames: 76, spawn: { at: 40, kind: "orb" }, hits: [] }),
  /** Shield bash: shoves the hero back. */
  bruteBash: move("gauntlets", {
    id: "brute.bash", name: "Shield Bash", frames: 52, trackUntil: 16, motion: [{ from: 18, to: 24, forward: 4 }],
    hits: [hit(22, 27, arc(2.6, -55, 55, 0, 2.4), 12, { push: { back: 6, up: 0 }, stun: 24, heavy: true })],
  }),
  /** Overhead slam: long readable windup, knocks down and breaks a plain guard (perfect-guard it or move). */
  bruteSlam: move("gauntlets", {
    id: "brute.slam", name: "Overhead Slam", frames: 80, trackUntil: 28,
    hits: [hit(40, 46, arc(3, -40, 40, 0, 3.2), 22, { reaction: "knockback", push: { back: 5, up: 5 }, stun: 40, heavy: true, breaksGuard: true })],
  }),
  /** Aimed shot: the laser tracks, locks, fires. */
  gunnerShot: move("guns", { id: "gunner.shot", name: "Gunner Shot", frames: 72, spawn: { at: 46, kind: "bullet" }, hits: [] }),
} as const;

export const ENEMY_PROJECTILES: readonly ProjectileDef[] = [
  { kind: "orb", speed: 7, life: 200, radius: 0.45, hit: hit(0, 0, ball(0, 0, 0.45), 10, { push: { back: 3, up: 0 }, stun: 22 }) },
  { kind: "bullet", speed: 24, life: 60, radius: 0.2, hit: hit(0, 0, ball(0, 0, 0.2), 7, { push: { back: 1.5, up: 0 }, stun: 14 }) },
];

const M = ENEMY_MOVES;

export const ENEMIES: Record<EnemyKind, EnemyStats> = {
  imp: {
    kind: "imp", hp: 40, radius: 0.35, height: 1.1, speed: 6, turnRate: 14, hover: 0, downFrames: 50, guards: false, muzzle: { x: 0, y: 0.7, z: 0.4 },
    slot: { cost: 1, priority: 0 },
    attacks: [
      { id: M.impClaw.id, move: M.impClaw, tell: 12, melee: true, cooldown: [40, 70] },
      { id: M.impLunge.id, move: M.impLunge, tell: 14, melee: true, cooldown: [50, 80] },
    ],
  },
  wisp: {
    kind: "wisp", hp: 45, radius: 0.45, height: 1, speed: 3, turnRate: 6, hover: 3.4, downFrames: 30, guards: false, muzzle: { x: 0, y: 0.5, z: 0.5 },
    slot: { cost: 1, priority: 0 },
    attacks: [{ id: M.wispCast.id, move: M.wispCast, tell: 28, melee: false, cooldown: [100, 150], aimLock: 0 }],
  },
  brute: {
    kind: "brute", hp: 240, radius: 0.8, height: 2.5, speed: 2.2, turnRate: 2.2, hover: 0, downFrames: 60, guards: true, muzzle: { x: 0, y: 1.4, z: 0.9 },
    slot: { cost: 1, priority: 0 },
    // decision (playtest 2 #9 follow-up): below 40% HP each hit stuns it less, so a flanked brute comes round
    // (flank bots, tests/brute-stagger.test.ts: a masher staying behind it is faced after 3 strings, not 8)
    lowHpStagger: { below: 0.4, mul: 0.7, floor: 0.25, resetFrames: 180, turnRate: 3.3 },
    attacks: [
      { id: M.bruteBash.id, move: M.bruteBash, tell: 16, melee: true, cooldown: [60, 90], armor: true },
      { id: M.bruteSlam.id, move: M.bruteSlam, tell: 30, melee: true, cooldown: [80, 110], armor: true },
    ],
  },
  gunner: {
    kind: "gunner", hp: 60, radius: 0.4, height: 1.8, speed: 4, turnRate: 8, hover: 0, downFrames: 50, guards: false, muzzle: { x: 0.25, y: 1.35, z: 0.5 },
    slot: { cost: 1, priority: 0 },
    // the right shoulder in the side-on aiming stance; the arm and the hand cannon reach 1.31 m along the aim
    barrel: { pivot: { x: 0.206, y: 1.495, z: 0.082 }, reach: 1.309, up: -0.08 },
    attacks: [{ id: M.gunnerShot.id, move: M.gunnerShot, tell: 32, melee: false, cooldown: [70, 110], aimLock: 10 }],
  },
};

export const ENEMY_KINDS: readonly EnemyKind[] = ["imp", "wisp", "brute", "gunner"];

export function isEnemyKind(v: unknown): v is EnemyKind {
  return typeof v === "string" && (ENEMY_KINDS as readonly string[]).includes(v);
}

/** Only ranged attacks: counts toward the attack director's ranged cap. */
export function isRangedKind(st: EnemyStats): boolean {
  return st.attacks.length > 0 && st.attacks.every((a) => !a.melee);
}

/** Every enemy attack by id. */
export const ENEMY_ATTACKS: ReadonlyMap<string, EnemyAttack> = new Map(ENEMY_KINDS.flatMap((k) => ENEMIES[k].attacks.map((a) => [a.id, a] as const)));

/** First frame an attack can hurt: its first hit, or the projectile spawn. */
export function dangerFrame(m: MoveDef): number {
  let f = m.spawn?.at ?? Infinity;
  for (const h of m.hits) f = Math.min(f, h.from);
  return Number.isFinite(f) ? f : 0;
}

/** First frame after the dangerous part (recovery starts). */
export function activeEnd(m: MoveDef): number {
  let f = m.spawn ? m.spawn.at + 1 : 0;
  for (const h of m.hits) f = Math.max(f, h.to);
  return f;
}
