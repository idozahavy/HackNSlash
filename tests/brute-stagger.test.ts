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

  it("a bot that circles back behind it after every string now has to run round: it turns ~100-155 degrees per string, not 0-84", async () => {
    const perfect: FlankOpts = { recenter: true, hp: 0.3, holdHp: 0.3, frames: 60 * 20 };
    const human: FlankOpts = { recenter: true, react: 15, rush: false, hp: 0.3, holdHp: 0.3, frames: 60 * 20 };
    const p0 = await withoutRule(perfect);
    const p1 = await runFlank(perfect);
    const h0 = await withoutRule(human);
    const h1 = await runFlank(human);
    expect(p0.maxTurnBetweenStrings).toBeLessThan(5);
    expect(p1.maxTurnBetweenStrings).toBeGreaterThan(90);
    expect(h0.maxTurnBetweenStrings).toBeLessThan(90);
    expect(h1.maxTurnBetweenStrings).toBeGreaterThan(140);
    // it does not make the brute tanky: a full-HP brute still falls in about the same time to the perfect flanker
    const k0 = await withoutRule({ recenter: true });
    const k1 = await runFlank({ recenter: true });
    expect(k0.killS).not.toBe(null);
    expect(k1.killS!).toBeLessThan(k0.killS! * 1.15);
  }, 60000);
});
