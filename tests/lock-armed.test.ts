import { Vector3 } from "@babylonjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import { PAD } from "../src/input/bindings";
import { Gamepad } from "../src/input/gamepad";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { Target } from "../src/sim/actors";
import { LOCK, LockOn } from "../src/sim/lockon";
import { RUIN_WALLS, ZONES, zoneWorld } from "../src/sim/terrain";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Lock-on stays armed across fights (playtest 2): G / R3 arms it until pressed again; with no target it
 * locks the first enemy that comes within LOCK.armedRange in front of the camera, by itself.
 */
type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Ev = GameEvent & { at: number };

/** Field scene: the hero on the open lawn south of the spawn, camera (and hero) facing -z. */
const CAM = Math.PI;
const HERO = { x: 0, z: 12 };

async function field(seed = 1) {
  const h = await headlessWorld(seed, "field");
  h.world.player.place(new Vector3(HERO.x, h.world.groundY(HERO.x, HERO.z), HERO.z), CAM);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/** Arena with its dummies broken for good (they are lockable too). */
async function arena() {
  const h = await headlessWorld(1);
  for (const t of h.world.targets) t.kill(1e9);
  h.world.player.place(new Vector3(0, 0, -8), 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

function play(h: H, frames: number, script: unknown[] = [], cam = CAM, tweak?: (i: number, inp: InputFrame) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(cam);
    tweak?.(i, inp);
    h.world.step(inp, 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { snaps, events, last: snaps.at(-1)! };
}

const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);
const taps = (action: string, ...frames: number[]) => frames.map((at) => ({ at, tap: [action] }));
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const kill = (w: World, id: number) => {
  const e = w.enemyById(id)!;
  e.mind.cancel(w.tokens, 0);
  e.kill();
};

/**
 * Steps until the lock takes a target (max `limit` frames). Returns the frame and the target's distance from
 * the hero at the start of that step (what the lock judged), and checks every earlier step: no enemy in front
 * of the camera was already inside the armed range (the lock never lags behind an enemy that came close).
 */
function untilLocked(h: H, limit: number, stop?: (w: World) => boolean) {
  const w = h.world;
  for (let i = 0; i < limit; i++) {
    if (stop?.(w)) return null;
    const before = new Map(w.targets.filter((t) => t.alive).map((t) => [t.id, flat(t.pos, w.player.pos)]));
    const inFront = w.targets.filter((t) => t.alive && inCone(t, w.player.pos, CAM));
    w.step(emptyFrame(CAM), 1 / 60);
    const t = w.lock.target;
    if (t) return { at: i, id: t.id, dist: before.get(t.id)! };
    for (const e of inFront) expect(before.get(e.id)!, `step ${i}: enemy ${e.id} inside the armed range but not locked`).toBeGreaterThan(LOCK.armedRange);
  }
  return null;
}

function inCone(t: Target, from: { x: number; z: number }, yaw: number): boolean {
  const dx = t.pos.x - from.x, dz = t.pos.z - from.z, d = Math.hypot(dx, dz);
  return d < 0.01 || (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d >= LOCK.autoCone;
}

/** A point `dist` m from the hero, `deg` degrees to the right of the camera's view (CAM). */
const off = (deg: number, dist: number) => {
  const a = CAM + (deg * Math.PI) / 180;
  return { x: HERO.x + Math.sin(a) * dist, z: HERO.z + Math.cos(a) * dist };
};

describe("lock-on stays armed across fights (headless World)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("the last enemy dies while locked: armed with no target, the camera and the hero go free (no strafing)", async () => {
    const h = await arena();
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -5 });
    h.world.setAi(false);
    const locked = play(h, 3, taps("lock", 0), 0);
    expect(locked.last.lock).toBe(imp);
    expect(locked.last.lockArmed).toBe(true);
    kill(h.world, imp!);
    const after = play(h, 3, [], 0);
    expect(after.last.lock).toBe(null); // the view's camera orbits freely with no lock target
    expect(after.last.lockArmed).toBe(true);
    expect(of(after, "lock")).toMatchObject([{ target: null, armed: true, press: false }]); // silent (eventSounds)
    expect(of(after, "lockSwitch")).toEqual([]);
    // free movement: running right turns the hero to the run (a locked hero keeps facing his target)
    const run = play(h, 40, [{ at: 0, move: [1, 0] }], 0);
    expect(run.last.player.yaw).toBeCloseTo(Math.PI / 2, 1);
    expect(run.last.lockArmed).toBe(true);
    h.dispose();
  });

  it("armed and empty: an enemy at 20 m is left alone; walking in, it is locked on the step it comes within 12 m", async () => {
    const h = await field();
    const arm = play(h, 2, taps("lock", 0));
    expect(arm.last.lock).toBe(null);
    expect(arm.last.lockArmed).toBe(true); // G with nothing in range arms the lock
    expect(of(arm, "lock")).toMatchObject([{ target: null, armed: true, press: true }]); // the press is heard (eventSounds)
    const [imp] = h.world.spawn("imp", 1, { x: HERO.x, z: HERO.z - 20 });
    h.world.setAi(false);
    const far = play(h, 60);
    expect(far.snaps.every((s) => s.lock === null && s.lockArmed)).toBe(true);
    expect(flat(h.world.enemyById(imp!)!.pos, h.world.player.pos)).toBeGreaterThan(18);
    h.world.setAi(true);
    const got = untilLocked(h, 400);
    expect(got).not.toBeNull();
    expect(got!.id).toBe(imp);
    expect(got!.dist).toBeLessThanOrEqual(LOCK.armedRange);
    expect(got!.dist).toBeGreaterThan(LOCK.armedRange - 0.5); // locked as it crossed in, not later
    expect(h.world.drainEvents().filter((e) => e.type === "lock")).toMatchObject([{ target: imp, armed: true }]);
    h.dispose();
  });

  it("G while armed and empty disarms: a later enemy is not locked", async () => {
    const h = await field();
    play(h, 2, taps("lock", 0));
    expect(h.world.lock.armed).toBe(true);
    const off = play(h, 2, taps("lock", 0));
    expect(off.last.lockArmed).toBe(false);
    expect(of(off, "lock")).toMatchObject([{ target: null, armed: false }]);
    h.world.spawn("imp", 1, { x: HERO.x, z: HERO.z - 5 });
    h.world.setAi(false);
    const later = play(h, 60);
    expect(later.snaps.every((s) => s.lock === null && !s.lockArmed)).toBe(true);
    // G locks the best target in front again, as before
    const on = play(h, 2, taps("lock", 0));
    expect(on.last.lock).not.toBe(null);
    expect(on.last.lockArmed).toBe(true);
    // a sandbox reset disarms it too
    h.world.resetSandbox();
    const reset = play(h, 1);
    expect([reset.last.lock, reset.last.lockArmed]).toEqual([null, false]);
    h.dispose();
  });

  it("the target dies with others alive: the lock hops to the next one; the last kill leaves it armed until one comes close", async () => {
    const h = await field();
    const [a] = h.world.spawn("imp", 1, { x: HERO.x, z: HERO.z - 4 });
    const [b] = h.world.spawn("imp", 1, { x: HERO.x + 3, z: HERO.z - 6 });
    const [c] = h.world.spawn("imp", 1, { x: HERO.x, z: HERO.z - 26 });
    h.world.setAi(false);
    expect(play(h, 2, taps("lock", 0)).last.lock).toBe(a);
    kill(h.world, a!);
    const hop = play(h, 2);
    expect(hop.last.lock).toBe(b); // today's rule: the nearest live target within LOCK.range
    expect(of(hop, "lockSwitch")).toMatchObject([{ from: a, to: b }]);
    kill(h.world, b!);
    const empty = play(h, 30);
    expect(empty.snaps.every((s) => s.lock === null && s.lockArmed)).toBe(true); // c is 26 m out: no hop, no yank
    h.world.setAi(true);
    const got = untilLocked(h, 600);
    expect(got?.id).toBe(c);
    expect(got!.dist).toBeLessThanOrEqual(LOCK.armedRange);
    h.dispose();
  });

  it("a courtyard wave spawning while armed: the lock waits for the first enemy to come close", async () => {
    const h = await field(1);
    const zone = ZONES.find((z) => z.id === "highcourt")!;
    // stand in the courtyard's north-west corner, looking across it
    const spot = zoneWorld(zone, -(zone.hx - 2), zone.hz - 2, { x: 0, z: 0 });
    const centre = zoneWorld(zone, 0, 0, { x: 0, z: 0 });
    const cam = Math.atan2(centre.x - spot.x, centre.z - spot.z);
    h.world.player.place(new Vector3(spot.x, h.world.groundY(spot.x, spot.z), spot.z), cam);
    // arm it outside the wave: the first step starts the wave (part 1)
    let part1: number[] = [];
    let i = 0;
    for (; i < 5 && part1.length === 0; i++) {
      const inp = emptyFrame(cam);
      if (i === 0) inp.pressed.lock = true;
      h.world.step(inp, 1 / 60);
      part1 = h.world.enemies.map((e) => e.id);
    }
    expect(part1.length).toBeGreaterThan(0);
    expect(h.world.lock.armed).toBe(true);
    // part 1 drops before the lock looks at it; part 2 comes in at the courtyard's corners and wall middles
    for (const id of part1) kill(h.world, id);
    h.world.setAi(false);
    play(h, 2, [], cam);
    const part2 = h.world.enemies.filter((e) => e.alive);
    expect(part2.length).toBeGreaterThan(0);
    const dists = part2.map((e) => flat(e.pos, h.world.player.pos));
    expect(Math.min(...dists)).toBeGreaterThan(LOCK.armedRange); // precondition: this seed spawns them far
    const wait = play(h, 30, [], cam);
    expect(wait.snaps.every((s) => s.lock === null && s.lockArmed)).toBe(true);
    h.world.setAi(true);
    const hub = new InputHub([]);
    let got: { id: number; dist: number } | null = null;
    for (let k = 0; k < 600 && !got; k++) {
      const before = new Map(h.world.targets.map((t) => [t.id, flat(t.pos, h.world.player.pos)]));
      h.world.step(hub.sample(cam), 1 / 60);
      const t = h.world.lock.target;
      if (t) got = { id: t.id, dist: before.get(t.id)! };
    }
    expect(got).not.toBeNull();
    expect(part2.map((e) => e.id)).toContain(got!.id);
    expect(got!.dist).toBeLessThanOrEqual(LOCK.armedRange);
    h.dispose();
  });

  it("the automatic pick keeps to +-60 degrees of the camera: an enemy walking in at 90 degrees is not locked, at 30 degrees it is", async () => {
    const side = await field();
    play(side, 2, taps("lock", 0));
    const a = off(90, 20);
    const [s] = side.world.spawn("imp", 1, a);
    // it walks right up to the hero at the camera's side: no camera swing (checked until it is close: since round 12
    // a waiting imp then circles slowly round the hero, so its bearing drifts after its attack)
    expect(untilLocked(side, 240, (w) => flat(w.enemyById(s!)!.pos, w.player.pos) < 3)).toBeNull();
    expect(flat(side.world.enemyById(s!)!.pos, side.world.player.pos)).toBeLessThan(3);
    // a press still takes it (the manual cone is wider)
    expect(play(side, 2, taps("lockNext", 0)).last.lock).toBe(s);
    side.dispose();

    const ahead = await field();
    play(ahead, 2, taps("lock", 0));
    const [f] = ahead.world.spawn("imp", 1, off(30, 20));
    const got = untilLocked(ahead, 400);
    expect(got?.id).toBe(f);
    expect(got!.dist).toBeLessThanOrEqual(LOCK.armedRange);
    expect(got!.dist).toBeGreaterThan(LOCK.armedRange - 0.5);
    ahead.dispose();
  });

  it("the wheel / flick while armed with no target picks the best target in the manual cone; unarmed it does nothing", async () => {
    const unarmed = await field();
    unarmed.world.spawn("imp", 1, off(70, 16)); // past the armed range, inside the manual cone
    unarmed.world.setAi(false);
    expect(play(unarmed, 3, taps("lockNext", 0)).last).toMatchObject({ lock: null, lockArmed: false });
    unarmed.dispose();

    const h = await field();
    play(h, 2, taps("lock", 0)); // armed, nothing in range
    const [imp] = h.world.spawn("imp", 1, off(70, 16));
    h.world.setAi(false);
    const wait = play(h, 20);
    expect(wait.snaps.every((s) => s.lock === null && s.lockArmed)).toBe(true); // 16 m and 70 degrees off: no automatic pick
    const r = play(h, 2, taps("lockPrev", 0));
    expect(r.last.lock).toBe(imp);
    expect(of(r, "lock")).toMatchObject([{ target: imp, armed: true }]);
    expect(of(r, "lockSwitch")).toEqual([]);
    h.dispose();
  });

  it("no automatic pick while hanging, shimmying or climbing a ledge; it comes once he stands", async () => {
    const h = await headlessWorld(5, "field");
    const wall = RUIN_WALLS[4]!; // the low practice wall
    const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw); // its face normal (the hero hangs on the -n side)
    const sx = wall.x - nx * (wall.thick / 2 + 0.75), sz = wall.z - nz * (wall.thick / 2 + 0.75);
    h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), wall.yaw);
    const cam = wall.yaw; // looking at the wall
    const grab = play(h, 40, [...taps("lock", 0), ...taps("jump", 2)], cam);
    expect(of(grab, "ledgeGrab").length).toBe(1);
    expect([h.world.player.motion, h.world.lock.armed, h.world.lock.target]).toEqual(["hang", true, null]);
    // an imp 6 m past the wall, straight ahead: inside the armed range and the automatic cone
    const [imp] = h.world.spawn("imp", 1, { x: wall.x + nx * 6, z: wall.z + nz * 6 });
    h.world.setAi(false);
    expect(flat(h.world.enemyById(imp!)!.pos, h.world.player.pos)).toBeLessThan(LOCK.armedRange);
    const hang = play(h, 30, [], cam);
    const shimmy = play(h, 30, [{ at: 0, move: [1, 0] }, { at: 29, move: [0, 0] }], cam);
    expect(shimmy.snaps.some((s) => s.player.motion === "shimmy")).toBe(true);
    for (const s of [...hang.snaps, ...shimmy.snaps]) expect([s.lock, s.player.motion === "hang" || s.player.motion === "shimmy"]).toEqual([null, true]);
    // climb up: still nothing while the climb runs, then the pick once he is standing on the wall
    const climb = play(h, 90, taps("jump", 0), cam);
    const climbing = climb.snaps.filter((s) => s.player.motion === "climb");
    expect(climbing.length).toBeGreaterThan(0);
    expect(climbing.every((s) => s.lock === null)).toBe(true);
    expect(climb.last.lock).toBe(imp);
    h.dispose();
  });

  it("gamepad R3 does what G does (arm, auto-lock, disarm)", async () => {
    const pad = { connected: true, mapping: "standard", buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })), axes: [0, 0, 0, 0] };
    vi.stubGlobal("navigator", { getGamepads: () => [pad] });
    const run = async (device: "pad" | "script") => {
      const h = await field();
      const hub = new InputHub(device === "pad" ? [new Gamepad()] : []);
      const out: Snap[] = [];
      const step = (lock: boolean, frames = 1) => {
        for (let i = 0; i < frames; i++) {
          let inp: InputFrame;
          if (device === "pad") {
            pad.buttons[PAD.R3]!.value = lock && i === 0 ? 1 : 0;
            inp = hub.sample(CAM);
          } else {
            inp = emptyFrame(CAM);
            inp.pressed.lock = inp.held.lock = lock && i === 0;
          }
          h.world.step(inp, 1 / 60);
          out.push(h.world.snapshot());
        }
      };
      step(true, 2); // arm: nothing in range
      h.world.spawn("imp", 1, { x: HERO.x, z: HERO.z - 20 });
      step(false, 200); // walks in, gets locked
      const lockedOn = h.world.lock.target?.id ?? null;
      step(true, 2); // disarm
      h.dispose();
      return { out, lockedOn };
    };
    const padRun = await run("pad");
    const keyRun = await run("script");
    expect(padRun.out[0]!.lockArmed).toBe(true);
    expect(padRun.lockedOn).not.toBe(null);
    expect(padRun.out.at(-1)!.lockArmed).toBe(false);
    expect(padRun.out.at(-1)!.lock).toBe(null);
    expect(padRun.out.map((s) => [s.lock, s.lockArmed])).toEqual(keyRun.out.map((s) => [s.lock, s.lockArmed]));
  });

  it("is deterministic: same seed + same input = same lock history", async () => {
    const script = [...taps("lock", 0), { at: 10, move: [0, 1] }, { at: 40, move: [0, 0] }];
    const go = async () => {
      const h = await field(7);
      h.world.spawn("imp", 2, { x: HERO.x, z: HERO.z - 22 });
      const r = play(h, 240, script);
      h.dispose();
      return r.snaps.map((s) => [s.lock, s.lockArmed, s.player.pos]);
    };
    const a = await go();
    expect(a).toEqual(await go());
    expect(a.some(([lock]) => lock !== null)).toBe(true);
  });
});

