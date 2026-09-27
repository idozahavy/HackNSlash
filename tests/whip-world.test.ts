import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { WHIP } from "../src/combat/movesets";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<H["world"]["snapshot"]>;
type Hit = Extract<GameEvent, { type: "hit" }> & { at: number };

/** Whip in hand, hero at (x, z) facing +z, the three training dummies parked out of the way (unless kept). */
async function setup(opts: { at?: [number, number]; keepDummies?: boolean } = {}) {
  const h = await headlessWorld(1);
  const [x, z] = opts.at ?? [0, 0];
  h.world.player.place(new Vector3(x, 0, z), 0);
  h.world.player.fighter.swap(WHIP);
  if (!opts.keepDummies) h.world.targets.forEach((t, i) => park(t, -11 + i * 11, 11));
  h.world.setAi(false); // bodies stay where they are put, so distances hold
  h.idle(2);
  h.world.drainEvents();
  return h;
}

function park(t: H["world"]["targets"][number], x: number, z: number): void {
  t.pos.set(x, 0, z);
  t.prevPos.set(x, 0, z);
}

function play(h: H, script: unknown[], frames: number) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: (GameEvent & { at: number })[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(0), 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { snaps, events, last: snaps.at(-1)!, hits: events.filter((e): e is Hit => e.type === "hit") };
}

const moves = (r: ReturnType<typeof play>) => r.events.flatMap((e) => (e.type === "moveStart" ? [e.move] : []));
const flat = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!);
const enemy = (s: Snap, id: number) => s.enemies.find((e) => e.id === id)!;
/** Lock on (the target ahead), then attack / heavy with the stick pushed (x, y) relative to the camera. */
const lockCmd = (stick: [number, number], button = "attack") => [
  { at: 0, tap: ["lock"] },
  { at: 2, move: stick, press: [button] },
  { at: 3, move: [0, 0] },
  { at: 6, release: [button] },
];

