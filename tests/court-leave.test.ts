import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import type { Enemy } from "../src/sim/enemies";
import { COURT, insideZone, ZONES, zoneWorld } from "../src/sim/terrain";
import type { World } from "../src/sim/world";
import { SEAL } from "../src/sim/zones";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Leaving a sealed courtyard over its walls changes nothing (user decision, playtest 2): the wave goes on. So there must
 * be no dead end (he can climb back in, an enemy that got out can be killed there), a second courtyard has to work while
 * the first one runs, and the enemies he left behind must not take part in the fights he has elsewhere.
 */
type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };
const P = { x: 0, z: 0 };
const SIDES = [["n", 0, 1], ["s", 0, -1], ["e", 1, 0], ["w", -1, 0]] as const;
const HOLLOW = ZONES.findIndex((z) => z.id === "hollow");
const WELLSPRING = ZONES.findIndex((z) => z.id === "wellspring");
/** This far past the inner wall face: on the open ground outside / on top of the wall. */
const OUTSIDE = COURT.thick + 5, ON_TOP = COURT.thick / 2;

function play(h: H, frames: number, yaw = 0, tweak: (i: number, inp: InputFrame) => void = () => undefined): Ev[] {
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = emptyFrame(yaw);
    tweak(i, inp);
    h.world.step(inp, 1 / 60);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return events;
}
/** The hero at zone-local (lx, lz) of courtyard `z`, on the ground (or on the wall top with `top`). */
function put(h: H, z: number, lx: number, lz: number, yaw = 0, top = false): void {
  const p = zoneWorld(ZONES[z]!, lx, lz, P);
  h.world.player.place(new Vector3(p.x, top ? h.world.floorAt(p.x, p.z, 20) : h.world.groundY(p.x, p.z), p.z), yaw);
}
function putEnemy(h: H, e: Enemy, z: number, lx: number, lz: number): void {
  const p = zoneWorld(ZONES[z]!, lx, lz, P);
  e.body.reset();
  e.pos.set(p.x, h.world.groundY(p.x, p.z) + e.stats.hover, p.z);
  e.prevPos.copyFrom(e.pos);
}
/** Starts courtyard `z`'s wave and waits until he is shut in. */
function shutIn(h: H, z: number) {
  put(h, z, 0, 0);
  play(h, 60);
  const zone = h.world.zones.zones[z]!;
  expect(zone.state).toBe("active");
  expect(zone.seals.every((s) => s.solid)).toBe(true);
  return zone;
}
const living = (w: World, ids: readonly number[]) => ids.map((id) => w.enemyById(id)).filter((e): e is Enemy => e !== null && e.alive);
/** Kills a courtyard's wave, both parts, and lets its doors open. */
function finish(h: H, z: number): Ev[] {
  const zone = h.world.zones.zones[z]!, events: Ev[] = [];
  for (let k = 0; k < 4 && zone.state === "active"; k++) {
    for (const e of living(h.world, zone.enemyIds)) e.kill();
    events.push(...play(h, 2));
  }
  events.push(...play(h, SEAL.openFrames + 2));
  return events;
}
/** World yaw straight in through side (ax, az) from outside. */
const inward = (z: number, ax: number, az: number) => {
  const c = Math.cos(ZONES[z]!.yaw), s = Math.sin(ZONES[z]!.yaw);
  return Math.atan2(-(ax * c + az * s), ax * s - az * c);
};
/**
 * Climbs over the wall ahead (the stick along `yaw`): a jump, a wall kick or the air jump every 13 frames, up the ledge
 * he grabs, over the top; then he only walks on until `clear`, and lands. True once he stands on the ground there.
 */
