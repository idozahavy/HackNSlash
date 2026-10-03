import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { GRAVITY } from "../src/combat/decks";
import type { GameEvent } from "../src/combat/events";
import { COMBO_TIMING as T } from "../src/combat/moves/blade";
import { ENEMIES } from "../src/combat/moves/enemies";
import { PLAYER_ID, type EnemyKind } from "../src/combat/types";
import { angleDiff, yawTo } from "../src/combat/vec";
import { WELL_TURN } from "../src/combat/wells";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { Enemy } from "../src/sim/enemies";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Playtest 2 #9: an enemy hit in the back must not snap round to face the hero. It turns at its own
 * turn rate (the shield brute slowly: flanking it pays off), its attacks start only once it faces the
 * hero, and training dummies keep turning to face each hit (they exist to show hit reactions).
 */

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

const DT = 1 / 60;
const DEG = Math.PI / 180;
const taps = (...frames: number[]) => frames.map((at) => ({ at, tap: ["attack"] }));
/** Unsigned angle between the enemy's facing and the direction to the hero. */
const facingError = (w: World, e: Enemy) => Math.abs(angleDiff(e.yaw, yawTo(e.pos, w.player.pos)));

/** A world without the training dummies, the hero at `hero` and one enemy of `kind` at `at`, facing the hero (AI off). */
async function oneEnemy(kind: EnemyKind, at: [number, number], hero: [number, number] = [0, -8]) {
  const h = await headlessWorld(1);
  for (const t of h.world.targets) t.kill(1e9);
  h.world.player.place(new Vector3(hero[0], 0, hero[1]), 0);
  h.idle(2);
  const [id] = h.world.spawn(kind, 1, { x: at[0], z: at[1] });
  h.world.setAi(false);
  h.idle(1);
  return { h, e: h.world.enemyById(id!)! };
}

/** Puts the hero at (x, z) facing the enemy. */
function heroAt(h: H, e: Enemy, x: number, z: number): void {
  const at = new Vector3(x, 0, z);
  h.world.player.place(at, yawTo(at, e.pos));
  h.idle(2);
  h.world.drainEvents();
}

/**
 * Steps the world with a scripted hero; `each` runs after every step with that step's events. The camera yaw is
 * world-fixed (`cam`, default 0: script moves are world directions); tests where the enemy must attack pass the
 * hero's facing, so it is in front of the camera (round 12: the attack director gives no slot behind it).
 */
function play(h: H, frames: number, script: unknown[], each?: (i: number, events: GameEvent[]) => void, cam = 0): Ev[] {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const out: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(cam), DT);
    const evs = h.world.drainEvents();
    for (const ev of evs) out.push({ ...ev, at: i });
    each?.(i, evs);
  }
  return out;
}