describe("whip in the headless World (round 9)", () => {
  it("reach: Dusk Lash hits a dummy 5 m ahead without the hero closing in (the blade cut reaches ~2.4 m)", async () => {
    const h = await setup({ at: [0, -3], keepDummies: true }); // dummy 1 stands at (0, 0, 2): 5 m ahead
    const r = play(h, [{ at: 0, tap: ["attack"] }], 30);
    expect(moves(r)).toEqual(["whip.l1"]);
    expect(r.hits.some((e) => e.move === "whip.l1" && e.target === 1)).toBe(true);
    expect(Math.abs(r.last.player.pos[2] - -3)).toBeLessThan(0.8);
    h.dispose();
  });

  it("Dusk Snare (lock + side + heavy, round 11): pulls an imp from 6 m to just in front of the hero, and it is still stunned there", async () => {
    const h = await setup();
    const id = h.world.spawn("imp", 1, { x: 0, z: 6 })[0]!;
    h.world.drainEvents();
    const r = play(h, lockCmd([1, 0], "heavy"), 34);
    expect(moves(r)).toContain("whip.snatch");
    expect(r.events.some((e) => e.type === "lash" && e.kind === "pull" && e.target === id)).toBe(true);
    const imp = enemy(r.last, id);
    const d = flat(imp.pos, r.last.player.pos);
    expect(d).toBeLessThan(2);
    expect(d).toBeGreaterThan(0.9); // in front, not inside the hero
    expect(imp.pos[2]).toBeGreaterThan(r.last.player.pos[2]);
    expect(imp.reaction).not.toBe(null);
    h.dispose();
  });

  it("Dusk Snare on a brute: too heavy to drag, so the hero is reeled to it", async () => {
    const h = await setup();
    const id = h.world.spawn("brute", 1, { x: 0, z: 6.5 })[0]!;
    h.world.drainEvents();
    const start = enemy(h.world.snapshot(), id).pos;
    const r = play(h, lockCmd([1, 0], "heavy"), 40);
    expect(r.events.some((e) => e.type === "lash" && e.kind === "reel" && e.target === id)).toBe(true);
    const brute = enemy(r.last, id);
    expect(flat(brute.pos, start)).toBeLessThan(0.6); // it did not come
    expect(flat(brute.pos, r.last.player.pos)).toBeLessThan(2.4); // the hero went
    h.dispose();
  });

  it("Comet Tether (lock + toward + heavy, round 11): latches an imp 7.5 m away, reels the hero there, then the arrival strike knocks it back", async () => {
    const h = await setup();
    const id = h.world.spawn("imp", 1, { x: 0, z: 7.5 })[0]!;
    h.world.drainEvents();
    const r = play(h, lockCmd([0, 1], "heavy"), 50);
    expect(moves(r)).toContain("whip.zip");
    const reelAt = r.events.find((e) => e.type === "lash" && e.kind === "reel")!.at;
    const zipHits = r.hits.filter((e) => e.move === "whip.zip" && e.target === id);
    expect(zipHits.length).toBe(2); // the latch, then the arrival strike
    expect(zipHits[1]!.reaction).toBe("knockback");
    // at the arrival strike the hero stands next to where the imp was
    const arrive = r.snaps[zipHits[1]!.at]!;
    expect(arrive.player.pos[2]).toBeGreaterThan(4.5);
    expect(zipHits[1]!.at - reelAt).toBeLessThan(26);
    expect(r.snaps[reelAt + 3]!.reel).toBe(id);
    h.dispose();
  });

  it("Nightfall Gather (l1 l2 . attack): drags a spread-out group into one pile in front, then cracks the pile", async () => {
    const h = await setup();
    const ids: number[] = [];
    for (const [ax, dist] of [[-55, 4.6], [-25, 5], [0, 4.4], [25, 5.2], [55, 4.8]] as const) {
      const a = (ax * Math.PI) / 180;
      ids.push(h.world.spawn("imp", 1, { x: Math.sin(a) * dist, z: Math.cos(a) * dist })[0]!);
    }
    h.world.drainEvents();
    // l1 at 0, l2 on its cancel frame, then a pause of ~20 frames after l2 ends, then the branch
    const r = play(h, [{ at: 0, tap: ["attack"] }, { at: 16, tap: ["attack"] }, { at: 64, tap: ["attack"] }], 130);
    expect(moves(r)).toEqual(["whip.l1", "whip.l2", "whip.gather"]);
    const gatherStart = r.events.find((e) => e.type === "moveStart" && e.move === "whip.gather")!.at;
    const pulled = r.events.filter((e) => e.type === "lash" && e.kind === "pull").map((e) => (e as { target: number }).target);
    expect(new Set(pulled)).toEqual(new Set(ids));
    // right before the crack (frame 30 of the move): everyone sits in a tight pile ~2.4 m ahead
    const s = r.snaps[gatherStart + 28]!;
    const p = s.player;
    const pile = [p.pos[0] + Math.sin(p.yaw) * 2.4, 0, p.pos[2] + Math.cos(p.yaw) * 2.4];
    for (const id of ids) expect(flat(enemy(s, id).pos, pile), `imp ${id}`).toBeLessThan(1.5);
    // then the crack lands on every one of them
    const cracked = new Set(r.hits.filter((e) => e.move === "whip.gather" && e.at >= gatherStart + 29).map((e) => e.target));
    for (const id of ids) expect(cracked.has(id), `imp ${id} cracked`).toBe(true);
    h.dispose();
  });

  it("Orbit Lash (l1 . attack): the 360 spin lash hits targets ahead, behind and to both sides 4 m out", async () => {
    const h = await setup();
    const ids = [
      h.world.spawn("imp", 1, { x: 0, z: 4.2 })[0]!,
      h.world.spawn("imp", 1, { x: 4.2, z: 0 })[0]!,
      h.world.spawn("imp", 1, { x: -4.2, z: 0 })[0]!,
      h.world.spawn("imp", 1, { x: 0, z: -4.2 })[0]!,
    ];
    h.world.drainEvents();
    const r = play(h, [{ at: 0, tap: ["attack"] }, { at: 48, tap: ["attack"] }], 110);
    expect(moves(r)).toEqual(["whip.l1", "whip.spin"]);
    const spun = new Set(r.hits.filter((e) => e.move === "whip.spin").map((e) => e.target));
    for (const id of ids) expect(spun.has(id), `imp ${id}`).toBe(true);
    expect(r.hits.filter((e) => e.move === "whip.spin" && e.reaction === "knockback").length).toBeGreaterThanOrEqual(3);
    h.dispose();
  });

  it("H H H: Twilight Cyclone's second turn knocks back and its splash staggers an imp beyond the whip's reach", async () => {
    const h = await setup();
    park(h.world.targets[0]!, 0, 4); // the primary victim: a dummy 4 m ahead
    const far = h.world.spawn("imp", 1, { x: 0, z: 8.3 })[0]!; // 8.3 m out: past the ender's 6 m reach, 4.3 m behind the dummy
    const hpMax = h.world.enemyById(far)!.hpMax;
    h.world.drainEvents();
    const r = play(h, [{ at: 0, tap: ["heavy"] }, { at: 30, tap: ["heavy"] }, { at: 62, tap: ["heavy"] }], 140);
    expect(moves(r)).toEqual(["whip.h1", "whip.h2", "whip.h3"]);
    const ender = r.hits.filter((e) => e.move === "whip.h3" && e.target === 1);
    expect(ender.length).toBe(2);
    expect(ender.every((e) => e.reaction === "knockback" && e.heavy)).toBe(true);
    expect(r.hits.some((e) => e.target === far)).toBe(false); // never hit directly
    expect(enemy(r.snaps[ender[1]!.at]!, far).reaction).toBe("stagger"); // staggered by the splash, same step
    expect(hpMax - enemy(r.last, far).hp).toBe(4); // round 11: the ender's splash damage, never a direct hit
    h.dispose();
  });

  it("Moonrise Lash (lock + away): yanks the imp in and launches it", async () => {
    const h = await setup();
    const id = h.world.spawn("imp", 1, { x: 0, z: 4 })[0]!;
    h.world.drainEvents();
    const r = play(h, lockCmd([0, -1]), 30);
    expect(moves(r)).toContain("whip.launcher");
    const hit = r.hits.find((e) => e.move === "whip.launcher" && e.target === id)!;
    expect(hit.reaction).toBe("launch");
    const s = r.snaps[hit.at + 8]!;
    expect(enemy(s, id).airborne).toBe(true);
    expect(flat(enemy(s, id).pos, s.player.pos)).toBeLessThan(2.2);
    h.dispose();
  });

  it("round 11 Comet Lash (lock + toward): dashes in, cracks the imp 8 m away as it comes into lash range and stops there", async () => {
    const h = await setup();
    const id = h.world.spawn("imp", 1, { x: 0, z: 8 })[0]!;
    h.world.drainEvents();
    const r = play(h, lockCmd([0, 1]), 40);
    expect(moves(r)).toEqual(["whip.lunge"]);
    const hit = r.hits.find((e) => e.move === "whip.lunge" && e.target === id)!;
    expect(hit.reaction).toBe("knockback");
    const at = r.snaps[hit.at]!;
    expect(at.player.pos[2]).toBeGreaterThan(2); // it dashed
    expect(flat(at.player.pos, enemy(r.snaps[hit.at - 1]!, id).pos)).toBeGreaterThan(2.5); // and cracked from lash range, not inside the imp
    const stop = r.snaps[hit.at + 6]!.player.pos[2];
    expect(Math.abs(stop - at.player.pos[2])).toBeLessThan(0.5); // stopped on the hit
    h.dispose();
  });

  it("round 11 Horizon Lash (lock + side): one wide sweep catches a spread group, right side first (progressive)", async () => {
    const h = await setup();
    const right = h.world.spawn("imp", 1, { x: 3.6, z: 2.4 })[0]!;
    const front = h.world.spawn("imp", 1, { x: 0, z: 4.4 })[0]!;
    const left = h.world.spawn("imp", 1, { x: -3.6, z: 2.4 })[0]!;
    h.world.drainEvents();
    const r = play(h, [{ at: 0, tap: ["lock"] }, { at: 2, move: [1, 0], tap: ["attack"] }, { at: 3, move: [0, 0] }], 40);
    expect(moves(r)).toEqual(["whip.sweep"]);
    expect(r.snaps[1]!.lock).toBe(front);
    const at = (id: number) => r.hits.find((e) => e.move === "whip.sweep" && e.target === id)!.at;
    expect(at(right)).toBeLessThan(at(front));
    expect(at(front)).toBeLessThan(at(left));
    h.dispose();
  });
});
