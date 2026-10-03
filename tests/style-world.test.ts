/**
 * Style meter in the World (review of playtest 2 #2): a blocked hit costs no style, Aero's barrier ticks do not
 * flood the variety memory, a splash kill pays the kill bonus.
 */
import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { GUARD } from "../src/combat/guard";
import type { GameEvent } from "../src/combat/events";
import { AERO } from "../src/combat/decks";
import { STYLE } from "../src/combat/style";
import { PLAYER_ID } from "../src/combat/types";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

async function arena(opts: { at?: [number, number]; dummies?: boolean } = {}) {
  const h = await headlessWorld(1);
  if (opts.dummies === false) for (const t of h.world.targets) t.kill(1e9);
  const [x, z] = opts.at ?? [0, -8];
  h.world.player.place(new Vector3(x, 0, z), 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

function play(h: H, frames: number, script: unknown[] = [], guard = false) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(0);
    if (guard) inp.held.guard = true;
    h.world.step(inp, 1 / 60);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return events;
}

/** Counts StyleMeter.hurt calls (a style loss from a hit on the hero). */
function countHurts(h: H) {
  const s = h.world.style;
  const hurt = s.hurt.bind(s);
  const n = { hurts: 0 };
  s.hurt = () => {
    n.hurts++;
    hurt();
  };
  return n;
}

describe("style meter in the World (review of playtest 2 #2)", () => {
  it("a blocked hit costs no style, even when it chips damage through the guard", async () => {
    const g = GUARD as { chip: number };
    const chip = g.chip;
    g.chip = 0.5; // today's chip is 0: force some, the rule must hold either way
    try {
      const h = await arena({ dummies: false });
      h.world.spawn("imp", 1, { x: 0, z: -6.5 });
      h.world.style.points = STYLE.rankAt[6]! + 50;
      h.world.style.rank = 6;
      const n = countHurts(h);
      const ev = play(h, 160, [], true);
      expect(ev.some((e) => e.type === "guard" && e.defender === PLAYER_ID && !e.perfect)).toBe(true);
      expect(h.world.player.hp).toBeLessThan(100); // the chip landed
      expect(n.hurts).toBe(0);
      h.dispose();
      // the same imp without the guard: the hit costs style (the counter works)
      const b = await arena({ dummies: false });
      b.world.spawn("imp", 1, { x: 0, z: -6.5 });
      const m = countHurts(b);
      play(b, 160);
      expect(m.hurts).toBeGreaterThan(0);
      b.dispose();
    } finally {
      g.chip = chip;
    }
  });

  it("Aero's barrier ticks are hits of the cast's one use: one memory entry, real moves are not pushed out", async () => {
    const h = await arena({ dummies: false });
    h.world.spawn("imp", 5, { x: 0, z: -6 }); // they keep walking back into the barrier (AI on)
    h.world.setSpellLoadout(["aero", "ice", "thunder", "heal"]);
    expect(h.world.style.addHit("blade.s2", 9001, 10)).toBe(10); // a real move, used once before the cast
    const ev = play(h, 20 + AERO.frames, [{ at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot1"] }, { at: 8, release: ["magicDeck"] }]);
    const aero = ev.filter((e) => e.type === "hit" && e.attacker === PLAYER_ID && e.move === "magic.aero");
    const ticks = aero.filter((e) => e.at > aero[0]!.at); // after the cast pulse
    expect(ticks.length, "barrier ticks").toBeGreaterThanOrEqual(5);
    // the whole cast (pulse + every tick) is one entry; the real move is still remembered
    expect(h.world.style.memory.filter((m) => m === "magic.aero")).toEqual(["magic.aero"]);
    expect(h.world.style.addHit("blade.s2", 9002, 10)).toBe(5); // x0.5
    h.dispose();
  });

  it("a splash kill pays the kill bonus at the freshness of the swing that splashed", async () => {
    // the blade string on a dummy splashes an imp beside it that has less HP than the splash damage
    const h = await arena({ at: [0, 0.3] });
    h.world.setAi(false);
    const id = h.world.spawn("imp", 1, { x: 0, z: 5 })[0]!;
    h.world.enemyById(id)!.hp = 2;
    const s = h.world.style;
    const kills: { target: number; pts: number }[] = [];
    const addKill = s.addKill.bind(s);
    s.addKill = (move: string, use: number, target = -1) => {
      const pts = addKill(move, use, target);
      kills.push({ target, pts });
      return pts;
    };
    const ev = play(h, 110, [{ at: 0, tap: ["attack"] }, { at: 8, tap: ["attack"] }, { at: 22, tap: ["attack"] }, { at: 36, tap: ["attack"] }]);
    expect(ev.some((e) => e.type === "death" && e.actor === id)).toBe(true);
    expect(ev.some((e) => e.type === "hit" && e.target === id)).toBe(false); // the splash alone killed it
    expect(kills).toEqual([{ target: id, pts: STYLE.killBonus }]); // a fresh swing: x1
    h.dispose();
  });
});
