/**
 * Style meter (decision round 5a: letters + twilight words; playtest 2 #2: option A "DMC drain").
 * Hits add points and the meter drains all the time, even while hitting, faster at higher ranks: a rank is
 * held only by a steady stream of fresh moves. Reusing a move pays less, down to nothing (12-use memory);
 * extra targets of one swing add a little; a kill adds a bonus; a hit on the hero costs two ranks.
 */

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
  /** Share of the points for the 2nd, 3rd, 4th target one use touches; further targets add nothing. */
  readonly crowd: readonly number[];
  /** Points for a kill, times the move's freshness. */
  readonly killBonus: number;
  /** Ranks lost when the hero is hit, and how far into the new rank the points land (0..1). */
  readonly hurtDrop: number;
  readonly hurtLand: number;
  /**
   * Hysteresis (no letter flicker at a boundary): while hits keep landing (a gain within the last `holdFrames`),
   * the rank holds up to `holdFrames` under its threshold, so a dip the next hit refills does not drop it.
   */
  readonly holdFrames: number;
  /** A rank just reached is kept at least this many frames (the HUD's rank-up animation runs 0.77 s, then it rests). */
  readonly showFrames: number;
}

/**
 * Tuned with the style bots (tests/helpers/styleBots.ts; `npm run style-table` prints the table): mashing sits
 * around C, casual play around B, one weapon used well reaches SS, two or more weapons reach SSS in ~22-25 s
 * on 5 imps and hold it about half the time; a hit at SSS lands at S; an idle SSS lasts about a second.
 * From the decision's starting point: C / B / A drain 7 / 11 / 18 -> 8 / 13 / 19 (mashing the 6-jab gauntlet
 * string sat at B), SS / SSS 30 / 38 -> 28 / 34 (varied play held SSS only a third of the time and took
 * 16-23 s to recover from a hit), holdFrames / showFrames added (under a constant drain the letter flickered at
 * boundaries, and a rank one hit just reached fell back before its rank-up animation finished).
 */
export const STYLE: StyleRules = {
  rankAt: [0, 20, 60, 120, 200, 300, 420, 560],
  max: 600,
  drain: [2, 4, 8, 13, 19, 24, 28, 34],
  idleAfter: 120,
  idleDrain: [10, 15, 25, 35, 45, 60, 75, 95],
  memory: 12,
  repeatMul: [1, 0.5, 0.25, 0.1, 0],
  crowd: [0.35, 0.25, 0.15],
  killBonus: 5,
  hurtDrop: 2,
  hurtLand: 0.3,
  holdFrames: 30,
  showFrames: 60,
};

/** Recent uses kept for the per-use target list (multi-hits and crowd shares); more than the variety memory. */
const USES_KEPT = 32;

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
  private sinceGain = 0;
  /** Frames the points have been under the current rank's threshold, and since the rank last went up (hysteresis). */
  private below = 0;
  private sinceUp = Infinity;
  /** The variety memory: one move id per use, newest last. */
  private recent: string[] = [];
  private uses: Use[] = [];

  constructor(readonly rules: StyleRules = STYLE) {}

  /**
   * Adds a hit of `move` (one press = one `use`) on `target`; `kill` = this hit killed it. Returns the points
   * actually awarded: base x freshness x crowd share, plus the kill bonus x freshness.
   */
  addHit(move: string, use: number, base: number, target = -1, kill = false): number {
    if (base <= 0) return 0;
    const c = this.rules;
    let u = this.uses.find((x) => x.use === use && x.move === move);
    let share = 1;
    if (!u) {
      let prior = 0;
      for (const m of this.recent) if (m === move) prior++;
      u = { move, use, mul: c.repeatMul[Math.min(prior, c.repeatMul.length - 1)]!, targets: [target] };
      this.recent.push(move);
      if (this.recent.length > c.memory) this.recent.shift();
      this.uses.push(u);
      if (this.uses.length > USES_KEPT) this.uses.shift();
    } else {
      let i = u.targets.indexOf(target);
      if (i < 0) i = u.targets.push(target) - 1;
      share = i === 0 ? 1 : (c.crowd[i - 1] ?? 0);
    }
    const pts = Math.round((base * u.mul * share + (kill ? c.killBonus * u.mul : 0)) * 10) / 10;
    if (pts <= 0) return 0;
    this.points = Math.min(c.max, this.points + pts);
    this.sinceGain = 0;
    const r = rankFor(this.points, c);
    if (r > this.rank) this.sinceUp = 0;
    if (r >= this.rank) {
      this.rank = r;
      this.below = 0;
    }
    return pts;
  }

  /** One sim step: the drain, or the faster idle decay once nothing was gained for `idleAfter` frames. */
  step(dt: number): void {
    const c = this.rules;
    if (this.points > 0) {
      const rate = (this.sinceGain >= c.idleAfter ? c.idleDrain : c.drain)[this.rank]!;
      this.points = Math.max(0, this.points - rate * dt);
    }
    if (this.sinceGain < c.idleAfter) this.sinceGain++;
    if (this.sinceUp < c.showFrames) this.sinceUp++;
    const r = rankFor(this.points, c);
    if (r >= this.rank) {
      this.rank = r;
      this.below = 0;
    } else if ((++this.below > c.holdFrames || this.sinceGain >= c.holdFrames) && this.sinceUp >= c.showFrames) {
      // hysteresis: the dip hold only while hits keep landing, so an idle meter drops on time
      this.rank = r;
      this.below = 0;
    }
  }

  /** Taking damage drops `hurtDrop` ranks, landing `hurtLand` into the new rank; the variety memory is kept. */
  hurt(): void {
    const c = this.rules;
    const r = Math.max(0, this.rank - c.hurtDrop);
    this.points = r === 0 ? 0 : c.rankAt[r]! + c.hurtLand * (rankTop(r, c) - c.rankAt[r]!);
    this.rank = r;
    this.sinceGain = 0;
    this.below = 0;
    this.sinceUp = Infinity; // a drop is not a rank-up: nothing to hold
  }

  reset(): void {
    this.points = 0;
    this.rank = 0;
    this.sinceGain = 0;
    this.below = 0;
    this.sinceUp = Infinity;
    this.recent = [];
    this.uses = [];
  }

  get name(): string {
    const r = STYLE_RANKS[this.rank]!;
    return r.letter ? `${r.letter} ${r.word}` : "";
  }

  /** 0..1 progress inside the current rank (HUD gauge); 0 while the rank is held under its threshold. */
  get progress(): number {
    const lo = this.rules.rankAt[this.rank]!;
    const p = (this.points - lo) / (rankTop(this.rank, this.rules) - lo);
    return Math.max(0, Math.min(1, p));
  }
}

/** Upper end of rank r's band (the next threshold, or the cap for the top rank). */
function rankTop(r: number, c: StyleRules): number {
  return r < c.rankAt.length - 1 ? c.rankAt[r + 1]! : c.max;
}

export function rankFor(points: number, c: StyleRules = STYLE): number {
  let r = 0;
  for (let i = 1; i < c.rankAt.length; i++) if (points >= c.rankAt[i]!) r = i;
  return r;
}
