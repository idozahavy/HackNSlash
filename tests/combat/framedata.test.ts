import { describe, expect, it } from "vitest";
import { findFrameData, frameData, frameTables, movePhase } from "../../src/combat/framedata";
import { ENEMIES, ENEMY_KINDS } from "../../src/combat/moves/enemies";
import { COMBO_TIMING } from "../../src/combat/moves/blade";
import { BLADE, GAUNTLETS, SCYTHE, WHIP } from "../../src/combat/movesets";

const fd = (id: string) => findFrameData(id)!;

describe("frame data", () => {
  it("blade s1: startup, active window, recovery, cancel, on-hit advantage, damage", () => {
    const s1 = fd("blade.s1");
    expect(s1).toMatchObject({ total: 26, startup: 6, recovery: 16, cancelFrom: 13, interruptFrom: 13, damage: 10, weapon: "blade", anim: "blade.s1" });
    expect(s1.active).toEqual([{ kind: "hit", from: 6, to: 10, every: undefined, reaction: "flinch", damage: 10, breaksGuard: undefined }]);
    expect(s1.onHit).toBe(20 - (13 - 6)); // victim stun 20, the hero can chain 7 frames after the hit starts
  });

  it("knockdowns have no meaningful advantage; multi-hits count every tick; plunges recover from landing", () => {
    expect(fd("blade.launcher").onHit).toBe(null);
    expect(fd("blade.s4").onHit).toBe(null);
    expect(fd("blade.flurry").damage).toBe(3 * Math.ceil(36 / 4) + 14);
    const plunge = fd("blade.plunge");
    expect(plunge.recovery).toBe(22);
    expect(plunge.active.at(-1)).toMatchObject({ kind: "land", from: 0, to: 4 });
    expect(fd("blade.throw").active).toEqual([{ kind: "projectile", from: 9, to: 10, what: "bladeThrow" }]);
    expect(fd("gauntlets.throw").active).toMatchObject([{ kind: "release", from: 10, reaction: "knockback" }]);
    expect(fd("gauntlets.hold").startup).toBe(null);
    expect(fd("gauntlets.haymaker").active[0]!.breaksGuard).toBe(true);
  });

  it("tables cover every moveset once, with combo windows on the weapon tables", () => {
    const t = frameTables();
    const tab = (id: string) => t.find((x) => x.id === id)!;
    expect(t.map((x) => x.id)).toEqual(["blade", "gauntlets", "whip", "scythe", "spells", "items", "reactions", "abilities", "burst", "enemies"]);
    expect(t[0]!.moves).toHaveLength(BLADE.moves.size);
    expect(t[1]!.moves).toHaveLength(GAUNTLETS.moves.size);
    expect(tab("whip").moves).toHaveLength(WHIP.moves.size);
    expect(tab("scythe").moves).toHaveLength(SCYTHE.moves.size);
    expect(t[0]!.timing).toMatchObject({ chainGrace: COMBO_TIMING.chainGrace, pauseMin: COMBO_TIMING.pauseMin, pauseMax: COMBO_TIMING.pauseMax, buffer: COMBO_TIMING.buffer });
    expect(tab("spells").moves.map((m) => [m.id, m.cost, m.startup])).toEqual([
      ["magic.fire", 12, 10], ["magic.ice", 14, 10], ["magic.thunder", 18, 14], ["magic.heal", 40, 18],
      ["magic.gravity", 26, 14], ["magic.aero", 16, 10], ["magic.magnet", 24, 14],
    ]);
    expect(tab("items").moves.map((m) => m.note)).toEqual(["+30% HP at frame 18", "+50% MP at frame 18", "+100% HP, +100% MP at frame 18", "+60% HP at frame 18"]);
    expect(tab("reactions").moves.map((m) => m.id)).toEqual(["react.counter", "react.finisher", "react.shieldCrash", "react.snare"]);
    expect(tab("abilities").moves.map((m) => [m.id, m.anim, m.startup])).toEqual([["ability.explosion", "ability.explosion", 12]]);
    expect(tab("burst").moves.map((m) => [m.id, m.anim, m.startup])).toEqual([["burst.escape", "burst.escape", 3]]);
    expect(tab("enemies").moves).toHaveLength(ENEMY_KINDS.reduce((n, k) => n + ENEMIES[k].attacks.length, 0));
    expect(fd("imp.claw")).toMatchObject({ kind: "imp", tell: 12, cooldown: [40, 70], startup: 16 });
    const ids = t.flatMap((x) => x.moves.map((m) => m.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(frameTables()).toBe(t); // built once
  });

  it("every row is consistent: windows inside the move, startup = first window, recovery >= 0", () => {
    for (const table of frameTables()) {
      for (const m of table.moves) {
        const timed = m.active.filter((w) => w.kind !== "land");
        for (const w of timed) {
          expect(w.from).toBeGreaterThanOrEqual(0);
          expect(w.to).toBeLessThanOrEqual(m.total);
          expect(w.to).toBeGreaterThan(w.from);
        }
        expect(m.startup).toBe(timed[0]?.from ?? null);
        expect(m.recovery).toBeGreaterThanOrEqual(0);
        expect(m.cancelFrom).toBeLessThanOrEqual(m.total);
      }
    }
  });

  it("movePhase: startup before the first active frame, active through the last window, then recovery", () => {
    const s1 = fd("blade.s1");
    expect([0, 5, 6, 9, 10, 25].map((f) => movePhase(s1, f))).toEqual(["startup", "startup", "active", "active", "recovery", "recovery"]);
    const sweep = fd("blade.sweep"); // two hits 8..14 and 20..26: the gap counts as active
    expect(movePhase(sweep, 16)).toBe("active");
    expect(movePhase(fd("gauntlets.hold"), 10)).toBe("startup");
    expect(frameData(BLADE.move("blade.s1"))).toEqual(s1);
  });
});