describe("LockOn (unit)", () => {
  const tgt = (id: number, x: number, z: number): Target => ({ id, pos: new Vector3(x, 0, z), alive: true }) as unknown as Target;
  const targetOf = (l: LockOn): Target | null => l.target;

  it("does not auto-acquire while acquiring is held off (the hero knocked out)", () => {
    const lock = new LockOn();
    const press = emptyFrame(0);
    press.pressed.lock = true;
    lock.step(press, Vector3.Zero(), 0, []);
    expect(lock.armed).toBe(true);
    const near = [tgt(1, 0, 4)];
    lock.step(emptyFrame(0), Vector3.Zero(), 0, near, false);
    expect(lock.target).toBe(null);
    lock.step(emptyFrame(0), Vector3.Zero(), 0, near, true);
    expect(lock.target?.id).toBe(1);
  });

  it("auto-acquire keeps to the camera's acquire cone and the armed range", () => {
    const lock = new LockOn();
    const press = emptyFrame(0);
    press.pressed.lock = true;
    lock.step(press, Vector3.Zero(), 0, []);
    lock.step(emptyFrame(0), Vector3.Zero(), 0, [tgt(1, 0, -4)]); // behind the camera
    expect(lock.target).toBe(null);
    lock.step(emptyFrame(0), Vector3.Zero(), 0, [tgt(4, 8, 0)]); // 90 degrees off: inside the manual cone, not the automatic one
    expect(lock.target).toBe(null);
    lock.step(emptyFrame(0), Vector3.Zero(), 0, [tgt(5, 8 * Math.sin(Math.PI / 6), 8 * Math.cos(Math.PI / 6))]); // 30 degrees off
    expect(lock.target?.id).toBe(5);
    lock.target = null;
    lock.step(emptyFrame(0), Vector3.Zero(), 0, [tgt(2, 0, LOCK.armedRange + 0.5)]);
    expect(lock.target).toBe(null);
    lock.step(emptyFrame(0), Vector3.Zero(), 0, [tgt(3, 0, LOCK.armedRange - 0.5)]);
    expect(targetOf(lock)?.id).toBe(3); // (read through a call: TS still narrows lock.target to null from above)
    lock.clear();
    expect(lock.armed).toBe(false);
  });
});
