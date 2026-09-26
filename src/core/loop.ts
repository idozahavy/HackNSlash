/**
 * Fixed-step game loop: the simulation always advances in 1/60 s steps so combat
 * timing (frame data, juggles) is identical on every machine and in headless tests.
 * Rendering happens once per browser frame with an interpolation factor.
 */
export const STEP = 1 / 60;

export interface LoopHooks {
  /** Advance the simulation by exactly one fixed step. */
  step(dt: number): void;
  /** Draw the current state. `alpha` is how far we are into the next step (0..1). */
  render(alpha: number, realDt: number): void;
}

export class FixedLoop {
  /** Sim speed multiplier set by the player / tools (sandbox slow-mo, __game.setTimeScale). */
  timeScale = 1;
  /** Gameplay slow-mo (perfect dodge), multiplied with timeScale so neither overwrites the other. */
  effectScale = 1;
  paused = false;
  private acc = 0;
  private stepsTaken = 0;

  constructor(private readonly hooks: LoopHooks) {}

  get frame(): number {
    return this.stepsTaken;
  }

  /** Called once per browser frame with the real elapsed time in seconds. */
  tick(realDt: number): void {
    const dt = Math.min(Math.max(realDt, 0), 0.1); // a stalled tab must not fast-forward seconds of combat
    if (!this.paused) {
      this.acc += dt * this.timeScale * this.effectScale;
      let guard = 0;
      while (this.acc >= STEP && guard++ < 8) {
        this.hooks.step(STEP);
        this.stepsTaken++;
        this.acc -= STEP;
      }
      if (guard >= 8) this.acc = 0; // drop time rather than spiral when the machine can't keep up
    }
    this.hooks.render(this.acc / STEP, dt);
  }

  /** Deterministic stepping for tools and tests: advance N steps, then draw once. */
  advance(steps: number, render = true): void {
    for (let i = 0; i < steps; i++) {
      this.hooks.step(STEP);
      this.stepsTaken++;
    }
    this.acc = 0;
    if (render) this.hooks.render(0, STEP);
  }
}
