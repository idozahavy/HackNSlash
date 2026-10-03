import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { ENEMIES } from "../src/combat/moves/enemies";
import type { StaggerDecayDef } from "../src/combat/stagger";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { runFlank, type FlankOpts, type FlankRun } from "./helpers/flankBot";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Playtest 2 #9 follow-up (decision): "below 40% health brute gets reduced stagger for every hit, so he can turn
 * faster". Measured with flank bots (tests/helpers/flankBot.ts); "before" runs the same bots with the rule taken
 * out of the brute's stats.
 */

/** The same bot run without the low-HP stagger decay (the brute before the rule). */
async function withoutRule(o: FlankOpts): Promise<FlankRun> {
  const st = ENEMIES.brute as { lowHpStagger?: StaggerDecayDef };
  const saved = st.lowHpStagger;
  st.lowHpStagger = undefined;
  try {
    return await runFlank(o);
  } finally {
    st.lowHpStagger = saved;
  }
}

/** Blade s1 s2 s3 into a brute's back (AI off) at `hp` share; the stun each hit left. */
async function stuns(hp: number): Promise<number[]> {
  const h = await headlessWorld(1);
  try {
    const w = h.world;
    for (const t of w.targets) t.kill(1e9);
    w.player.place(new Vector3(0, 0, -8), 0);
    h.idle(2);
    const [id] = w.spawn("brute", 1, { x: 0, z: -5.8 });
    const b = w.enemyById(id!)!;
    w.setAi(false);
    b.yaw = Math.PI; // its back to the hero
    b.hp = Math.round(b.hpMax * hp);
    w.player.place(new Vector3(0, 0, -3.6), Math.PI);
    h.idle(1);
    w.drainEvents();
    const hub = new InputHub([]);
    hub.setScript(new ScriptInput(parseScript([0, 14, 28].map((at) => ({ at, tap: ["attack"] })))));
    const out: number[] = [];
    for (let i = 0; i < 70; i++) {
      w.step(hub.sample(Math.PI), 1 / 60);
      if (w.drainEvents().some((e) => e.type === "hit" && e.target === id)) out.push(b.hurt.stun);
    }
    return out;
  } finally {
    h.dispose();
  }
}

describe("low-HP stagger decay: a flanked brute comes round", () => {
  it("above 40% HP a string stuns it in full; below, every hit stuns it 0.7x the last", async () => {
    // read after the hit's step, which already counted one frame off
    const full = await stuns(0.9);
    expect(full).toEqual([20 - 1, 20 - 1, 24 - 1]); // blade s1 / s2 / s3 as authored
    const low = await stuns(0.3);
    expect(low).toEqual([20 - 1, Math.round(20 * 0.7) - 1, Math.round(24 * 0.49) - 1]);
  }, 30000);

  it("a masher staying behind a brute in its last 40% is faced after 3 strings (8 before the rule)", async () => {
    const o: FlankOpts = { stay: true, recenter: true, hp: 0.3, holdHp: 0.3, frames: 60 * 20 };
    const before = await withoutRule(o);
    const after = await runFlank(o);
    expect(before.stringsBeforeCameRound).toBe(8);
    expect(after.stringsBeforeCameRound).not.toBe(null);
    expect(after.stringsBeforeCameRound!).toBeLessThanOrEqual(3);
    expect(after.bruteAttacks).toBeGreaterThan(before.bruteAttacks);
  }, 60000);

  it("in its last 40% it also turns faster (2.2 -> 3.3 rad/s): bots that circle back behind it after every string are faced after 2 strings (never before)", async () => {
    const perfect: FlankOpts = { recenter: true, hp: 0.3, holdHp: 0.3, frames: 60 * 20 };
    const human: FlankOpts = { recenter: true, react: 15, rush: false, hp: 0.3, holdHp: 0.3, frames: 60 * 20 };
    for (const o of [perfect, human]) {
      const before = await withoutRule(o);
      const after = await runFlank(o);
      expect(before.stringsBeforeCameRound).toBe(null);
      expect(before.bruteAttacks).toBe(0);
      expect(after.stringsBeforeCameRound).not.toBe(null);
      expect(after.stringsBeforeCameRound!).toBeLessThanOrEqual(3);
      expect(after.bruteAttacks).toBeGreaterThan(0);
    }
  }, 60000);

  it("only below the line: above 40% HP it turns at its own 2.2 rad/s and a flanker is never faced", async () => {
    const h = await headlessWorld(1);
    const [id] = h.world.spawn("brute", 1, { x: 0, z: 0 });
    const b = h.world.enemyById(id!)!;
    expect(b.turnRate).toBeCloseTo(ENEMIES.brute.turnRate, 9);
    b.hp = Math.round(b.hpMax * 0.41);
    expect(b.turnRate).toBeCloseTo(ENEMIES.brute.turnRate, 9);
    b.hp = Math.round(b.hpMax * 0.39);
    expect(b.turnRate).toBeCloseTo(3.3, 9);
    h.dispose();
    const early = await runFlank({ recenter: true, hp: 0.9, holdHp: 0.9, frames: 60 * 10 });
    expect(early.stringsBeforeCameRound).toBe(null);
    expect(early.bruteAttacks).toBe(0);
  }, 60000);
});
