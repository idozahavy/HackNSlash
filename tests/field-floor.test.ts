import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import type { HitResult } from "../src/combat/hits";
import { SCYTHE, WHIP } from "../src/combat/movesets";
import { HOOK } from "../src/combat/moves/scythe";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * The floor API (sim/ground.ts) on the round 9 moves that merged after the field pass: whip pulls and reels,
 * the scythe's hook-and-drag, grapple throws. Each runs on a real field slope (the hill east of the spawn
 * rises ~0.24 m per m toward +x round (20..28, 3); the south slope dips below y = 0 toward (36, -60)).
 */

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };
type Hit = Extract<GameEvent, { type: "hit" }> & { at: number };

/** Scripted play with the camera looking along `cam` (stick up = toward the camera's facing); `each` runs after every step. */
function play(h: H, script: unknown[], frames: number, cam: number, each?: (i: number, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(cam), 1 / 60);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
    each?.(i, h.world);
  }
  return { events, hits: events.filter((e): e is Hit => e.type === "hit"), moves: events.flatMap((e) => (e.type === "moveStart" && e.actor === 0 ? [e.move] : [])) };
}

/** Field world, AI off, hero at (x, z) on the terrain facing `yaw` (the camera looks the same way). */
async function field(x: number, z: number, yaw: number) {
  const h = await headlessWorld(1, "field");
  const w = h.world;
  w.setAi(false);
  w.player.place(new Vector3(x, w.groundY(x, z), z), yaw);
  h.idle(2);
  w.drainEvents();
  return { h, w };
}

/** Feet height over the floor under an enemy (0 = standing on it). */
const overFloor = (w: World, id: number) => {
  const e = w.enemyById(id)!;
  return e.pos.y - w.floorAt(e.pos.x, e.pos.z, e.pos.y);
};

/** Lock on, then `button` with the stick at (x, y), camera-relative (+y = toward, +x = to the side). */
const lockCmd = (stick: [number, number], button = "attack") => [
  { at: 0, tap: ["lock"] },
  { at: 2, move: stick, press: [button] },
  { at: 3, move: [0, 0] },
  { at: 6, release: [button] },
];

const stagger: HitResult = { damage: 0, reaction: "stagger", push: { x: 0, y: 0, z: 0 }, dir: { x: 1, y: 0, z: 0 }, stun: 90, style: 0, heavy: false, blocked: false };

