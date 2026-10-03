/**
 * Style meter (decision round 5a: letters + twilight words; playtest 2 #2: option A "DMC drain").
 * Hits add points and the meter drains all the time, even while hitting, faster at higher ranks: a rank is
 * held only by a steady stream of fresh moves. Reusing a move pays less, down to nothing (12-use memory);
 * every weapon's openers and first branches count as one move there, so restarting strings at random is
 * not variety (the same for each command gesture and the reaction commands, styleKeys.ts); extra targets of one
 * swing add a little; a kill adds a bonus; a hit on the hero costs two ranks.
 */
import { categoryOf, REACTION_KEY, STYLE_GESTURES, weaponOf, type StyleCategory } from "./styleKeys";

export const STYLE_RANKS = [
  { letter: "", word: "" },
  { letter: "D", word: "Dusk" },
  { letter: "C", word: "Crescent" },
  { letter: "B", word: "Blazing" },
  { letter: "A", word: "Aurora" },
  { letter: "S", word: "Starfall" },
  { letter: "SS", word: "Supernova" },
  { letter: "SSS", word: "Sunset Sky Shatter" },
] as const;

export interface StyleRules {
  /** Points needed for rank i (index 0 = no rank). */
  readonly rankAt: readonly number[];
  readonly max: number;
  /** Drain per second at each rank; it runs even while hitting. */
  readonly drain: readonly number[];
  /** Frames without a gain before the idle decay replaces the drain. */
  readonly idleAfter: number;
  /** Idle decay per second at each rank (the pre-playtest-2 decay, faster than the drain). */
  readonly idleDrain: readonly number[];
  /** Move uses remembered for the variety penalty. */
  readonly memory: number;
  /** A move's freshness: point multiplier by how often the move already appears in the memory. */
  readonly repeatMul: readonly number[];
  /**
   * Openers and first branches of every weapon (the move id after "weapon."): they all share ONE memory entry,
   * so starting string after string (random buttons, weapon swaps) is not variety (review of playtest 2 #2).
   */
  readonly openers: readonly string[];
  /** Share of the points for the 2nd, 3rd, 4th target one use touches; further targets add nothing. */
  readonly crowd: readonly number[];
  /** Points for a kill, times the move's freshness. */
  readonly killBonus: number;
  /** Ranks lost when the hero is hit, and how far into the new rank the points land (0..1). */
  readonly hurtDrop: number;
  readonly hurtLand: number;
  /** Move id -> shared memory entry for the command gestures (styleKeys.ts; reaction commands share REACTION_KEY). */
  readonly gestures: ReadonlyMap<string, string>;
  /**
   * Points band around each threshold (no letter flicker, no cut slam under the constant drain): rank r is reached
   * at its threshold plus what its drain removes in this many seconds and lost at the threshold minus the same,
   * so dips shorter than this keep the letter and a rank reached and left alone shows for twice this (longer
   * than its 0.77 s rank-up slam). The HUD gauge runs from the rank's floor to the next rank's promotion point.
   */
  readonly bandSeconds: number;
  /** A rank re-entered within this many frames of losing it is a quiet regain (the HUD does not replay the slam). */
  readonly regainFrames: number;
  /**
   * Variety gates (user decision on the review of playtest 2 #2, "weapon switching counts but needs variety too"):
   * rank `rank` needs moves of at least `categories` categories (styleKeys.ts StyleCategory) and `weapons` melee
   * weapons among the uses of the last `gateWindow` frames. While a gate is not met the points stop at `gateCap` of
   * the rank below's gauge (no extra HUD element). A rank already held keeps its gate `gateKeep` frames longer.
   */
  readonly gates: readonly { readonly rank: number; readonly categories: number; readonly weapons: number }[];
  readonly gateWindow: number;
  readonly gateKeep: number;
  readonly gateCap: number;
}

/**
 * Tuned with the style bots (tests/helpers/styleBots.ts; `npm run style-table` prints the table): mashing (one
 * button, or random L / H / Q / E / guns, locked on with a random stick or not) sits at A or lower and never
 * reaches SSS, casual play sits around B, one weapon used well reaches SS, two or more weapons reach SSS in
 * ~20-24 s on 5 imps and hold it over half the time; a hit at SSS lands at S. From the decision's starting point
 * (2/4/7/11/18/24/30/38, ranks at 20/60/120/200/300/420/560, cap 600): C 7 -> 8 (mashing the 6-jab gauntlet
 * string sat at B); A / S 18 / 24 -> 22 / 26, the wall random mashing (19-26 pts/s) cannot hold while varied play
 * (~38 pts/s) climbs through; SS / SSS 30 / 38 -> 27 / 29 and S / SS / SSS at 280 / 350 / 420 (cap 460) so
 * varied play gets there and holds it. Openers, command gestures and reactions shared: random multi-weapon and
 * locked random-stick mashing reached SSS in 15-37 s. The points band and the quiet regain: the letter changed
 * 20-25 times a minute, replayed or cut its slam on short dips, and a held rank showed an empty gauge.
 * Decision #13 (the run 50 % faster, 11.25 m/s): mashers reached the imps sooner and cleared waves faster, so random
 * L / H / Q mashing sat at S and the random guns masher's lucky multi-kill finishers (a 5-kill whip finisher: ~74
 * points in a second) carried it from S to SS. S / SS drain 26 / 27 -> 27.5 / 28 and the kill bonus 5 -> 3: the
 * mashers sit at A again and peak ~16 points under SS; two weapons still reach SSS by ~24 s, all weapons by ~27 s.
 */