function climbOver(h: H, yaw: number, clear: (x: number, z: number) => boolean, frames = 420): boolean {
  const w = h.world, start = w.player.pos.y;
  let last = -100, up = false, over = false;
  for (let i = 0; i < frames; i++) {
    const inp = emptyFrame(yaw), p = w.player;
    if (p.grounded && p.pos.y > start + 5) up = true; // on the wall top
    over ||= clear(p.pos.x, p.pos.z);
    inp.moveY = over ? 0 : 1;
    if (!up && (i === 0 || (p.motion === "hang" ? i - last > 4 : !p.grounded && p.motion !== "climb" && i - last > 12))) {
      inp.pressed.jump = inp.held.jump = true;
      last = i;
    }
    w.step(inp, 1 / 60);
    if (over && p.grounded && p.pos.y < w.groundY(p.pos.x, p.pos.z) + 0.3) return true;
  }
  return false;
}

describe("a sealed courtyard's wave runs on when the hero climbs out over the walls", () => {
  it.each(ZONES.map((z, i) => [z.id, i] as const))("%s: out over a wall, back in over every wall by jumps, wall kicks and the ledge grab, the wave untouched; cleared from outside its doors open", async (_id, z) => {
    const h = await headlessWorld(7, "field");
    const w = h.world, zone = ZONES[z]!;
    w.setAi(false);
    const run = shutIn(h, z);
    const ids = [...run.enemyIds];
    const out: string[] = [], back: string[] = [];
    for (const [side, ax, az] of SIDES) {
      const half = ax !== 0 ? zone.hz : zone.hx, yaw = inward(z, ax, az);
      const at = (d: number, u: number): [number, number] => [ax !== 0 ? ax * (zone.hx + d) : u, az !== 0 ? az * (zone.hz + d) : u];
      for (const u of [-half * 0.6, half * 0.6]) {
        put(h, z, ...at(-0.75, u), yaw + Math.PI);
        play(h, 2);
        if (climbOver(h, yaw + Math.PI, (x, zz) => !insideZone(zone, x, zz, -(COURT.thick + 0.8)))) out.push(side);
        put(h, z, ...at(COURT.thick + 0.75, u), yaw);
        play(h, 2);
        if (climbOver(h, yaw, (x, zz) => insideZone(zone, x, zz, 0.5))) back.push(side);
      }
    }
    expect(out.length, "out over some wall").toBeGreaterThan(0);
    for (const [side] of SIDES) expect(back, `back in over the ${side} wall`).toContain(side);
    expect(run.state).toBe("active");
    expect(run.enemyIds).toEqual(ids);
    expect(living(w, ids)).toHaveLength(ids.length);
    expect(run.seals.every((s) => s.solid)).toBe(true);
    put(h, z, 0, -(zone.hz + OUTSIDE));
    finish(h, z);
    expect(run.state).toBe("cleared");
    expect(run.seals.every((s) => !s.solid)).toBe(true);
    h.dispose();
  }, 60_000);

  it("an enemy of the wave that ended up outside does not block the clear: he goes out and beats it there", async () => {
    const h = await headlessWorld(7, "field");
    const w = h.world, zone = ZONES[HOLLOW]!;
    w.setAi(false);
    const run = shutIn(h, HOLLOW);
    for (const e of living(w, run.enemyIds)) e.kill();
    play(h, 2);
    expect(run.pending).toBeNull(); // part 2 is in
    const [last, ...rest] = living(w, run.enemyIds);
    for (const e of rest) e.kill();
    putEnemy(h, last!, HOLLOW, 0, zone.hz + OUTSIDE);
    play(h, 30);
    expect(run.state).toBe("active");
    put(h, HOLLOW, 0, zone.hz + OUTSIDE - 1.6, zone.yaw);
    const r = play(h, 900, zone.yaw, (i, inp) => {
      if (i === 0) inp.pressed.lock = true;
      if (i % 12 === 6) inp.pressed.attack = true;
    });
    expect(r.filter((e) => e.type === "death").map((e) => e.actor)).toEqual([last!.id]);
    expect(run.state).toBe("cleared");
    expect(run.seals.every((s) => !s.solid)).toBe(true);
    h.dispose();
  });

  it("with one wave left running another courtyard starts, seals and clears by itself; the first one clears after it", async () => {
    const h = await headlessWorld(7, "field");
    const w = h.world, first = shutIn(h, HOLLOW);
    w.setAi(false);
    const ids = [...first.enemyIds];
    put(h, HOLLOW, 0, ZONES[HOLLOW]!.hz + OUTSIDE);
    play(h, 30);
    const second = shutIn(h, WELLSPRING);
    expect(first.state).toBe("active");
    const r = finish(h, WELLSPRING);
    expect(r.flatMap((e) => (e.type === "reinforce" ? [e.zone] : []))).toEqual(["wellspring"]);
    expect(r.flatMap((e) => (e.type === "zone" ? [`${e.id} ${e.state}`] : []))).toEqual(["wellspring cleared"]);
    expect(second.seals.every((s) => !s.solid)).toBe(true);
    expect(first.state).toBe("active");
    expect(first.seals.every((s) => s.solid)).toBe(true);
    expect(living(w, ids)).toHaveLength(ids.length);
    expect(finish(h, HOLLOW).flatMap((e) => (e.type === "reinforce" ? [e.zone] : []))).toEqual(["hollow"]);
    expect(first.state).toBe("cleared");
    h.dispose();
  });

  it("knocked out, inside or after he left, he gets up where he fell and the wave runs on", async () => {
    const h = await headlessWorld(7, "field");
    const w = h.world, p = w.player;
    w.setAi(false);
    const run = shutIn(h, HOLLOW);
    const ids = [...run.enemyIds];
    for (const lz of [0, ZONES[HOLLOW]!.hz + OUTSIDE]) {
      put(h, HOLLOW, 0, lz);
      play(h, 2);
      p.hp = 0;
      p.knockOut();
      expect(p.ko).toBe(true);
      const at = p.pos.clone();
      play(h, 400);
      expect(p.ko).toBe(false);
      expect(p.hp).toBeGreaterThan(1);
      expect(Math.hypot(p.pos.x - at.x, p.pos.z - at.z)).toBeLessThan(1);
      expect(run.state).toBe("active");
      expect(run.enemyIds).toEqual(ids);
      expect(run.seals.every((s) => s.solid)).toBe(true);
    }
    h.dispose();
  });

  it("the clear command and a sandbox reset still end a wave he left", async () => {
    const h = await headlessWorld(7, "field");
    const w = h.world;
    w.setAi(false);
    for (const end of [() => w.clearEnemies(), () => w.resetSandbox()]) {
      const run = shutIn(h, HOLLOW);
      put(h, HOLLOW, 0, ZONES[HOLLOW]!.hz + OUTSIDE);
      play(h, 5);
      expect(run.state).toBe("active");
      end();
      play(h, SEAL.openFrames + 2);
      expect(run.state).toBe("idle");
      expect(run.seals.every((s) => !s.solid)).toBe(true);
    }
    h.dispose();
  });
});

