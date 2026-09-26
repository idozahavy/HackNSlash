import type { HitDef, MoveDef } from "./types";

/**
 * Burst escape (decision round 9, crowd control): guard held + a heavy press. A short weapon-agnostic
 * move, invulnerable for its first `invuln` frames (Player.invuln, not MoveDef.invuln: the move itself
 * runs on past that window), with a 360 shockwave that knocks every nearby enemy away (small damage,
 * no launch) and cancels whatever they were doing (any hit reaction makes EnemyMind see "stunned" on its
 * next step and drop its attack). Costs one Trigger Surge bar; usable on the ground and in the air
 * (forceMove ignores grounded state). Wired in Player.step (guard.up && heavy press) and World (spends
 * the meter via SurgeMeter.spend).
 */
export const BURST = {
  /** Trigger Surge meter spent (1 of the 10 bars; SURGE_MAX / 10). */
  cost: 10,
  /** Frames 0..invuln the hero cannot be hit (Player.invuln), well inside the move's own length. */
  invuln: 12,
  frames: 30,
  /** Frames a guard + heavy press waits to fire (pressed during hitstop). */
  buffer: 8,
} as const;

const shockwave: HitDef = {
  from: 3, to: 8, shape: { kind: "arc", rMin: 0, rMax: 5, a0: -180, a1: 180, y0: -0.5, y1: 3 },
  damage: 6, reaction: "knockback", push: { back: 9, up: 2 }, stun: 30, style: 15, heavy: true,
};

export const BURST_MOVE: MoveDef = {
  id: "burst.escape", name: "Trigger Burst", weapon: "blade", anim: "burst.escape", air: false,
  frames: BURST.frames, cancelFrom: BURST.frames - 6, hits: [shockwave],
  // in the air it hangs the hero for the shockwave instead of dropping through it (no effect on the ground)
  motion: [{ from: 0, to: 14, up: 0 }, { from: 14, to: BURST.frames, gravity: 0.4 }],
};
