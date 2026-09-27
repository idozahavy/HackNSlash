import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { GRAVITY, MAGNET } from "../src/combat/decks";
import type { GameEvent } from "../src/combat/events";
import { PLAYER_ID } from "../src/combat/types";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Round 9 review pass (Opus): regressions for the bugs found in the magic (Gravity / Magnet / Aero)
 * and guns (shotgun / rocket / spread) builds. Each test was red before its fix.
 */

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Ev = GameEvent & { at: number };
type HitEv = Extract<GameEvent, { type: "hit" }> & { at: number };

async function arena(opts: { at?: [number, number]; yaw?: number } = {}) {
  const h = await headlessWorld(1);
  for (const t of h.world.targets) t.kill(1e9); // training dummies out of the way
  const [x, z] = opts.at ?? [0, -8];
  h.world.player.place(new Vector3(x, 0, z), opts.yaw ?? 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

function play(h: H, frames: number, script: unknown[] = []) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(0), 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  const hits = events.filter((e): e is HitEv => e.type === "hit");
  return { snaps, events, hits, byHero: hits.filter((e) => e.attacker === PLAYER_ID) };
}

const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);
/** Hold the magic deck modifier and tap a slot (1-4) at `at`. */
const cast = (at: number, slot: 1 | 2 | 3 | 4) => [{ at, press: ["magicDeck"] }, { at: at + 2, tap: [`slot${slot}`] }, { at: at + 4, release: ["magicDeck"] }];
const enemyAt = (s: Snap, id: number) => s.enemies.find((e) => e.id === id)!;

describe("round 9 review: wells (Gravity, Magnet)", () => {
  it("re-casting Gravity while its well still runs crushes the running clump first (the first crush is never lost)", async () => {
    const h = await arena();
    const imps = h.world.spawn("imp", 3, { x: 0, z: -5 });
    h.world.setAi(false);
    h.world.setSpellLoadout(["gravity", "ice", "thunder", "heal"]);
    // the first well spawns ~frame 16 and would crush ~54 frames later; the second cast lands inside that window
    const r = play(h, 200, [...cast(0, 1), ...cast(40, 1)]);
    expect(of(r, "spell").filter((e) => e.spell === "gravity")).toHaveLength(2);
    const crushes = of(r, "gravityWell").filter((e) => e.phase === "crush");
    expect(crushes).toHaveLength(2);
    // every imp took both crushes
    for (const id of imps) expect(r.byHero.filter((e) => e.target === id && e.move === "magic.gravity").length).toBe(2);
    h.dispose();
  });

  it("Gravity takes over a Magnet clump: the crush drops the victims instead of the orb still holding them", async () => {
    const h = await arena();
    const imps = h.world.spawn("imp", 3, { x: 0, z: -3 }); // the Magnet orb forms MAGNET.ahead m ahead
    h.world.setAi(false);
    h.world.setSpellLoadout(["magnet", "gravity", "thunder", "heal"]);
    const r = play(h, 200, [...cast(0, 1), ...cast(50, 2)]);
    const crush = of(r, "gravityWell").find((e) => e.phase === "crush")!;
    expect(crush).toBeDefined();
    const magnetEnds = 14 + MAGNET.pullFrames + MAGNET.holdFrames; // when the orb alone would let go
    expect(crush.at + 40).toBeLessThan(magnetEnds);
    // within 40 frames of the crush every victim is back on the floor, long before the orb would let go
    for (const id of imps) {
      const floored = r.snaps.slice(crush.at, crush.at + 40).some((s) => enemyAt(s, id).pos[1] <= 0.01);
      expect(floored, `imp ${id} dropped`).toBe(true);
    }
    // and nobody took a Magnet tick after Gravity claimed them
    const ticksAfter = r.byHero.filter((e) => e.move === "magic.magnet" && e.at > crush.at - GRAVITY.holdFrames - GRAVITY.pullFrames);
    expect(ticksAfter).toEqual([]);
    h.dispose();
  });

  it("an enemy pulled into a well drops what it was doing (reads as helpless, not frozen mid-walk)", async () => {
    const h = await arena();
    const imps = h.world.spawn("imp", 3, { x: 0, z: -3 });
    h.world.setSpellLoadout(["gravity", "ice", "thunder", "heal"]); // AI on: the imps walk in
    const r = play(h, 16 + 20, cast(0, 1));
    const pull = of(r, "gravityWell").find((e) => e.phase === "pull")!;
    expect(pull).toBeDefined();
    for (const id of imps) expect(h.world.enemyById(id)!.mind.view.state, `imp ${id}`).toBe("hurt");
    h.dispose();
  });

  it("the clump keeps distinct bodies: no two victims' centres closer than their silhouettes (imps are 1.1 m tall)", async () => {
    const h = await arena();
    const imps = h.world.spawn("imp", 8, { x: 0, z: -4 });
    h.world.setAi(false);
    h.world.setSpellLoadout(["gravity", "ice", "thunder", "heal"]);
    const r = play(h, 16 + GRAVITY.pullFrames + 6, cast(0, 1));
    const s = r.snaps.at(-1)!;
    const imp = h.world.enemyById(imps[0]!)!;
    const room = 2 * Math.max(imp.radius, imp.height * 0.4); // one silhouette's width, or most of its height
    const pos = imps.map((id) => enemyAt(s, id).pos);
    let closest = Infinity;
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
      closest = Math.min(closest, Math.hypot(pos[i]![0] - pos[j]![0], pos[i]![1] - pos[j]![1], pos[i]![2] - pos[j]![2]));
    }
    expect(closest).toBeGreaterThanOrEqual(room);
    // and the bodies sit round the ball (3 m up), not stacked on top of it
    const meanCentre = pos.reduce((a, p) => a + p[1] + 1.1 * 0.55, 0) / pos.length;
    expect(Math.abs(meanCentre - GRAVITY.height)).toBeLessThan(0.6);
    h.dispose();
  });
});

