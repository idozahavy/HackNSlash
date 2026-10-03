import { describe, expect, it } from "vitest";
import { DODGE } from "../src/sim/player";
import { bulletWindow, clawWindow } from "./helpers/dodgeWindow";

/**
 * Decision 12a made the roll 50 % faster (14 -> 21 m/s), not the perfect dodge harder. The perfect dodge is judged
 * on the body or where the 14 m/s roll would be (DODGE.perfectPace), so its windows stay the 14 m/s ones. Measured
 * with tests/helpers/dodgeWindow.ts (claw: frames before it lands the roll may start; bullet: metres out):
 *   14 m/s roll:                  claw sideways 4, away 1; bullet sideways 1.5 m, away 3 m
 *   21 m/s judged on the body:    claw sideways 2, away 0; bullet sideways 1 m, away 1 m (the review's finding)
 *   21 m/s with the ghost:        claw sideways 5, away 1; bullet sideways 1.5 m, away 3 m
 * (the imp turns after the faster-rolling body, so its claw sweeps one frame wider over the ghost sideways).
 */
const WINDOW_14 = { clawSide: 4, clawAway: 1, bulletSide: 1.5, bulletAway: 3 };

describe("perfect-dodge windows at the 21 m/s roll (decision 12a)", () => {
  it("the roll is the faster one", () => {
    expect(DODGE.dash).toBe(21);
  });

  it("claw (frames of lead): never tighter than the 14 m/s roll, at most one frame looser", async () => {
    const side = await clawWindow("side"), away = await clawWindow("away");
    expect(side).toBeGreaterThanOrEqual(WINDOW_14.clawSide);
    expect(side).toBeLessThanOrEqual(WINDOW_14.clawSide + 1);
    expect(away).toBeGreaterThanOrEqual(WINDOW_14.clawAway);
    expect(away).toBeLessThanOrEqual(WINDOW_14.clawAway + 1);
  }, 120000);

  it("bullet (metres out at the roll's start): the 14 m/s windows", async () => {
    expect(await bulletWindow("side")).toBe(WINDOW_14.bulletSide);
    expect(await bulletWindow("away")).toBe(WINDOW_14.bulletAway);
  }, 120000);
});
