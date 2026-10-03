import { ENEMIES, type EnemyStats } from "./moves/enemies";
import type { EnemyKind } from "./types";
import { angleDiff } from "./vec";

/**
 * Enemy brains: pure, deterministic decision functions. The sim fills a small Sense struct each step
 * (distances, its attack slot, cooldown, one random roll from the world's seeded Rng) and gets back an Intent.
 * No memory lives here: the attack state machine is EnemyMind (enemy.ts); who may attack when is the attack
 * director's call (director.ts).
 */

/** Seeded randomness (core/rng's Rng satisfies it). */
export interface RandomSource {
  next(): number;
}

export const AI = {
  imp: {
    /** Claw when this close (center to center). */
    claw: 1.7,
    /** Pounce band and the per-step chance to pounce while in it (roughly 60% of approaches pounce). */
    lungeMin: 2.8,
    lungeMax: 4.3,
    lungeChance: 0.06,
    /**
     * Imps without an attack slot wait on this ring around the hero, each at its own spot (surround), outside the
     * pounce band (decision round 12: waiting enemies hold a ~4.5 m ring and circle slowly; it was 3.2 m, inside it).
     */
    ring: 4.5,
    /** The ring turns this fast (rad/s; ~1.3 m/s along it): waiting imps prowl round instead of standing still. */
    circle: 0.3,
    /** Close enough to the spot to stand still (small, so they follow the turning ring smoothly). */
    slack: 0.2,
    /** Speed fraction while repositioning on the ring. */
    reposition: 0.7,
  },
  wisp: {
    /** Keeps its horizontal distance in near..far; strafes in between. */
    near: 5,
    far: 9,
    castMax: 13,
    strafe: 0.45,
    wall: 2.5,
  },
  brute: {
    /** Attacks inside this distance. */
    reach: 2.4,
    /**
     * ...and only while facing the hero within this angle (rad): a slow turner flanked from behind turns round
     * first (its attacks track only ~35-60 degrees, so one started further round would miss; playtest 2 #9).
     */
    attackCone: Math.PI / 6,
    slamChance: 0.4,
    /** Without an attack slot it closes to this distance and holds its shield up (the waiting ring, round 12; was 3.6). */
    hold: 4.5,
  },
  gunner: {
    near: 6,
    far: 11,
    shootMin: 3.5,
    shootMax: 16,
    strafe: 0.5,
    /** Closer than this to the arena wall it strafes instead of backing into it. */
    wall: 2.5,
  },
} as const;

export interface Sense {
  /** Horizontal distance to the hero (center to center, m). */
  dist: number;
  /** Unit horizontal direction to the hero. */
  toPlayer: { x: number; z: number };
  /** Facing error: angle (rad, 0..PI) between where this enemy faces and the direction to the hero. */
  facing: number;
  /** The hero is down / getting up / invulnerable: no new attacks. */
  playerDown: boolean;
  /** Frames until this enemy may attack again. */
  cooldown: number;
  /** Holds an attack slot from the attack director (director.ts): only then may it attack (melee or ranged). */
  token: boolean;
  /** Surround slot: unit direction from the hero to where this enemy should wait. */
  slot: { x: number; z: number };
  /** Strafe side (+1 / -1), fixed per enemy. */
  side: 1 | -1;
  /** Own position (ground plane) and the arena radius, to avoid backing into the wall. */
  pos: { x: number; z: number };
  arena: number;
  /** Uniform 0..1 from the world's seeded Rng, drawn once per enemy per step. */
  roll: number;
}

export type Intent =
  | { type: "idle" }
  /** Walk along (x, z) (unit) at `speed`; face the hero or the walk direction. */
  | { type: "move"; x: number; z: number; speed: number; face: "player" | "move" }
  | { type: "attack"; attack: string };

const IDLE: Intent = { type: "idle" };
const attack = (id: string): Intent => ({ type: "attack", attack: id });
const walk = (x: number, z: number, speed: number, face: "player" | "move"): Intent => {
  const l = Math.hypot(x, z);
  return l < 1e-6 ? IDLE : { type: "move", x: x / l, z: z / l, speed, face };
};
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Fast melee that surrounds the hero: slot holders go in, the rest wait on the (turning) ring at their spots. */
export function impBrain(s: Sense, st: EnemyStats = ENEMIES.imp): Intent {
  const A = AI.imp;
  if (!s.playerDown && s.cooldown === 0 && s.token) {
    if (s.dist <= A.claw) return attack("imp.claw");
    if (s.dist >= A.lungeMin && s.dist <= A.lungeMax && s.roll < A.lungeChance) return attack("imp.lunge");
    return walk(s.toPlayer.x, s.toPlayer.z, st.speed, "move");
  }
  // Wait on the ring: slide round it toward the slot (never through the hero) and fix the radius.
  const px = -s.toPlayer.x;
  const pz = -s.toPlayer.z; // hero -> me
  const me = Math.atan2(px, pz);
  const along = angleDiff(me, Math.atan2(s.slot.x, s.slot.z)) * s.dist; // signed distance round the ring
  const radial = A.ring - s.dist; // + = step outward
  if (Math.abs(along) < A.slack && Math.abs(radial) < A.slack) return IDLE;
  const t = clamp1(along);
  const r = clamp1(radial);
  const x = Math.cos(me) * t + px * r;
  const z = -Math.sin(me) * t + pz * r;
  return walk(x, z, st.speed * A.reposition * Math.min(1, Math.hypot(x, z)), "player");
}

