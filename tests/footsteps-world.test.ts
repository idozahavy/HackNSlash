import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { MotionLoops, silenceLoopsWhenHidden, stepOpts, STEP_SOUNDS } from "../src/audio/footsteps";
import { playEvents } from "../src/audio/eventSounds";
import type { LoopName } from "../src/audio/loops";
import type { Sfx } from "../src/audio/sfx";
import type { GameEvent } from "../src/combat/events";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { cadenceAt, FOOTFALL, surfaceAt } from "../src/sim/gait";
import { FIELD_SOLIDS, FieldGround, FLAT_GROUND } from "../src/sim/ground";
import { MOBILITY, MOVE } from "../src/sim/player";
import { FIELD_SPAWN_X, FIELD_SPAWN_Z, heightAt, ZONES } from "../src/sim/terrain";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Step = Extract<GameEvent, { type: "footstep" }> & { at: number };
type Ev = GameEvent & { at: number };

/** Script run with a loop recorder steered every frame like the game's render (MotionLoops). */
function play(h: H, frames: number, script: unknown[]) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: Ev[] = [];
  const loops = new MotionLoops();
  const levels: Record<LoopName, number[]> = { glideWind: [], rushWind: [] };
  const rec = { loop: (name: LoopName, level: number) => void levels[name].push(level) } as unknown as Pick<Sfx, "loop">;
  const changes: { at: number; loop: LoopName; on: boolean }[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(0), 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
    for (const c of loops.update(rec, h.world.player, true)) changes.push({ at: i, loop: c.loop, on: c.on });
  }
  const steps = events.filter((e): e is Step => e.type === "footstep");
  return { snaps, events, steps, levels, changes };
}