describe("round 11: wells pull the training dummies too (round 9 left them alone)", () => {
  it("Gravity pulls the enemies and a training dummy in the reach into its clump", async () => {
    const h = await headlessWorld(1);
    h.world.player.place(new Vector3(0, 0, -1), 0); // the dummies stand at (0,2), (-4,5), (4,5)
    h.idle(2);
    const dummy = h.world.targets.find((t) => !t.enemy)!;
    const at = dummy.pos.clone();
    const [imp] = h.world.spawn("imp", 1, { x: 2, z: -1 });
    h.world.setAi(false);
    h.world.setSpellLoadout(["gravity", "ice", "thunder", "heal"]);
    const r = play(h, 16 + GRAVITY.pullFrames + 4, cast(0, 1));
    expect(enemyAt(r.snaps.at(-1)!, imp!).pos[1]).toBeGreaterThan(1); // the imp is up in the clump
    expect(Vector3.Distance(dummy.pos, at)).toBeGreaterThan(1); // and so is the dummy
    expect(dummy.pos.y).toBeGreaterThan(1);
    h.dispose();
  });
});

describe("round 9 review: guns", () => {
  it("round 11: the shotgun (no point-blank blast now) hits what is in front of the muzzle harder up close, not an enemy right behind the hero", async () => {
    const h = await arena();
    h.world.setAi(false);
    const [front] = h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    const [behind] = h.world.spawn("imp", 1, { x: 0, z: -9 });
    h.world.player.guns.view.gun = "shotgun";
    const r = play(h, 30, [{ at: 0, tap: ["lock"] }, { at: 2, tap: ["shoot"] }]);
    expect(r.snaps[1]!.lock).toBe(front);
    const onFront = r.byHero.filter((e) => e.target === front);
    expect(onFront.length).toBeGreaterThan(2);
    expect(onFront.every((e) => e.reaction === "knockback" && e.move === "guns.shotgun")).toBe(true); // pellets only: no stagger blast
    expect(onFront.every((e) => e.damage >= 4)).toBe(true); // 1.5 m away: near full pellet damage
    expect(r.byHero.filter((e) => e.target === behind)).toEqual([]);
    h.dispose();
  });
});
