import { describe, expect, it } from "vitest";
import { FixedLoop, STEP } from "../src/core/loop";
import { Rng } from "../src/core/rng";
import { readLaunchOptions } from "../src/core/params";
import { parseScript, ScriptInput } from "../src/input/scriptInput";

describe("FixedLoop", () => {
  it("runs one sim step per 1/60 s regardless of frame rate", () => {
    let steps = 0;
    const loop = new FixedLoop({ step: () => steps++, render: () => undefined });
    for (let i = 0; i < 144; i++) loop.tick(1 / 144); // one second at 144 Hz
    expect(steps).toBeGreaterThanOrEqual(59);
    expect(steps).toBeLessThanOrEqual(60);
  });

  it("does not fast-forward after a stall and does not step while paused", () => {
    let steps = 0;
    const loop = new FixedLoop({ step: () => steps++, render: () => undefined });
    loop.tick(5); // tab was hidden for 5 s
    expect(steps).toBeLessThanOrEqual(8);
    steps = 0;
    loop.paused = true;
    loop.tick(1);
    expect(steps).toBe(0);
    loop.advance(10, false);
    expect(steps).toBe(10);
    expect(STEP).toBeCloseTo(1 / 60);
  });
});

describe("Rng", () => {
  it("is reproducible per seed", () => {
    const a = new Rng(42), b = new Rng(42), c = new Rng(43);
    const seqA = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(seqA);
    expect(Array.from({ length: 5 }, () => c.next())).not.toEqual(seqA);
    expect(seqA.every((n) => n >= 0 && n < 1)).toBe(true);
  });
});

describe("parseScript (untrusted input)", () => {
  it("accepts a valid timeline and sorts it", () => {
    const s = parseScript([{ at: 10, tap: ["attack"] }, { at: 0, move: [0, 1] }]);
    expect(s.map((x) => x.at)).toEqual([0, 10]);
  });

  it.each([
    ["not an array", { at: 0 }],
    ["unknown action", [{ at: 0, press: ["selfDestruct"] }]],
    ["negative frame", [{ at: -1 }]],
    ["fractional frame", [{ at: 1.5 }]],
    ["bad move", [{ at: 0, move: [0] }]],
    ["NaN move", [{ at: 0, move: [NaN, 0] }]],
    ["huge frame", [{ at: 1e12 }]],
  ])("rejects %s", (_name, raw) => {
    expect(() => parseScript(raw)).toThrow();
  });

  it("clamps move values to the stick range", () => {
    expect(parseScript([{ at: 0, move: [5, -9] }])[0]!.move).toEqual([1, -1]);
  });

  it("taps press for exactly one frame", () => {
    const input = new ScriptInput(parseScript([{ at: 1, tap: ["jump"] }]));
    expect(input.poll().held.jump).toBe(false);
    const f1 = input.poll();
    expect(f1.pressed.jump && f1.held.jump).toBe(true);
    expect(input.poll().held.jump).toBe(false);
  });
});

describe("readLaunchOptions (URL parameters are untrusted)", () => {
  it("reads valid values", () => {
    const o = readLaunchOptions("?seed=123&look=neon&paused=1");
    expect(o).toMatchObject({ seed: 123, look: "neon", paused: true });
  });

  it("falls back on malformed values", () => {
    const o = readLaunchOptions("?seed=12abc&look=<script>&script=%7Bnope");
    expect(o.look).toBe("plaza");
    expect(Number.isInteger(o.seed)).toBe(true);
    expect(o.script).toBeNull();
  });

  it("reads the models source (on | off | fixtures), defaulting to on", () => {
    expect(readLaunchOptions("").models).toBe("on");
    expect(readLaunchOptions("?models=off").models).toBe("off");
    expect(readLaunchOptions("?models=fixtures").models).toBe("fixtures");
    expect(readLaunchOptions("?models=../../etc").models).toBe("on");
  });

  it("ai= / damage= pin the two difficulties (easy / normal / hard only; anything else = the stored settings)", () => {
    expect(readLaunchOptions("")).toMatchObject({ aiDifficulty: null, damageDifficulty: null });
    expect(readLaunchOptions("?ai=easy&damage=hard")).toMatchObject({ aiDifficulty: "easy", damageDifficulty: "hard" });
    for (const bad of ["Easy", "insane", "", "normal%00", "<b>"]) {
      expect(readLaunchOptions(`?ai=${encodeURIComponent(bad)}&damage=${encodeURIComponent(bad)}`)).toMatchObject({ aiDifficulty: null, damageDifficulty: null });
    }
  });

  it("rejects oversized scripts", () => {
    const big = encodeURIComponent(JSON.stringify(Array.from({ length: 20000 }, (_, i) => ({ at: i }))));
    expect(readLaunchOptions(`?script=${big}`).script).toBeNull();
  });
});
