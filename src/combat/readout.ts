/**
 * Combo + damage readout (sandbox tool decision, round 4b). Pure data; the HUD panel reads `snapshot()`.
 * A combo is every hit landed until COMBO_GAP frames pass without one; its numbers stay readable after
 * it ends until the next combo starts.
 */
export const READOUT = {
  /** Frames without a hit that end the combo (~2 s). */
  comboGap: 120,
  /** DPS window (3 s). */
  dpsWindow: 180,
} as const;

export interface ReadoutSnapshot {
  /** The combo is still live (a hit within comboGap frames). */
  active: boolean;
  hits: number;
  comboDamage: number;
  lastHitDamage: number;
  lastMove: string;
  /** Damage over the last 3 s, per second. */
  dps: number;
  /** Style points earned per move name in the current combo, in first-use order. */
  styleByMove: { move: string; points: number; hits: number }[];
  /** Best combo since the last reset (hits / damage). */
  best: { hits: number; damage: number };
}

export class Readout {
  private hits = 0;
  private comboDamage = 0;
  private lastHitDamage = 0;
  private lastMove = "";
  private lastHitAt = -Infinity;
  private styleByMove: { move: string; points: number; hits: number }[] = [];
  private recent: { at: number; damage: number }[] = [];
  private best = { hits: 0, damage: 0 };
  private now = 0;

  onHit(frame: number, damage: number, moveName: string, stylePoints: number): void {
    this.now = frame;
    if (!this.live(frame)) {
      this.hits = 0;
      this.comboDamage = 0;
      this.styleByMove = [];
    }
    this.hits++;
    this.comboDamage += damage;
    this.lastHitDamage = damage;
    this.lastMove = moveName;
    this.lastHitAt = frame;
    let row = this.styleByMove.find((r) => r.move === moveName);
    if (!row) this.styleByMove.push((row = { move: moveName, points: 0, hits: 0 }));
    row.points = Math.round((row.points + stylePoints) * 10) / 10;
    row.hits++;
    this.recent.push({ at: frame, damage });
    if (this.hits > this.best.hits) this.best.hits = this.hits;
    if (this.comboDamage > this.best.damage) this.best.damage = this.comboDamage;
  }

  /** Advance the clock (drops old DPS samples). */
  step(frame: number): void {
    this.now = frame;
    while (this.recent.length > 0 && frame - this.recent[0]!.at >= READOUT.dpsWindow) this.recent.shift();
  }

  reset(): void {
    this.hits = this.comboDamage = this.lastHitDamage = 0;
    this.lastMove = "";
    this.lastHitAt = -Infinity;
    this.styleByMove = [];
    this.recent = [];
    this.best = { hits: 0, damage: 0 };
  }

  snapshot(): ReadoutSnapshot {
    const windowDamage = this.recent.reduce((s, r) => s + r.damage, 0);
    return {
      active: this.live(this.now),
      hits: this.hits,
      comboDamage: this.comboDamage,
      lastHitDamage: this.lastHitDamage,
      lastMove: this.lastMove,
      dps: Math.round((windowDamage / (READOUT.dpsWindow / 60)) * 10) / 10,
      styleByMove: this.styleByMove.map((r) => ({ ...r })),
      best: { ...this.best },
    };
  }

  private live(frame: number): boolean {
    return frame - this.lastHitAt < READOUT.comboGap;
  }
}