describe("enemies a sealed courtyard's walls keep from the hero stay out of his fights elsewhere", () => {
  /** The hollow's wave running (nobody can die), then the hero on its zone-local z axis at `lz`. */
  async function left(lz: number, top = false) {
    const h = await headlessWorld(7, "field");
    const w = h.world, zone = ZONES[HOLLOW]!;
    const run = shutIn(h, HOLLOW);
    const foes = living(w, run.enemyIds);
    for (const e of foes) e.hp = e.hpMax = 1e6;
    put(h, HOLLOW, 0, lz, zone.yaw, top);
    return { h, w, zone, foes };
  }
  const busy = (w: World, e: Enemy) => w.tokens.holds(e.id) || e.mind.attack !== null;

  it("they hold no attack slot: the pack he fights outside gets them all", async () => {
    const { h, w, zone, foes } = await left(ZONES[HOLLOW]!.hz + COURT.thick + 1.5);
    // the camera on the wall: the shut-in ones, up against its other side, are the nearest enemies in view
    const back = zone.yaw + Math.PI;
    play(h, 150, back); // whoever was mid-attack when he left finishes it
    const pack = w.spawn("imp", 3, zoneWorld(zone, 5, zone.hz + COURT.thick + 2, { x: 0, z: 0 }));
    let shutInBusy = 0, starts = 0;
    const attacking = new Set<number>();
    play(h, 900, back, () => {
      w.player.hp = w.player.hpMax;
      shutInBusy += foes.filter((e) => busy(w, e)).length;
      for (const id of pack) {
        const on = w.enemyById(id)!.mind.attack !== null;
        if (on && !attacking.has(id)) starts++;
        if (on) attacking.add(id);
        else attacking.delete(id);
      }
    });
    expect(shutInBusy).toBe(0);
    expect(starts).toBeGreaterThan(6);
    h.dispose();
  });

  it("up on the wall top no melee enemy holds a slot; a gunner inside with a clear line to him does, and shoots", async () => {
    const { h, w, zone, foes } = await left(ZONES[HOLLOW]!.hz + ON_TOP, true);
    const up = () => put(h, HOLLOW, 0, zone.hz + ON_TOP, zone.yaw, true);
    play(h, 150);
    const mid = zoneWorld(zone, 0, 0, { x: 0, z: 0 });
    const gunner = w.enemyById(w.spawn("gunner", 1, mid)[0]!)!;
    let melee = 0, shots = 0, was = false;
    for (let k = 0; k < 900; k++) {
      w.player.hp = w.player.hpMax;
      if (w.player.pos.y < w.groundY(mid.x, mid.z) + 5) up(); // a shot knocked him off: back up
      play(h, 1, zone.yaw + Math.PI);
      melee += foes.filter((e) => e.kind === "imp" && busy(w, e)).length;
      const on = gunner.mind.attack !== null;
      if (on && !was) shots++;
      was = on;
    }
    expect(shots).toBeGreaterThan(1);
    expect(melee).toBe(0);
    h.dispose();
  });

  it("lock-on and E pass them over: a lock on one holds on the wall top, lets go outside but stays armed, and takes the next enemy out there", async () => {
    const { h, w, zone, foes } = await left(-0.5);
    w.setAi(false);
    const imp = foes.find((e) => e.kind === "imp")!;
    for (const e of foes) e.mind.cancel(w.tokens, 0);
    foes.forEach((e, i) => putEnemy(h, e, HOLLOW, 2.5 + i, zone.hz - 0.8)); // along the north wall's inside
    putEnemy(h, imp, HOLLOW, 0, 1);
    play(h, 1, zone.yaw, (_i, inp) => (inp.pressed.lock = true));
    expect(w.lock.target?.id).toBe(imp.id);
    imp.hp = 1; // weak: E would finish it off
    play(h, 2, zone.yaw);
    expect(w.reaction.command).not.toBeNull();
    const back = zone.yaw + Math.PI; // the camera on the wall
    putEnemy(h, imp, HOLLOW, 0, zone.hz - 0.6);
    put(h, HOLLOW, 0, zone.hz + ON_TOP, back, true);
    play(h, 2, back);
    expect(w.lock.target?.id).toBe(imp.id);
    put(h, HOLLOW, 0, zone.hz + COURT.thick + 0.7, back);
    for (let k = 0; k < 60; k++) {
      play(h, 1, back);
      expect(w.lock.target?.id).toBeUndefined();
      expect(w.reaction.command).toBeNull();
    }
    expect(w.lock.armed).toBe(true);
    const [near] = w.spawn("imp", 1, zoneWorld(zone, 0, zone.hz + COURT.thick + 6, { x: 0, z: 0 }));
    play(h, 5, zone.yaw);
    expect(w.lock.target?.id).toBe(near);
    h.dispose();
  });
});