describe("floor API on the round 9 weapons (field slopes)", () => {
  it("whip pull up a slope: Dusk Snare drags the imp downhill to the hero and it stays on the ground the whole way", async () => {
    const { h, w } = await field(20, 3, Math.PI / 2); // facing +x, uphill
    w.player.fighter.swap(WHIP);
    const id = w.spawn("imp", 1, { x: 26, z: 3 })[0]!;
    const y0 = w.enemyById(id)!.pos.y;
    w.drainEvents();
    let worst = 0;
    const r = play(h, lockCmd([1, 0], "heavy"), 40, Math.PI / 2, (_i, ww) => {
      const e = ww.enemyById(id)!;
      if (!e.hurt.airborne) worst = Math.max(worst, Math.abs(overFloor(ww, id)));
    });
    expect(r.moves).toContain("whip.snatch");
    expect(r.events.some((e) => e.type === "lash" && e.kind === "pull" && e.target === id)).toBe(true);
    const e = w.enemyById(id)!;
    expect(Math.hypot(e.pos.x - w.player.pos.x, e.pos.z - w.player.pos.z)).toBeLessThan(2);
    expect(y0 - e.pos.y).toBeGreaterThan(0.6); // it really came down the hill
    expect(worst).toBeLessThan(0.02);
    h.dispose();
  });

  it("whip reel down into a dip below y = 0: Comet Tether lands the hero by the imp on the floor there, not at y = 0", async () => {
    const { h, w } = await field(36, -52, Math.PI); // facing -z, downhill
    w.player.fighter.swap(WHIP);
    const id = w.spawn("imp", 1, { x: 36, z: -59.5 })[0]!;
    expect(w.enemyById(id)!.pos.y).toBeLessThan(-0.9);
    w.drainEvents();
    const r = play(h, lockCmd([0, 1], "heavy"), 50, Math.PI);
    expect(r.moves).toContain("whip.zip");
    const zip = r.hits.filter((e) => e.move === "whip.zip" && e.target === id);
    expect(zip.length).toBe(2); // the latch, then the arrival strike
    // the hero ends on the floor next to the imp
    const p = w.player.pos;
    expect(p.z).toBeLessThan(-56);
    expect(Math.abs(p.y - w.floorAt(p.x, p.z, p.y))).toBeLessThan(0.05);
    h.dispose();
  });

  it("whip reel arrival is on the floor: at the arrival strike the hero's feet are near the dip's floor", async () => {
    const { h, w } = await field(36, -52, Math.PI);
    w.player.fighter.swap(WHIP);
    const id = w.spawn("imp", 1, { x: 36, z: -59.5 })[0]!;
    w.drainEvents();
    const feet: number[] = [];
    const r = play(h, lockCmd([0, 1], "heavy"), 50, Math.PI, (_i, ww) => feet.push(ww.player.pos.y - ww.floorAt(ww.player.pos.x, ww.player.pos.z, ww.player.pos.y)));
    const arrive = r.hits.filter((e) => e.move === "whip.zip" && e.target === id)[1]!;
    expect(arrive).toBeDefined();
    expect(feet[arrive.at]!).toBeLessThan(0.6); // was ~0.9 m up: the reel aimed at y = 0 over a floor at about -1.2
    h.dispose();
  });

  it("scythe hook up a slope: Harvest Hook drags the group downhill and every dragged body stays on the ground", async () => {
    const { h, w } = await field(20, 3, Math.PI / 2);
    w.player.fighter.swap(SCYTHE);
    const DEG = Math.PI / 180;
    const ids = [-40, 0, 40].map((b) => w.spawn("imp", 1, { x: 20 + Math.cos(b * DEG) * 3.3, z: 3 - Math.sin(b * DEG) * 3.3 })[0]!);
    w.drainEvents();
    let worst = 0;
    let dragged = 0;
    const r = play(h, [{ at: 0, tap: ["lock"] }, { at: 2, move: [1, 0], tap: ["heavy"] }, { at: 3, move: [0, 0] }], 40, Math.PI / 2, (_i, ww) => {
      for (const id of ids) {
        const e = ww.enemyById(id)!;
        if (e.body.dragging > 0) dragged++;
        if (!e.hurt.airborne) worst = Math.max(worst, Math.abs(overFloor(ww, id)));
      }
    });
    expect(r.moves[0]).toBe("scythe.hook");
    const hooks = r.events.filter((e): e is Extract<GameEvent, { type: "hook" }> & { at: number } => e.type === "hook");
    expect(new Set(hooks.map((e) => e.target))).toEqual(new Set(ids));
    expect(dragged).toBeGreaterThan(ids.length * (HOOK.frames - 2));
    // the hook event's drag end is on the floor there (the view draws dust along the drag to it)
    for (const e of hooks) expect(Math.abs(e.to.y - w.floorAt(e.to.x, e.to.z, e.to.y))).toBeLessThan(0.01);
    expect(worst).toBeLessThan(0.02); // the floor looked up before the drag moved the body left it a step behind (off the slope)
    for (const id of ids) {
      const e = w.enemyById(id)!;
      expect(Math.hypot(e.pos.x - w.player.pos.x, e.pos.z - w.player.pos.z)).toBeLessThan(2.6);
    }
    h.dispose();
  });

  it("grapple bowling down a slope: the bowled body slides down the hill on the ground and bowls the imp below", async () => {
    const { h, w } = await field(27, 3, -Math.PI / 2); // facing -x, downhill
    const [victim] = w.spawn("imp", 1, { x: 25.7, z: 3 });
    const [pin] = w.spawn("imp", 1, { x: 22, z: 3 });
    for (const id of [victim!, pin!]) w.enemyById(id)!.hp = w.enemyById(id)!.hpMax = 900;
    h.idle(2);
    w.enemyById(victim!)!.body.applyHit(stagger, w.frame);
    const g = play(h, [{ at: 0, tap: ["swapNext"] }, { at: 2, tap: ["attack"] }], 16, -Math.PI / 2);
    expect(g.moves).toEqual(["gauntlets.grab", "gauntlets.hold"]);
    expect(w.held?.id).toBe(victim);
    const x0 = w.enemyById(victim!)!.pos.x;
    let worst = 0;
    let under = 0;
    const r = play(h, [{ at: 0, move: [0, 1], press: ["heavy"] }, { at: 1, move: [0, 0], release: ["heavy"] }], 70, -Math.PI / 2, (i, ww) => {
      if (i < 20 || i > 50) return;
      const d = overFloor(ww, victim!);
      if (!ww.enemyById(victim!)!.hurt.airborne) worst = Math.max(worst, Math.abs(d));
      under = Math.min(under, d);
    });
    expect(r.moves[0]).toBe("gauntlets.bowling");
    expect(r.hits.some((e) => e.move === "gauntlets.bowling" && e.target === pin)).toBe(true);
    const v = w.enemyById(victim!)!;
    expect(x0 - v.pos.x).toBeGreaterThan(5); // slid well down the hill
    expect(worst).toBeLessThan(0.03); // at 16 m/s a one-step-old floor left it ~0.045 m off the slope
    expect(under).toBeGreaterThan(-0.03); // never into the hill
    h.dispose();
  });
});

describe("floor API: whip pull on the arena is unchanged (flat floor)", () => {
  it("Dusk Snare on the arena still ends at y = 0", async () => {
    const h = await headlessWorld(1);
    const w = h.world;
    w.player.place(new Vector3(0, 0, -6), 0);
    w.player.fighter.swap(WHIP);
    w.setAi(false);
    w.targets.forEach((t, i) => { t.pos.set(-11 + i * 11, 0, 11); t.prevPos.copyFrom(t.pos); });
    h.idle(2);
    const id = w.spawn("imp", 1, { x: 0, z: 0 })[0]!;
    w.drainEvents();
    play(h, lockCmd([1, 0], "heavy"), 34, 0);
    expect(w.enemyById(id)!.pos.y).toBe(0);
    h.dispose();
  });
});