/** Airborne caster: keeps a middle distance, strafes, casts slow orbs. */
export function wispBrain(s: Sense, st: EnemyStats = ENEMIES.wisp): Intent {
  const A = AI.wisp;
  if (!s.playerDown && s.cooldown === 0 && s.token && s.dist <= A.castMax) return attack("wisp.cast");
  if (s.dist < A.near && !nearWall(s, -s.toPlayer.x, -s.toPlayer.z, A.wall)) return walk(-s.toPlayer.x, -s.toPlayer.z, st.speed, "player");
  if (s.dist > A.far) return walk(s.toPlayer.x, s.toPlayer.z, st.speed, "player");
  return strafe(s, st.speed * A.strafe);
}

/**
 * Slow shield bearer: closes in behind its shield, bashes or slams when it holds a slot and faces the hero.
 * Flanked, it turns round on the spot (idle faces the hero) instead of backing into him: it walks in only while
 * he is less than ~80 degrees round, the slower the further round he is.
 */
export function bruteBrain(s: Sense, st: EnemyStats = ENEMIES.brute): Intent {
  const A = AI.brute;
  const ready = !s.playerDown && s.cooldown === 0 && s.token;
  if (ready && s.dist <= A.reach && s.facing <= A.attackCone) return attack(s.roll < A.slamChance ? "brute.slam" : "brute.bash");
  const want = ready ? A.reach * 0.85 : A.hold;
  const ahead = Math.cos(s.facing); // 1 = facing him; 0 = he is beside it
  if (s.dist > want && ahead > 0.17) return walk(s.toPlayer.x, s.toPlayer.z, st.speed * ahead, "move");
  return IDLE;
}

/** Ranged pressure: keeps its distance (backs off when crowded), strafes, aims and shoots. */
export function gunnerBrain(s: Sense, st: EnemyStats = ENEMIES.gunner): Intent {
  const A = AI.gunner;
  if (!s.playerDown && s.cooldown === 0 && s.token && s.dist >= A.shootMin && s.dist <= A.shootMax) return attack("gunner.shot");
  if (s.dist < A.near) {
    if (nearWall(s, -s.toPlayer.x, -s.toPlayer.z, A.wall)) return strafe(s, st.speed);
    return walk(-s.toPlayer.x, -s.toPlayer.z, st.speed * 0.9, "player");
  }
  if (s.dist > A.far) return walk(s.toPlayer.x, s.toPlayer.z, st.speed, "player");
  return strafe(s, st.speed * A.strafe);
}

export const BRAINS: Record<EnemyKind, (s: Sense) => Intent> = {
  imp: (s) => impBrain(s),
  wisp: (s) => wispBrain(s),
  brute: (s) => bruteBrain(s),
  gunner: (s) => gunnerBrain(s),
};

/**
 * When a free enemy (cooldown done) is close enough to want an attack slot from the director: melee kinds
 * always (they walk in once they hold one), ranged kinds only inside their firing band, so a gunner far off
 * does not sit on a slot while it walks back into range.
 */
export const ENGAGE: Record<EnemyKind, (dist: number) => boolean> = {
  imp: () => true,
  brute: () => true,
  wisp: (d) => d <= AI.wisp.castMax,
  gunner: (d) => d >= AI.gunner.shootMin && d <= AI.gunner.shootMax,
};

/** Circle the hero sideways (keeps facing him). */
function strafe(s: Sense, speed: number): Intent {
  return walk(s.toPlayer.z * s.side, -s.toPlayer.x * s.side, speed, "player");
}

/** Would walking along (x, z) push further into the wall band? */
function nearWall(s: Sense, x: number, z: number, band: number): boolean {
  const d = Math.hypot(s.pos.x, s.pos.z);
  if (s.arena - d > band || d < 1e-4) return false;
  return (x * s.pos.x + z * s.pos.z) / d > 0;
}

