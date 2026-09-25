/**
 * Style meter (decision round 5a: letters + twilight words). Hits add points, points decay after a short
 * grace period (faster at high ranks), and reusing the same move pays less, so variety is what climbs.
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

export const STYLE = {
  /** Points needed for rank i (index 0 = no rank). */
  rankAt: [0, 20, 60, 120, 200, 300, 420, 560],
  max: 700,
  /** Frames after the last gain before decay starts. */
  decayDelay: 90,
  /** Decay per second at each rank. */
  decay: [10, 15, 25, 35, 45, 60, 75, 95],
  /** Moves remembered for the variety penalty. */
  history: 6,
  /** Point multiplier by how often the move already appears in the history. */
  repeatMul: [1, 0.7, 0.45, 0.3, 0.2, 0.12, 0.08],
} as const;

export class StyleMeter {
  points = 0;
  rank = 0;
  private sinceGain = 0;
  /** Recent move uses (one entry per use, not per hit, so multi-hits don't punish themselves). */
  private recent: { move: string; use: number }[] = [];

  /** Adds a hit; returns the points actually awarded. */
  addHit(move: string, use: number, base: number): number {
    if (base <= 0) return 0;
    let prior = 0;
    let seen = false;
    for (const r of this.recent) {
      if (r.use === use && r.move === move) seen = true;
      else if (r.move === move) prior++;
    }
    const mul = STYLE.repeatMul[Math.min(prior, STYLE.repeatMul.length - 1)]!;
    if (!seen) {
      this.recent.push({ move, use });
      if (this.recent.length > STYLE.history) this.recent.shift();
    }
    const pts = Math.round(base * mul * 10) / 10;
    this.points = Math.min(STYLE.max, this.points + pts);
    this.sinceGain = 0;
    this.rank = rankFor(this.points);
    return pts;
  }

  /** One sim step of decay. */
  step(dt: number): void {
    if (this.sinceGain < STYLE.decayDelay) {
      this.sinceGain++;
      return;
    }
    if (this.points <= 0) return;
    this.points = Math.max(0, this.points - STYLE.decay[this.rank]! * dt);
    this.rank = rankFor(this.points);
  }

  /** Taking damage drops one rank (to the bottom of the rank below). */
  hurt(): void {
    const r = Math.max(0, this.rank - 1);
    this.points = r === 0 ? 0 : STYLE.rankAt[r]!;
    this.rank = r;
    this.sinceGain = 0;
    this.recent = [];
  }

  reset(): void {
    this.points = 0;
    this.rank = 0;
    this.sinceGain = 0;
    this.recent = [];
  }

  get name(): string {
    const r = STYLE_RANKS[this.rank]!;
    return r.letter ? `${r.letter} ${r.word}` : "";
  }

  /** 0..1 progress inside the current rank (HUD gauge). */
  get progress(): number {
    if (this.rank >= STYLE.rankAt.length - 1) return Math.min(1, (this.points - STYLE.rankAt[this.rank]!) / (STYLE.max - STYLE.rankAt[this.rank]!));
    const lo = STYLE.rankAt[this.rank]!;
    const hi = STYLE.rankAt[this.rank + 1]!;
    return (this.points - lo) / (hi - lo);
  }
}

export function rankFor(points: number): number {
  let r = 0;
  for (let i = 1; i < STYLE.rankAt.length; i++) if (points >= STYLE.rankAt[i]!) r = i;
  return r;
}
