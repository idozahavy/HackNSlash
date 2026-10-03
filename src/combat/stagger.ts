/**
 * Low-HP stagger decay (playtest 2 #9 follow-up; decision: "below 40% health brute gets reduced stagger for
 * every hit, so he can turn faster"). Once a hit leaves the enemy under `below` of its max HP, every further
 * hit's stun is `mul` times the last one's, down to `floor` of the full stun: a brute flanked from behind gets a
 * few free frames between blows to turn back toward the hero (at its own turn rate) instead of being stun-locked
 * until it dies. The chain starts over once it gets its turn back (it starts an attack) or after `resetFrames`
 * without being hit. Pure logic; the sim scales the stun of each hit before the reaction (World.applyHit).
 */
export interface StaggerDecayDef {
  /** HP share (after the hit) under which the decay runs. */
  below: number;
  /** Each hit's stun is this much of the previous one's... */
  mul: number;
  /** ...but never under this share of the full stun. */
  floor: number;
  /** Frames without a hit that start the chain over. */
  resetFrames: number;
  /** Below `below` it also turns at this rate (rad/s) instead of its kind's (review of round 12: "so he can turn faster"). */
  turnRate?: number;
}

export class StaggerDecay {
  private scale = 1;
  private last = -1e9;

  constructor(readonly def: StaggerDecayDef) {}

  /** Stun multiplier for a hit on `frame` that leaves the victim at `hpShare` (0..1) of its max HP. */
  onHit(frame: number, hpShare: number): number {
    if (frame - this.last > this.def.resetFrames) this.scale = 1;
    this.last = frame;
    if (hpShare >= this.def.below) return 1;
    const s = this.scale;
    this.scale = Math.max(this.def.floor, this.scale * this.def.mul);
    return s;
  }

  /** It got its turn back (an attack started): the next hit stuns in full again. */
  reset(): void {
    this.scale = 1;
  }

  /** The multiplier the next hit (inside the chain) would get. */
  get next(): number {
    return this.scale;
  }
}