/** Field, at the spawn, facing south down the avenue (open, gently sloped earth for 40 m). */
async function field(seed = 1) {
  const h = await headlessWorld(seed, "field");
  h.world.player.place(new Vector3(FIELD_SPAWN_X, heightAt(FIELD_SPAWN_X, FIELD_SPAWN_Z), FIELD_SPAWN_Z), Math.PI);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/** Mean frames between consecutive steps inside [from, to). */
function interval(steps: Step[], from: number, to: number): number {
  const w = steps.filter((s) => s.at >= from && s.at < to);
  return (w.at(-1)!.at - w[0]!.at) / (w.length - 1);
}

const SOUTH = [0, -1] as const;

describe("running sounds: footsteps on the run cycle's foot plants (headless World)", () => {
  it("walk / run / Quick Run step at the cycle's rate, alternating feet, with the gait's label", async () => {
    // run: full stick, 11.25 m/s -> 5 steps/s (decision #13 speeds)
    const h = await field();
    const run = play(h, 240, [{ at: 0, move: SOUTH }]);
    const runSpeed = Math.hypot(run.snaps[120]!.player.vel[0], run.snaps[120]!.player.vel[2]);
    expect(runSpeed).toBeCloseTo(MOVE.runSpeed, 1);
    expect(interval(run.steps, 30, 240)).toBeCloseTo(60 / cadenceAt(MOVE.runSpeed), 0);
    const runWin = run.steps.filter((s) => s.at >= 30);
    expect(runWin.length).toBeGreaterThanOrEqual(Math.floor((210 / 60) * cadenceAt(runSpeed)) - 1);
    expect(runWin.every((s) => s.gait === "run" && s.surface === "earth")).toBe(true);
    runWin.forEach((s, i) => i > 0 && expect(s.foot).not.toBe(runWin[i - 1]!.foot));
    h.dispose();

    // walk: a part-tilted stick (0.4 -> 4.5 m/s), slower steps, labelled walk
    const w = await field();
    const walk = play(w, 300, [{ at: 0, move: [0, -0.4] }]);
    const walkSpeed = Math.hypot(walk.snaps[150]!.player.vel[0], walk.snaps[150]!.player.vel[2]);
    expect(walkSpeed).toBeLessThan(FOOTFALL.walkBelow);
    expect(interval(walk.steps, 30, 300)).toBeCloseTo(60 / cadenceAt(walkSpeed), 0);
    expect(walk.steps.filter((s) => s.at >= 30).every((s) => s.gait === "walk")).toBe(true);
    w.dispose();

    // Quick Run: the held roll flows into it (18 m/s), quicker steps labelled rush; the roll itself is silent
    const q = await field();
    const rush = play(q, 200, [{ at: 0, move: SOUTH }, { at: 20, press: ["rush"] }]);
    const rushAt = rush.events.find((e) => e.type === "rush")!.at;
    const rushSpeed = Math.hypot(rush.snaps[150]!.player.vel[0], rush.snaps[150]!.player.vel[2]);
    expect(rushSpeed).toBeCloseTo(MOVE.runSpeed * MOBILITY.rushRun, 1);
    expect(interval(rush.steps, rushAt + 20, 200)).toBeCloseTo(60 / cadenceAt(rushSpeed), 0);
    expect(rush.steps.filter((s) => s.at >= rushAt + 20).every((s) => s.gait === "rush")).toBe(true);
    const dodging = rush.snaps.map((s, i) => (s.player.dodge.active ? i : -1)).filter((i) => i >= 0);
    expect(dodging.length).toBeGreaterThan(10);
    expect(rush.steps.filter((s) => dodging.includes(s.at))).toEqual([]);
    // the rates order: walk slower than run slower than Quick Run
    expect(cadenceAt(walkSpeed)).toBeLessThan(cadenceAt(runSpeed));
    expect(cadenceAt(runSpeed)).toBeLessThan(cadenceAt(rushSpeed));
    q.dispose();
  });

  it("run -> Quick Run -> jump -> air jump -> glide -> land: no steps in the air or gliding, the glide loop follows the glide", async () => {
    const h = await field();
    // 40 frames of Quick Run (18 m/s since decision #13; 70 frames carried the glide past the bridge's gap)
    const r = play(h, 260, [
      { at: 0, move: SOUTH }, { at: 30, press: ["rush"] }, { at: 70, release: ["rush"] },
      { at: 70, tap: ["jump"] }, { at: 92, tap: ["jump"] }, { at: 94, press: ["jump"] }, { at: 160, release: ["jump"] },
    ]);
    const air = (i: number) => !r.snaps[i]!.player.grounded;
    expect(r.snaps.some((s) => s.player.motion === "glide")).toBe(true);
    expect(r.events.some((e) => e.type === "airJump")).toBe(true);
    // no footstep on a frame the hero ends in the air (jump, air jump, glide, fall)
    expect(r.steps.filter((s) => air(s.at))).toEqual([]);
    expect(r.steps.some((s) => s.at < 70)).toBe(true);
    // landing: its own thud; the next step comes about half a cycle later, never on top of it
    const land = r.events.filter((e) => e.type === "land" && e.at > 100)[0]!;
    expect(land).toBeDefined();
    const after = r.steps.filter((s) => s.at >= land.at);
    expect(after.length).toBeGreaterThan(2);
    expect(after[0]!.at - land.at).toBeGreaterThanOrEqual(6);
    // the glide loop: on exactly while gliding, off before and after; one start, one stop
    r.snaps.forEach((s, i) => expect(r.levels.glideWind[i]! > 0, `frame ${i} ${s.player.motion}`).toBe(s.player.motion === "glide"));
    const glide = r.changes.filter((c) => c.loop === "glideWind");
    expect(glide.map((c) => c.on)).toEqual([true, false]);
    expect(r.snaps[glide[0]!.at]!.player.motion).toBe("glide");
    expect(r.snaps[glide[0]!.at - 1]!.player.motion).not.toBe("glide");
    // the Quick Run wind lasts while Quick Run does
    r.snaps.forEach((s, i) => expect(r.levels.rushWind[i]! > 0).toBe(s.player.motion === "rush"));
    expect(r.changes.filter((c) => c.loop === "rushWind").map((c) => c.on)).toEqual([true, false]);
    h.dispose();
  });

  it("no steps while acting: an attack, the guard, standing still", async () => {
    const h = await field();
    const r = play(h, 160, [{ at: 0, move: SOUTH }, { at: 40, tap: ["attack"] }, { at: 100, press: ["guard"] }, { at: 130, release: ["guard"], move: [0, 0] }]);
    r.steps.forEach((s) => {
      const p = r.snaps[s.at]!.player;
      expect(p.move === null && !p.guard.up && p.grounded, `step at ${s.at}: ${p.move} ${p.motion}`).toBe(true);
    });
    expect(r.steps.filter((s) => s.at >= 135)).toEqual([]);
    h.dispose();
  });

  it("is deterministic for a seed (frames, feet and variation); another seed varies only the variation", async () => {
    const script = [{ at: 0, move: SOUTH }, { at: 40, press: ["rush"] }, { at: 140, release: ["rush"], move: [0.3, -0.5] }];
    const once = async (seed: number) => {
      const h = await field(seed);
      const r = play(h, 220, script);
      h.dispose();
      return r.steps;
    };
    const a = await once(1), b = await once(1), c = await once(2);
    expect(a.length).toBeGreaterThan(12);
    expect(a).toEqual(b);
    expect(c.map((s) => [s.at, s.foot, s.gait])).toEqual(a.map((s) => [s.at, s.foot, s.gait]));
    expect(c.map((s) => s.jitter)).not.toEqual(a.map((s) => s.jitter));
    // the variation spreads (never a machine gun): pitch jitter covers most of its range over a run
    const j = a.map((s) => s.jitter);
    expect(Math.max(...j) - Math.min(...j)).toBeGreaterThan(1.2);
  });

  it("the arena's cobbles are stone", async () => {
    const h = await headlessWorld(1);
    for (const t of h.world.targets) t.kill(1e9);
    h.world.player.place(new Vector3(0, 0, -12), 0);
    h.idle(2);
    const r = play(h, 120, [{ at: 0, move: [0, 1] }]);
    expect(r.steps.length).toBeGreaterThan(5);
    expect(r.steps.every((s) => s.surface === "stone")).toBe(true);
    h.dispose();
  });
});

describe("running sounds: loops when the tab is hidden", () => {
  it("hiding the tab fades every loop out (the render loop that steers them stops); showing it does nothing itself", () => {
    const listeners: Array<() => void> = [];
    const doc = { hidden: false, addEventListener: (type: string, fn: () => void) => type === "visibilitychange" && listeners.push(fn) };
    const fades: number[] = [];
    silenceLoopsWhenHidden(doc as unknown as Document, { stopLoops: (fade?: number) => void fades.push(fade ?? -1) });
    expect(listeners).toHaveLength(1);
    doc.hidden = true;
    listeners[0]!();
    expect(fades).toHaveLength(1);
    expect(fades[0]!).toBeGreaterThan(0);
    expect(fades[0]!).toBeLessThanOrEqual(0.2);
    doc.hidden = false;
    listeners[0]!();
    expect(fades).toHaveLength(1);
  });

  it("after a hide, the next render asks for the glide again (a fresh loop with its fade-in), with no garbage per render", () => {
    const calls: Array<[LoopName, number, unknown]> = [];
    const rec = { loop: (name: LoopName, level: number, _d: number, opts: unknown) => void calls.push([name, level, opts]) } as unknown as Pick<Sfx, "loop">;
    const loops = new MotionLoops();
    const gliding = { motion: "glide", pos: { x: 0, y: 5, z: 0 }, vel: { x: 0, y: -2, z: 9 } };
    const first = loops.update(rec, gliding, true);
    expect(first.map((c) => [c.loop, c.on])).toEqual([["glideWind", true]]);
    const again = loops.update(rec, gliding, true);
    expect(again).toBe(first); // the same array, emptied
    expect(again).toHaveLength(0);
    const glide = calls.filter((c) => c[0] === "glideWind");
    expect(glide.every((c) => c[1] > 0)).toBe(true);
    expect(glide[1]![2]).toBe(glide[0]![2]); // the same options object every render
  });
});

describe("running sounds: surfaces and the step mix", () => {
  it("surfaceAt reads the level data: terrain earth, courtyard paving and ruin tops stone, the Giant Sword metal, the arena stone", () => {
    const g = new FieldGround();
    expect(surfaceAt(g, FIELD_SPAWN_X, FIELD_SPAWN_Z, heightAt(FIELD_SPAWN_X, FIELD_SPAWN_Z))).toBe("earth");
    const zn = ZONES[0]!;
    expect(surfaceAt(g, zn.x, zn.z, g.floorAt(zn.x, zn.z, heightAt(zn.x, zn.z)))).toBe("stone");
    const top = (kind: string) => FIELD_SOLIDS.find((s) => s.kind === kind)!;
    for (const kind of ["walk", "deck", "tower"]) {
      const s = top(kind);
      expect(surfaceAt(g, s.x, s.z, s.y1), kind).toBe("stone");
    }
    const guard = top("guard");
    expect(surfaceAt(g, guard.x, guard.z, guard.y1)).toBe("metal");
    expect(surfaceAt(FLAT_GROUND, 3, 4, 0)).toBe("stone");
  });

  it("steps map to their surface's sound; walk quieter and higher, Quick Run heavier, the left foot a touch softer and lower", () => {
    const calls: Array<[string, { gain: number; pitch: number; tone: number; pos?: unknown }]> = [];
    const sfx = { play: (name: string, opts: never) => calls.push([name, opts]) } as unknown as Sfx;
    const P = { x: 1, y: 0, z: 2 };
    const ev = (surface: "stone" | "earth" | "metal", foot: "L" | "R", gait: "walk" | "run" | "rush"): GameEvent => ({ type: "footstep", actor: 0, pos: P, foot, surface, gait, frame: 0, cycle: 0.44, n: 0, jitter: 0, tone: 0.5 });
    playEvents(sfx, [ev("stone", "R", "run"), ev("earth", "R", "run"), ev("metal", "R", "run")], () => null);
    expect(calls.map((c) => c[0])).toEqual([STEP_SOUNDS.stone, STEP_SOUNDS.earth, STEP_SOUNDS.metal]);
    expect(calls[0]![1].pos).toEqual(P);
    const o = (foot: "L" | "R", gait: "walk" | "run" | "rush") => {
      const r = stepOpts({ foot, gait, jitter: 0, tone: 0.5 });
      return { gain: r.gain!, pitch: r.pitch! };
    };
    expect(o("R", "walk").gain).toBeLessThan(o("R", "run").gain);
    expect(o("R", "run").gain).toBeLessThan(o("R", "rush").gain);
    expect(o("R", "walk").pitch).toBeGreaterThan(o("R", "run").pitch);
    expect(o("R", "rush").pitch).toBeLessThan(o("R", "run").pitch);
    expect(o("L", "run").gain).toBeLessThan(o("R", "run").gain);
    expect(o("L", "run").pitch).toBeLessThan(o("R", "run").pitch);
    // hostile variation values are clamped into the spread
    const wild = stepOpts({ foot: "R", gait: "run", jitter: 99, tone: -5 });
    expect(Math.abs(wild.pitch! - o("R", "run").pitch)).toBeLessThanOrEqual(FOOTFALL.spread.pitch + 1e-9);
    expect(wild.tone).toBe(0);
  });
});
