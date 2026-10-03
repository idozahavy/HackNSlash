/**
 * Difficulty (playtest 2 #11, decision "attack director + two difficulty settings"): two separate settings,
 * both Easy / Normal / Hard, default Normal / Normal.
 *
 * - Enemy AI: how the attack director paces the crowd (director.ts): how many enemies may attack at once,
 *   whether ranged enemies share those slots, the breather after an attack, whether enemies the camera does not
 *   see may attack, cooldowns and how long attacks wind up.
 * - Damage: how hard enemy hits land on the hero (a multiplier in World.hitPlayer).
 */

export const DIFFICULTIES = ["easy", "normal", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export function isDifficulty(v: unknown): v is Difficulty {
  return typeof v === "string" && (DIFFICULTIES as readonly string[]).includes(v);
}

/**
 * Damage difficulty: multiplier on every enemy hit the hero takes (melee, shots, guard chip), rounded to whole
 * points like any hit (combat/hits.ts resolveHit).
 */
export const DAMAGE_TAKEN: Readonly<Record<Difficulty, number>> = { easy: 0.6, normal: 0.8, hard: 1 };

const DEG = Math.PI / 180;

/** One Enemy AI preset (the director's rules). */
export interface DirectorRules {
  /** Attack slots everyone shares (an attack uses its kind's slot cost, 1 for the current kinds). */
  slots: number;
  /** Ranged attacks (wisp, gunner) use the shared slots; false = they run beside them (Hard, as before round 12). */
  rangedShared: boolean;
  /** At most this many ranged attackers at once. */
  rangedMax: number;
  /**
   * Breather (frames): a shared-slot attack starts at least this long after the previous one started and
   * after the last one ended, and a slot is handed out no sooner after the last hand-out.
   */
  gap: number;
  /**
   * An enemy further than this (rad) off the camera's forward, measured from the hero, gets no slot: it is behind
   * the hero as the camera sees him, where the player cannot watch its telegraph (at the default 6.4 m orbit and
   * 16:9, an enemy on the 4.5 m waiting ring leaves the frame at ~103 degrees). null = no limit.
   */
  cone: number | null;
  /** Rolled cooldowns between an enemy's attacks are this much longer. */
  cooldownMul: number;
  /** Windups run this much longer (slowed evenly, telegraph included)... */
  windupMul: number;
  /** ...and at least long enough that the telegraph shows this many frames before the attack can hurt. */
  minTell: number;
}

/**
 * The presets (numbers measured with tests/helpers/crowd.ts, table in `npm run crowd-check`):
 * - Easy: one attacker at a time (ranged included), 40-frame breather, only enemies in front of the camera,
 *   cooldowns x1.3, windups x1.25 with at least 22 frames of telegraph.
 * - Normal: two attackers (at most one ranged), 25-frame breather, nobody from behind the camera (110 degrees),
 *   at least 18 frames (0.3 s) of telegraph (the imp claw's 12 becomes 18).
 * - Hard: the round 7 rules plus a 10-frame breather: two melee attackers, ranged ones beside them, from anywhere.
 */
export const AI_RULES: Readonly<Record<Difficulty, DirectorRules>> = {
  easy: { slots: 1, rangedShared: true, rangedMax: 1, gap: 40, cone: 90 * DEG, cooldownMul: 1.3, windupMul: 1.25, minTell: 22 },
  normal: { slots: 2, rangedShared: true, rangedMax: 1, gap: 25, cone: 110 * DEG, cooldownMul: 1, windupMul: 1, minTell: 18 },
  hard: { slots: 2, rangedShared: false, rangedMax: 8, gap: 10, cone: null, cooldownMul: 1, windupMul: 1, minTell: 0 },
};