export const STYLE: StyleRules = {
  rankAt: [0, 20, 60, 120, 200, 280, 350, 420],
  max: 460,
  drain: [2, 4, 8, 14, 22, 27.5, 28, 29],
  idleAfter: 120,
  idleDrain: [10, 15, 25, 35, 45, 60, 75, 95],
  memory: 12,
  repeatMul: [1, 0.5, 0.25, 0.1, 0],
  openers: ["s1", "j1", "l1", "h1", "lh", "hl"],
  gestures: STYLE_GESTURES,
  crowd: [0.35, 0.25, 0.15],
  killBonus: 3,
  hurtDrop: 2,
  hurtLand: 0.3,
  bandSeconds: 0.6,
  regainFrames: 60,
  gates: [
    { rank: 6, categories: 3, weapons: 0 },
    { rank: 7, categories: 4, weapons: 2 },
  ],
  gateWindow: 720,
  gateKeep: 180,
  gateCap: 0.95,
};

/** Recent uses kept for the per-use target list (multi-hits, crowd shares, splash kills); more than the memory. */
const USES_KEPT = 64;
/** The one memory entry every opener / first branch shares. */
const OPENER = "opener";

interface Use {
  move: string;
  use: number;
  /** Freshness when the use landed its first hit. */
  mul: number;
  /** Targets in the order this use touched them (-1 = no target). */
  targets: number[];
}

export class StyleMeter {
  points = 0;
  rank = 0;
  /** The last rank-up re-entered a rank lost less than `regainFrames` ago (the HUD skips the slam). */
  regain = false;
  private sinceGain = 0;
  private tick = 0;
  /** Tick each rank was last lost at. */
  private lostAt: number[] = [];
  /** The variety memory: one entry per use (a move id, or OPENER), newest last. */
  private recent: string[] = [];
  private uses: Use[] = [];
  /** Uses of the last gateWindow + gateKeep frames for the variety gates: tick, category, melee weapon. */
  private gateUses: { tick: number; cat: StyleCategory | null; weapon: string | null }[] = [];

  constructor(readonly rules: StyleRules = STYLE) {}

  /** The variety memory, oldest first (debug / tests). */
  get memory(): readonly string[] {
    return this.recent.slice();
  }

  /** The highest rank the variety gates allow right now (debug / tests). */
  get gateRank(): number {
    const c = this.rules;
    return Math.max(this.gateTop(c.gateWindow), Math.min(this.rank, this.gateTop(c.gateWindow + c.gateKeep)));
  }

  /**
   * Adds a hit of `move` (one press = one `use`) on `target`; `kill` = this hit killed it. Returns the points
   * actually awarded: base x freshness x crowd share, plus the kill bonus x freshness.
   */
  addHit(move: string, use: number, base: number, target = -1, kill = false): number {
    if (base <= 0) return 0;
    const { u, share } = this.track(move, use, target);
    return this.gain(base * u.mul * share + (kill ? this.rules.killBonus * u.mul : 0));
  }

  /** A kill without a style hit of its own (a splash): the kill bonus x the freshness of the use that caused it. */
  addKill(move: string, use: number, target = -1): number {
    return this.gain(this.rules.killBonus * this.track(move, use, target).u.mul);
  }

  /** One sim step: the drain, or the faster idle decay once nothing was gained for `idleAfter` frames. */
  step(dt: number): void {
    const c = this.rules;
    this.tick++;
    while (this.gateUses.length > 0 && this.tick - this.gateUses[0]!.tick > c.gateWindow + c.gateKeep) this.gateUses.shift();
    if (this.points > 0) {
      const rate = (this.sinceGain >= c.idleAfter ? c.idleDrain : c.drain)[this.rank]!;
      this.points = Math.max(0, this.points - rate * dt);
    }
    if (this.sinceGain < c.idleAfter) this.sinceGain++;
    this.settle();
  }

  /** Taking damage drops `hurtDrop` ranks, landing `hurtLand` into the new rank; the variety memory is kept. */
  hurt(): void {
    const c = this.rules;
    const r = Math.max(0, this.rank - c.hurtDrop);
    this.points = r === 0 ? 0 : c.rankAt[r]! + c.hurtLand * (rankTop(r, c) - c.rankAt[r]!);
    this.lose(r);
    this.sinceGain = 0;
  }

  reset(): void {
    this.points = 0;
    this.rank = 0;
    this.regain = false;
    this.sinceGain = 0;
    this.lostAt = [];
    this.recent = [];
    this.uses = [];
    this.gateUses = [];
  }

  get name(): string {
    const r = STYLE_RANKS[this.rank]!;
    return r.letter ? `${r.letter} ${r.word}` : "";
  }