describe("enemies turn at their own rate after a hit (playtest 2 #9)", () => {
  // the wisp hovers out of sword reach: it is hit from behind with a jump + air attack
  const cases: { kind: EnemyKind; at: [number, number]; behind: [number, number]; script: unknown[] }[] = [
    { kind: "brute", at: [0, -5.8], behind: [0, -3.6], script: taps(0) },
    { kind: "imp", at: [0, -5.8], behind: [0, -4.4], script: taps(0) },
    { kind: "gunner", at: [0, -5.8], behind: [0, -4.4], script: taps(0) },
    { kind: "wisp", at: [0, -6.4], behind: [0, -4.8], script: [{ at: 0, tap: ["jump"] }, ...taps(12, 20)] },
  ];
  for (const c of cases) {
    it(`a ${c.kind} hit in the back does not snap round: at most turnRate * dt per step, and it still comes round to the hero`, async () => {
      const { h, e } = await oneEnemy(c.kind, c.at);
      heroAt(h, e, ...c.behind);
      expect(facingError(h.world, e)).toBeGreaterThan(170 * DEG); // its back to the hero
      const maxStep = ENEMIES[c.kind].turnRate * DT + 1e-9;
      let hitAt = -1;
      let worst = 0;
      let cameRound = -1;
      let prev = e.yaw;
      play(h, 300, c.script, (i, evs) => {
        if (hitAt < 0 && evs.some((x) => x.type === "hit" && x.target === e.id)) {
          hitAt = i;
          h.world.setAi(true); // from here on it fights back
        }
        // the hit step itself and the 90 after it
        if (hitAt >= 0 && i <= hitAt + 90) worst = Math.max(worst, Math.abs(angleDiff(prev, e.yaw)));
        if (hitAt >= 0 && cameRound < 0 && facingError(h.world, e) < 15 * DEG) cameRound = i;
        prev = e.yaw;
      });
      expect(hitAt).toBeGreaterThanOrEqual(0);
      expect(worst / DEG).toBeLessThanOrEqual(maxStep / DEG);
      expect(cameRound).toBeGreaterThan(hitAt); // it does turn round, at its own pace
      h.dispose();
    }, 30000);
  }

  it("a brute hit in the back by s1 s2 s3 is still open from behind ~45 frames later (its shield has not swung round)", async () => {
    const { h, e } = await oneEnemy("brute", [0, -5.8]);
    heroAt(h, e, 0, -3.6);
    e.mind.cooldown = 10_000; // it never attacks here (an attack lowers the shield): only where its shield faces counts
    h.world.setAi(true);
    let lastString = -1;
    const shieldUp: boolean[] = [];
    // the camera behind the hero, looking at the brute (as in play): a brute out of the frame now walks round into
    // it (round 12 review), which a camera fixed the other way would set off; the step in is stick-forward
    const evs = play(h, 160, [...taps(0, 8, 22), { at: 60, move: [0, 1] }, { at: 64, move: [0, 0] }, ...taps(76)], (i, ev) => {
      if (ev.some((x) => x.type === "hit" && x.target === e.id && x.move === "blade.s3")) lastString = i;
      shieldUp[i] = e.guarding;
    }, h.world.player.yaw);
    const onBrute = evs.filter((x): x is Extract<GameEvent, { type: "hit" }> & { at: number } => x.type === "hit" && x.target === e.id);
    expect(onBrute.slice(0, 3).map((x) => x.move)).toEqual(["blade.s1", "blade.s2", "blade.s3"]);
    const late = onBrute.find((x) => x.at > lastString + 30);
    expect(late, "the follow-up s1 lands").toBeDefined();
    expect(late!.at - lastString).toBeGreaterThanOrEqual(40);
    expect(late!.at - lastString).toBeLessThanOrEqual(55);
    expect(shieldUp[late!.at - 1], "its shield was up, just on the wrong side").toBe(true);
    expect(evs.filter((x) => x.type === "guard")).toEqual([]);
    h.dispose();
  }, 30000);

  it("the brute starts an attack only within 30 deg of facing the hero (it turns round first), and that attack connects", async () => {
    // the hero stands right behind it, inside its reach, and does nothing
    const { h, e } = await oneEnemy("brute", [0, -5.8]);
    heroAt(h, e, 0, -4.0);
    expect(facingError(h.world, e)).toBeGreaterThan(170 * DEG);
    h.world.setAi(true);
    const starts: { at: number; err: number; move: string }[] = [];
    const evs = play(h, 360, [], (i, ev) => {
      for (const x of ev) if (x.type === "moveStart" && x.actor === e.id) starts.push({ at: i, err: facingError(h.world, e), move: x.move });
    }, h.world.player.yaw);
    expect(starts.length).toBeGreaterThanOrEqual(1);
    for (const s of starts) expect(s.err).toBeLessThanOrEqual(30 * DEG + 1e-9);
    const first = starts[0]!;
    const hit = evs.find((x) => x.type === "hit" && x.target === PLAYER_ID && x.attacker === e.id);
    expect(hit, "the first attack connects").toMatchObject({ move: first.move });
    expect(hit!.at).toBeGreaterThan(first.at);
    expect(hit!.at).toBeLessThan(first.at + 60);
    h.dispose();
  }, 30000);

  // imps, gunners and wisps need no facing gate: they turn fast and track the hero until their strike / shot
  // (claw 12 frames at 14 rad/s, lunge 16, gunner shot 46 at 8 rad/s, wisp cast 40 at 6 rad/s)
  for (const c of cases.filter((x) => x.kind !== "brute")) {
    it(`a ${c.kind} hit in the back and ready at once still lands its first attack (no facing gate needed)`, async () => {
      const { h, e } = await oneEnemy(c.kind, c.at);
      heroAt(h, e, ...c.behind);
      let hitAt = -1;
      let start: { at: number; err: number } | null = null;
      let landed = -1;
      play(h, 400, c.script, (i, evs) => {
        if (hitAt < 0 && evs.some((x) => x.type === "hit" && x.target === e.id)) {
          hitAt = i;
          h.world.setAi(true);
        }
        if (hitAt >= 0 && !e.stunned && e.mind.attack === null && start === null) e.mind.cooldown = 0; // ready the moment it recovers
        for (const x of evs) {
          if (x.type === "moveStart" && x.actor === e.id && start === null) start = { at: i, err: facingError(h.world, e) };
          if (x.type === "hit" && x.target === PLAYER_ID && x.attacker === e.id && landed < 0) landed = i;
        }
      }, h.world.player.yaw);
      expect(start, "it attacks").not.toBeNull();
      expect(landed, "its first attack lands").toBeGreaterThan(start!.at);
      h.dispose();
    }, 30000);
  }

  it("Gravity turns its victims toward the well over the pull, never in one step", async () => {
    // a brute and an imp in front of the hero, both turned away from where the well forms
    const { h, e: brute } = await oneEnemy("brute", [0, -3.5], [0, -6]);
    const [iid] = h.world.spawn("imp", 1, { x: 1.5, z: -4.5 });
    h.world.setAi(false);
    const imp = h.world.enemyById(iid!)!;
    h.world.player.place(new Vector3(0, 0, -6), 0);
    brute.yaw = 0; // facing +z: the well (above the hero's front) is behind it
    imp.yaw = Math.PI / 2;
    h.idle(2);
    h.world.setSpellLoadout(["gravity", "ice", "thunder", "heal"]);
    h.world.drainEvents();
    const prev = new Map([[brute.id, brute.yaw], [imp.id, imp.yaw]]);
    let worst = 0;
    let pullAt = -1;
    let caught: number[] = [];
    const facingWell = new Map<number, number>();
    play(h, 60, [{ at: 2, tap: ["slot1"] }], (i, evs) => {
      if (pullAt < 0 && evs.some((x) => x.type === "gravityWell" && x.phase === "pull")) {
        pullAt = i;
        caught = [...h.world.fields.gravity.ids];
      }
      const c = h.world.fields.gravity.center;
      for (const t of [brute, imp]) {
        worst = Math.max(worst, Math.abs(angleDiff(prev.get(t.id)!, t.yaw)));
        prev.set(t.id, t.yaw);
        if (pullAt >= 0 && !facingWell.has(t.id) && Math.abs(angleDiff(t.yaw, yawTo(t.pos, c))) < 5 * DEG) facingWell.set(t.id, i - pullAt);
      }
    });
    expect(pullAt).toBeGreaterThanOrEqual(0);
    expect(caught).toEqual(expect.arrayContaining([brute.id, imp.id]));
    expect(worst / DEG).toBeLessThanOrEqual((WELL_TURN * DT) / DEG + 1e-9);
    // both end up facing the well within the pull (~0.5 s)
    expect(facingWell.get(brute.id)).toBeLessThanOrEqual(GRAVITY.pullFrames);
    expect(facingWell.get(imp.id)).toBeLessThanOrEqual(GRAVITY.pullFrames);
    h.dispose();
  }, 30000);

  it("a splash stagger does not turn a nearby enemy round to the splash", async () => {
    // an imp takes an Eclipse Breaker (splash 4 m); a brute 3 m away, turned away from it, is splashed in the back
    const { h, e: imp } = await oneEnemy("imp", [0, -6.5]);
    const [bid] = h.world.spawn("brute", 1, { x: 3, z: -6 });
    h.world.setAi(false);
    const brute = h.world.enemyById(bid!)!;
    brute.yaw = Math.PI / 2; // facing +x: the imp is behind it
    h.world.player.place(new Vector3(0, 0, -8), 0);
    h.idle(2);
    h.world.drainEvents();
    const yaw0 = brute.yaw;
    const evs = play(h, 26 + T.charge1 + 30, [{ at: 0, press: ["attack"] }, { at: 26 + T.charge1 + 5, release: ["attack"] }]);
    const splash = evs.find((x) => x.type === "hit" && x.target === imp.id && x.move === "blade.charge");
    expect(splash, "the Eclipse Breaker lands on the imp").toBeDefined();
    expect(brute.hurt.lastHitFrame, "the brute was splashed").toBeGreaterThanOrEqual(0);
    expect(brute.hp).toBeLessThan(ENEMIES.brute.hp);
    expect(Math.abs(angleDiff(yaw0, brute.yaw))).toBeLessThan(1e-9); // AI off: nothing turns it
    h.dispose();
  }, 30000);

  it("training dummies still turn to face each hit at once", async () => {
    const h = await headlessWorld(1);
    const dummy = h.world.targets.find((t) => t.kind === "dummy")!;
    expect(dummy.yaw).toBeCloseTo(Math.PI, 9); // spawned facing -z
    // hit it from its right side (+x)
    const at = new Vector3(dummy.pos.x + 1.8, 0, dummy.pos.z);
    h.world.player.place(at, yawTo(at, dummy.pos));
    h.idle(2);
    h.world.drainEvents();
    let hitAt = -1;
    let yawAfter = NaN;
    play(h, 20, taps(0), (i, evs) => {
      if (hitAt < 0 && evs.some((x) => x.type === "hit" && x.target === dummy.id)) {
        hitAt = i;
        yawAfter = dummy.yaw;
      }
    });
    expect(hitAt).toBeGreaterThanOrEqual(0);
    expect(Math.abs(angleDiff(yawAfter, Math.PI / 2))).toBeLessThan(0.05); // faces +x, toward the hero
    h.dispose();
  }, 30000);
});
