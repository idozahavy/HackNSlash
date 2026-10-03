import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { DIFFICULTIES, type Difficulty } from "../src/combat/difficulty";
import { ENEMY_PROJECTILES } from "../src/combat/moves/enemies";
import { PLAYER_ID } from "../src/combat/types";
import { emptyFrame } from "../src/input/actions";
import { CROWDS, mergeRuns, runCrowd, type CrowdMode, type CrowdName, type CrowdRun } from "./helpers/crowd";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Crowd pressure per Enemy AI difficulty (playtest 2 #11: "more than 3 enemies ... all attack at once").
 * Mixed crowds of 4 / 6 / 10 round a hero who stands still, guards (locked on) or fights (locked on, mashing
 * blade attacks), seeds 1-3, 22 s each, Damage difficulty set to the same level. Before the attack director (the
 * round 7 rule: 2 melee tokens, ranged free, a freed token taken the next step) the same runs measured: up to 3 / 4 / 5
 * attackers at once, attack starts on the same frame, 31-53% of them from more than 110 degrees off the camera,
 * 11-13 HP/s standing (KO in 3-5 s).
 */

const SEEDS = [1, 2, 3];
const runs = new Map<string, CrowdRun>();
async function crowd(ai: Difficulty, name: CrowdName, mode: CrowdMode): Promise<CrowdRun> {
  const key = `${ai}.${name}.${mode}`;
  let r = runs.get(key);
  if (!r) {
    const rs: CrowdRun[] = [];
    for (const seed of SEEDS) rs.push(await runCrowd({ mix: CROWDS[name], mode, seed, frames: 1320, ai, damage: ai }));
    r = mergeRuns(rs);
    runs.set(key, r);
  }
  return r;
}
const NAMES = Object.keys(CROWDS) as CrowdName[];

describe("attack director: crowd pressure per Enemy AI difficulty", () => {
  for (const name of NAMES) {
    it(`Easy, ${name}: one attacker at a time, 40+ frames between attack starts, only in front of the camera, no knockout`, async () => {
      for (const mode of ["stand", "guard"] as const) {
        const r = await crowd("easy", name, mode);
        expect(r.starts, mode).toBeGreaterThan(5); // they do attack
        expect(r.maxAttackers, mode).toBeLessThanOrEqual(1);
        expect(r.minStartGap, mode).toBeGreaterThanOrEqual(40);
        expect(r.maxOff, mode).toBeLessThanOrEqual(90.5); // the camera cone (a slot held a little past it never starts there)
        expect(r.behind110, mode).toBe(0);
        expect(r.koS, mode).toBe(null);
      }
      expect((await crowd("easy", name, "stand")).dps).toBeLessThan(4);
    }, 60000);

    it(`Normal, ${name}: at most 2 attackers, 25+ frames between attack starts, none from behind the camera, standing KO no sooner than 9 s`, async () => {
      for (const mode of ["stand", "guard"] as const) {
        const r = await crowd("normal", name, mode);
        expect(r.maxAttackers, mode).toBeLessThanOrEqual(2);
        expect(r.minStartGap, mode).toBeGreaterThanOrEqual(25);
        expect(r.maxOff, mode).toBeLessThanOrEqual(100.5);
      }
      const stand = await crowd("normal", name, "stand");
      const guard = await crowd("normal", name, "guard");
      expect(stand.dps).toBeGreaterThan(4); // still a fight
      expect(stand.dps).toBeLessThan(9);
      expect(stand.koS === null || stand.koS >= 9).toBe(true);
      expect(guard.dps).toBeLessThan(stand.dps * 0.7); // guarding pays off: the attacks come from where he can see them
    }, 60000);

    // review of round 12: waiting enemies used to idle behind the camera (61-65% of their ready time on Normal)
    it(`Normal, ${name}: waiting enemies wait in the frame, and a lock-on fighter never goes long without an attack`, async () => {
      for (const mode of ["stand", "guard"] as const) expect((await crowd("normal", name, mode)).readyBehind, mode).toBeLessThan(0.15);
      const fight = await crowd("normal", name, "fight");
      expect(fight.maxOff).toBeLessThanOrEqual(100.5);
      expect(fight.readyBehind).toBeLessThan(0.5);
      expect(fight.startsPer10s).toBeGreaterThan(3.5);
      // per kind (pooled over the seeds; kinds with 20+ s of ready time): back in view quickly, the slow brute too
      for (const [kind, [ready, off]] of Object.entries(fight.readyByKind)) if (ready >= 1200) expect(off / ready, kind).toBeLessThan(0.4);
      expect(fight.longestGapS).toBeLessThan(6);
    }, 60000);

    it(`Hard, ${name}: the old pressure (ranged beside the 2 melee slots, from anywhere), only a 10-frame breather between melee starts`, async () => {
      const stand = await crowd("hard", name, "stand");
      expect(stand.dps).toBeGreaterThan(8);
      expect(stand.behind90).toBeGreaterThan(0.3);
      expect(stand.koS).not.toBe(null);
    }, 60000);

    it(`${name}: Easy < Normal < Hard, standing and guarding`, async () => {
      for (const mode of ["stand", "guard"] as const) {
        const e = await crowd("easy", name, mode);
        const n = await crowd("normal", name, mode);
        const h = await crowd("hard", name, mode);
        expect(e.dps, mode).toBeLessThan(n.dps);
        expect(n.dps, mode).toBeLessThan(h.dps);
      }
    }, 60000);
  }

  it("deterministic per preset: same seed, same attack starts", async () => {
    for (const ai of DIFFICULTIES) {
      const a = await runCrowd({ mix: CROWDS.n6, mode: "stand", seed: 7, frames: 600, ai, damage: ai });
      const b = await runCrowd({ mix: CROWDS.n6, mode: "stand", seed: 7, frames: 600, ai, damage: ai });
      expect(a.log.length).toBeGreaterThan(0);
      expect(b.log).toBe(a.log);
      expect(b.dps).toBe(a.dps);
    }
  }, 60000);
});

describe("difficulty in the World", () => {
  it("defaults to Normal / Normal; WorldOptions and setDifficulty set either; bad values throw", async () => {
    const h = await headlessWorld(1);
    expect(h.world.difficulty).toEqual({ ai: "normal", damage: "normal" });
    h.world.setDifficulty({ ai: "easy" });
    expect(h.world.difficulty).toEqual({ ai: "easy", damage: "normal" });
    h.world.setDifficulty({ damage: "hard" });
    expect(h.world.difficulty).toEqual({ ai: "easy", damage: "hard" });
    expect(h.world.snapshot().difficulty).toEqual({ ai: "easy", damage: "hard" });
    for (const bad of ["insane", 2, null, "Easy"]) {
      expect(() => h.world.setDifficulty({ ai: bad })).toThrow();
      expect(() => h.world.setDifficulty({ damage: bad })).toThrow();
    }
    expect(h.world.difficulty).toEqual({ ai: "easy", damage: "hard" });
    h.dispose();
  });

  /** One imp claws (or a gunner shoots) a hero standing in front of the camera; the first blow's damage. */
  async function firstBlow(damage: Difficulty, kind: "imp" | "gunner"): Promise<{ hit: number; hurt: number; hp: number }> {
    const h = await headlessWorld(1);
    try {
      const w = h.world;
      for (const t of w.targets) t.kill(1e9);
      w.setDifficulty({ ai: "hard", damage }); // same attack timing for every damage level
      w.player.place(new Vector3(0, 0, -8), 0);
      h.idle(2);
      w.spawn(kind, 1, kind === "imp" ? { x: 0, z: -6 } : { x: 0, z: 0 });
      for (let i = 0; i < 400; i++) {
        w.step(emptyFrame(0), 1 / 60);
        const evs = w.drainEvents();
        const hit = evs.find((e) => e.type === "hit" && e.target === PLAYER_ID);
        const hurt = evs.find((e) => e.type === "playerHurt");
        if (hit && hit.type === "hit" && hurt && hurt.type === "playerHurt") return { hit: hit.damage, hurt: hurt.damage, hp: w.player.hp };
      }
      throw new Error("no blow landed");
    } finally {
      h.dispose();
    }
  }

  it("Damage difficulty scales every enemy hit on the hero: claw 6 -> 4 / 5 / 6, bullet 7 -> 4 / 6 / 7 (rounded like any hit)", async () => {
    const bullet = ENEMY_PROJECTILES.find((p) => p.kind === "bullet")!.hit.damage;
    expect(bullet).toBe(7);
    const want: Record<Difficulty, [number, number]> = { easy: [4, 4], normal: [5, 6], hard: [6, 7] };
    for (const d of DIFFICULTIES) {
      const claw = await firstBlow(d, "imp");
      expect(claw, d).toEqual({ hit: want[d][0], hurt: want[d][0], hp: 100 - want[d][0] });
      const shot = await firstBlow(d, "gunner");
      expect(shot.hurt, d).toBe(want[d][1]);
    }
  }, 60000);
});