  /** 0..1 inside the current rank (HUD gauge), from the rank's floor to the next rank's promotion point: above 0 while shown. */
  get progress(): number {
    const c = this.rules;
    const lo = rankFloor(this.rank, c);
    const hi = this.rank < c.rankAt.length - 1 ? promoteAt(this.rank + 1, c) : c.max;
    return Math.max(0, Math.min(1, (this.points - lo) / (hi - lo)));
  }

  /** The use record for (move, use), created on its first hit (freshness from the memory); the target's crowd share. */
  private track(move: string, use: number, target: number): { u: Use; share: number } {
    const c = this.rules;
    const u = this.uses.find((x) => x.use === use && x.move === move);
    if (u) {
      let i = u.targets.indexOf(target);
      if (i < 0) i = u.targets.push(target) - 1;
      return { u, share: i === 0 ? 1 : (c.crowd[i - 1] ?? 0) };
    }
    const key = memoryKey(move, c);
    let prior = 0;
    for (const m of this.recent) if (m === key) prior++;
    const fresh: Use = { move, use, mul: c.repeatMul[Math.min(prior, c.repeatMul.length - 1)]!, targets: [target] };
    this.recent.push(key);
    if (this.recent.length > c.memory) this.recent.shift();
    this.uses.push(fresh);
    if (this.uses.length > USES_KEPT) this.uses.shift();
    this.gateUses.push({ tick: this.tick, cat: categoryOf(move), weapon: weaponOf(move) });
    return { u: fresh, share: 1 };
  }

  /** Adds the points; returns what actually stayed after the cap and the variety gates (the readout's style points). */
  private gain(raw: number): number {
    const pts = Math.round(raw * 10) / 10;
    if (pts <= 0) return 0;
    const before = this.points;
    this.points = Math.min(this.rules.max, this.points + pts);
    this.sinceGain = 0;
    this.settle();
    return Math.max(0, Math.round((this.points - before) * 10) / 10);
  }

  /**
   * Promote above the band over a threshold, up to what the variety gates allow; demote under the band below it,
   * or to the gated rank. A gated meter's points stop at `gateCap` of the allowed rank's gauge.
   */
  private settle(): void {
    const c = this.rules;
    const top = c.rankAt.length - 1;
    const allowed = this.gateRank;
    if (allowed < top) {
      const lo = rankFloor(allowed, c);
      this.points = Math.min(this.points, lo + c.gateCap * (promoteAt(allowed + 1, c) - lo));
    }
    let up = this.rank;
    while (up < allowed && this.points >= promoteAt(up + 1, c)) up++;
    if (up > this.rank) {
      this.regain = this.tick - (this.lostAt[up] ?? -Infinity) < c.regainFrames;
      this.rank = up;
      return;
    }
    let r = Math.min(this.rank, allowed);
    while (r > 0 && this.points <= rankFloor(r, c)) r--; // on the floor = an empty gauge: the rank is gone
    if (r < this.rank) this.lose(r);
  }

  /** The highest rank the variety gates allow, counting the uses of the last `window` frames. */
  private gateTop(window: number): number {
    const c = this.rules;
    let top = c.rankAt.length - 1;
    if (c.gates.length === 0) return top;
    const cats = new Set<StyleCategory>();
    const weapons = new Set<string>();
    for (const g of this.gateUses) {
      if (this.tick - g.tick > window) continue;
      if (g.cat) cats.add(g.cat);
      if (g.weapon) weapons.add(g.weapon);
    }
    for (const g of c.gates) if (cats.size < g.categories || weapons.size < g.weapons) top = Math.min(top, g.rank - 1);
    return top;
  }

  private lose(r: number): void {
    for (let k = r + 1; k <= this.rank; k++) this.lostAt[k] = this.tick;
    this.rank = r;
  }
}

/** The memory entry of a move: openers / first branches share one, each command gesture one, the reactions one. */
export function memoryKey(move: string, c: StyleRules = STYLE): string {
  if (c.openers.includes(move.slice(move.indexOf(".") + 1))) return OPENER;
  if (move.startsWith("react.")) return REACTION_KEY;
  return c.gestures.get(move) ?? move;
}

/** Upper end of rank r's band (the next threshold, or the cap for the top rank). */
function rankTop(r: number, c: StyleRules): number {
  return r < c.rankAt.length - 1 ? c.rankAt[r + 1]! : c.max;
}

/** Rank r is reached at its threshold plus what its drain removes in `bandSeconds`... */
function promoteAt(r: number, c: StyleRules): number {
  return c.rankAt[r]! + c.drain[r]! * c.bandSeconds;
}

/** ...and lost under its threshold minus the same. */
function rankFloor(r: number, c: StyleRules): number {
  return r === 0 ? 0 : c.rankAt[r]! - c.drain[r]! * c.bandSeconds;
}

export function rankFor(points: number, c: StyleRules = STYLE): number {
  let r = 0;
  for (let i = 1; i < c.rankAt.length; i++) if (points >= c.rankAt[i]!) r = i;
  return r;
}
