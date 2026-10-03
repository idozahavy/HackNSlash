/** Small seeded PRNG (mulberry32). Every random choice in the sim goes through one of these. */
export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0;
  }

  /**
   * Jumps `n` draws ahead in O(1), as if next() had been called n times (mulberry32's state only ever adds its
   * constant): lets a stream start where another one's draws left it.
   */
  skip(n: number): this {
    this.s = (this.s + Math.imul(n >>> 0, 0x6d2b79f5)) >>> 0;
    return this;
  }

  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  pick<T>(items: readonly T[]): T {
    const item = items[Math.floor(this.next() * items.length)];
    if (item === undefined) throw new Error("Rng.pick on an empty list");
    return item;
  }
}
