import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { FIELD_SEALS, FIELD_SOLIDS, type SealSolid } from "../src/sim/ground";
import { MOBILITY, MOVE } from "../src/sim/player";
import { heightAt, STAIRS, ZONES } from "../src/sim/terrain";
import { headlessWorld } from "./helpers/headlessWorld";
import { rampWorld, type RampSample } from "./helpers/rampWorld";

/**
 * Round 12 movement on slopes and steps (playtest-2 #5 "hard time moving forward" at the highcourt south gate, #15
 * "more momentum to run over steeper climbs"). Walkable slopes no longer eat the run's speed, banks above the walking
 * limit are climbed on momentum (further the faster he comes), too steep ones stop him or slide him back, the hero
 * steps up 0.55 m stair steps like the enemies do; walls, cliffs and rails stay what they were.
 */

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

/** One frame of stick-forward input looking along `yaw` (Rush held from the first frame for Quick Run). */
function forward(yaw: number, i: number, rush: boolean, stick = 1): InputFrame {
  const inp = emptyFrame(yaw);
  inp.moveY = stick;
  if (rush) {
    inp.held.rush = true;
    inp.pressed.rush = i === 0;
  }
  return inp;
}

/**
 * Frames to run along a doorway's line from `from` to `to` m (signed distance along its inward normal: negative =
 * outside), the hero starting on the floor there (the bridge deck, not the gorge under it). -1 if he never gets there.
 */
function doorRun(h: H, sd: SealSolid, from: number, to: number, rush: boolean): number {
  const w = h.world;
  const sgn = to > from ? 1 : -1;
  const sx = sd.x + sd.inX * from, sz = sd.z + sd.inZ * from;
  const yaw = Math.atan2(sd.inX * sgn, sd.inZ * sgn);
  w.player.place(new Vector3(sx, w.floorAt(sx, sz, heightAt(sx, sz) + 4), sz), yaw);
  h.idle(2);
  for (let i = 0; i < 240; i++) {
    w.step(forward(yaw, i, rush), 1 / 60);
    const p = w.player.pos;
    if (sgn * ((p.x - sd.x) * sd.inX + (p.z - sd.z) * sd.inZ - to) >= 0) return i + 1;
  }
  return -1;
}

/** The same 9 m on the flat arena floor (the reference time). */
async function flatRun(rush: boolean): Promise<number> {
  const a = await headlessWorld(1);
  a.world.player.place(new Vector3(0, 0, -2), Math.PI);
  a.idle(2);
  let frames = -1;
  for (let i = 0; i < 240 && frames < 0; i++) {
    a.world.step(forward(Math.PI, i, rush), 1 / 60);
    if (a.world.player.pos.z <= -11) frames = i + 1;
  }
  a.dispose();
  return frames;
}

/** Up a synthetic ramp from 8 m before its foot for `frames` frames: how far up it got, its climbing speed, the end state. */
async function rampRun(deg: number, rush: boolean, frames = 180) {
  const r = await rampWorld(deg);
  r.place(-8);
  const s = r.run(frames, 1, rush);
  r.dispose();
  const maxX = Math.max(...s.map((p) => p.x));
  const climbing = s.filter((p) => p.x > 1 && p.x < 4 && p.vx > 0.1);
  const speed = climbing.length ? climbing.reduce((a, p) => a + p.vx, 0) / climbing.length : 0;
  return { maxX, speed, last: s.at(-1)!, samples: s };
}

const doorName = (sd: SealSolid) => `${ZONES[sd.zone]!.id}/${ZONES[sd.zone]!.openings[sd.opening]!.side}`;

describe("slopes and steps (round 12): doorways", () => {
  it("every courtyard doorway is run through both ways, at run and Quick Run, within 15% of the flat-ground time", async () => {
    const ref = { run: await flatRun(false), rush: await flatRun(true) };
    expect(ref.run).toBeGreaterThan(40);
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    for (const z of h.world.zones.zones) z.state = "cleared"; // no waves, no seals: only the ground is tested
    const slow: string[] = [];
    const table: string[] = [];
    for (const sd of FIELD_SEALS) {
      const cells: string[] = [];
      for (const [dir, from, to] of [["in", -7, 2], ["out", 3, -6]] as const) {
        for (const rush of [false, true]) {
          const frames = doorRun(h, sd, from, to, rush);
          const limit = Math.ceil((rush ? ref.rush : ref.run) * 1.15);
          cells.push(`${dir}${rush ? "/QR" : ""} ${frames}`);
          if (frames < 0 || frames > limit) slow.push(`${doorName(sd)} ${dir} ${rush ? "Quick Run" : "run"}: ${frames} frames (limit ${limit})`);
        }
      }
      table.push(`${doorName(sd).padEnd(14)} ${cells.join("  ")}`);
    }
    console.log(`doorway runs, 9 m (flat: run ${ref.run}, Quick Run ${ref.rush} frames)\n${table.join("\n")}`);
    expect(slow).toEqual([]);
    h.dispose();
  }, 120000);
});

describe("slopes and steps (round 12): the slope rules on a synthetic ramp", () => {
  it("walkable slopes keep the run going, slowed by (1 - 0.4 sin a): 20 and 30 degrees at run and Quick Run", async () => {
    for (const deg of [20, 30]) {
      // the run (11.25 m/s, decision #13) and Quick Run (x1.6) targets x (1 - 0.4 sin a)
      const k = 1 - 0.4 * Math.sin((deg * Math.PI) / 180);
      const run = MOVE.runSpeed * k, rush = MOVE.runSpeed * MOBILITY.rushRun * k;
      const a = await rampRun(deg, false);
      const b = await rampRun(deg, true);
      expect(a.speed).toBeGreaterThan(run - 0.25);
      expect(a.speed).toBeLessThan(run + 0.25);
      expect(b.speed).toBeGreaterThan(rush - 0.4);
      expect(b.speed).toBeLessThan(rush + 0.4);
      // never stalls: still climbing at the end
      expect(a.last.vx).toBeGreaterThan(run - 0.5);
      expect(a.maxX).toBeGreaterThan(9);
    }
  }, 60000);

  it("momentum: a run carries him ~2-4 m up a 36 degree bank, Quick Run 6+ m; then he slides back down", async () => {
    const run = await rampRun(36, false);
    const rush = await rampRun(36, true);
    expect(run.maxX).toBeGreaterThan(2);
    expect(run.maxX).toBeLessThan(4.5);
    expect(rush.maxX).toBeGreaterThan(6);
    expect(rush.maxX).toBeGreaterThan(run.maxX + 2);
    // the speed decays on the bank (no grip above the walking limit) and he ends back at its foot
    for (const r of [run, rush]) {
      const top = r.samples.findIndex((p) => p.x === r.maxX);
      expect(r.samples[top]!.vx).toBeLessThan(1);
      const after = r.samples.slice(top);
      expect(Math.min(...after.map((p) => p.x))).toBeLessThan(r.maxX - 0.8);
      expect(after.every((p) => p.grounded)).toBe(true);
    }
  }, 60000);

  it("the climbable bank rises with speed: 45 degrees stops a run at its foot, Quick Run gets several metres up", async () => {
    const run = await rampRun(45, false);
    const rush = await rampRun(45, true);
    expect(run.maxX).toBeLessThan(0.5);
    expect(rush.maxX).toBeGreaterThan(3);
    expect(rush.last.x).toBeLessThan(rush.maxX - 1);
  }, 60000);

  it("55 degrees is never climbed, whatever the speed (Quick Run at 1.5x the run speed too, 27 m/s)", async () => {
    const run = await rampRun(55, false, 120);
    const rush = await rampRun(55, true, 120);
    expect(run.maxX).toBeLessThan(0.4);
    expect(rush.maxX).toBeLessThan(0.4);
    const speed = MOVE.runSpeed;
    MOVE.runSpeed = speed * 1.5; // Quick Run 27 m/s
    try {
      const fast = await rampRun(55, true, 120);
      expect(fast.maxX).toBeLessThan(0.6); // into the ramp's foot (the slope there reads 45-55 degrees), no further
    } finally {
      MOVE.runSpeed = speed;
    }
  }, 60000);

  it("a bank too steep to stand on slides him back down; a walkable one holds him; a slow walk does not get onto a steep one", async () => {
    const steep = await rampWorld(45);
    steep.place(4);
    const s = steep.run(60, 0);
    steep.dispose();
    expect(s.at(-1)!.x).toBeLessThan(2.5); // slid back down
    expect(s.every((p) => p.grounded)).toBe(true); // sliding, not falling
    expect(s[20]!.speed).toBeGreaterThan(1);
    expect(s[20]!.motion).toBe("idle"); // shown standing, not running backwards
    const gentle = await rampWorld(25);
    gentle.place(4);
    const g = gentle.run(60, 0);
    gentle.dispose();
    expect(Math.abs(g.at(-1)!.x - 4)).toBeLessThan(0.02);
    const walk = await rampWorld(36);
    walk.place(-3);
    const w = walk.run(120, 0.35); // ~2.6 m/s
    walk.dispose();
    expect(Math.max(...w.map((p) => p.x))).toBeLessThan(0.6);
  }, 60000);

  it("the feet stay on the slope (pos.y = the ground under the axis), never floating or sinking", async () => {
    const r = await rampWorld(30);
    r.place(-6);
    const s: RampSample[] = r.run(120, 1);
    for (const p of s) expect(Math.abs(p.y - r.ground.terrainAt(p.x))).toBeLessThan(0.005);
    r.dispose();
  }, 30000);

  it("Havok's character controller does not cap the speed: Quick Run reaches 18 m/s on flat ground, 27 at 1.5x the run speed", async () => {
    const q = await rampWorld(0);
    q.place(-60);
    const qs = q.run(90, 1, true);
    q.dispose();
    expect(qs.at(-1)!.speed).toBeCloseTo(18, 1); // MOVE.runSpeed 11.25 x MOBILITY.rushRun 1.6
    const speed = MOVE.runSpeed;
    MOVE.runSpeed = speed * 1.5;
    try {
      const r = await rampWorld(0);
      r.place(-60);
      const s = r.run(90, 1, true);
      r.dispose();
      expect(s.at(-1)!.speed).toBeCloseTo(27, 1);
    } finally {
      MOVE.runSpeed = speed;
    }
  }, 30000);
});

describe("slopes and steps (round 12): steps, walls and fences on the field", () => {
  it("the rampart stair (0.55 m steps) is run up at full speed, on the ground every step, onto the wall walk; a slow walk climbs it too", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    w.setAi(false);
    const walk = FIELD_SOLIDS.find((sd) => sd.kind === "walk")!;
    for (const stick of [1, 0.4]) {
      w.player.place(new Vector3(-35.5, heightAt(-35.5, STAIRS[0]!.z), STAIRS[0]!.z), Math.PI / 2);
      h.idle(2);
      let top = -1;
      for (let i = 0; i < 240 && top < 0; i++) {
        w.step(forward(Math.PI / 2, i, false, stick), 1 / 60);
        const p = w.player;
        if (p.pos.y >= walk.y1 - 0.01) top = i;
        else expect(p.grounded).toBe(true);
        if (stick === 1 && i > 10) expect(Math.hypot(p.vel.x, p.vel.z)).toBeGreaterThan(MOVE.runSpeed - 0.1);
      }
      expect(top).toBeGreaterThan(0);
      expect(top).toBeLessThan(stick === 1 ? 80 : 200);
    }
    h.dispose();
  }, 60000);

  it("the bridge's rails stay fences: running into one, square or glancing, never steps onto it", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    w.setAi(false);
    const rail = FIELD_SOLIDS.find((sd) => sd.kind === "rail" && sd.x > 0 && sd.z > -47)!;
    const deck = FIELD_SOLIDS.find((sd) => sd.kind === "deck" && sd.z > -47)!;
    const speed = MOVE.runSpeed;
    try {
      for (const scale of [1, 1.5]) {
        MOVE.runSpeed = speed * scale;
        // square on, then glancing at 20 / 34 / 46 / 57 / 69 degrees off the rail's line, Quick Run
        for (const yaw of [Math.PI / 2, Math.PI - 0.35, Math.PI - 0.6, Math.PI - 0.8, Math.PI - 1, Math.PI - 1.2]) {
          w.player.place(new Vector3(0.6, deck.y1, -37), yaw);
          h.idle(2);
          for (let i = 0; i < 20; i++) { // at 1.5x a longer run leaves the span's south end into the gap
            w.step(forward(yaw, i, true), 1 / 60);
            expect(w.player.pos.y).toBeLessThan(deck.y1 + 0.05);
            expect(w.player.pos.x).toBeLessThan(rail.x - rail.hx - 0.3);
          }
        }
      }
    } finally {
      MOVE.runSpeed = speed;
    }
    h.dispose();
  }, 60000);

  it("walls, rim cliffs, the Moon Gate's 1.2 m rows and 55+ degree banks are not climbed by running into them (Quick Run 18 m/s, and 27)", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    w.setAi(false);
    for (const z of w.zones.zones) z.state = "cleared";
    const ws = FIELD_SEALS.find((sd) => doorName(sd) === "wellspring/e")!;
    const runs: { name: string; x: number; z: number; yaw: number }[] = [
      // a courtyard wall from outside, 4 m along from the wellspring east gate
      { name: "courtyard wall", x: ws.x - ws.inX * 3 - ws.inZ * 4, z: ws.z - ws.inZ * 3 + ws.inX * 4, yaw: Math.atan2(ws.inX, ws.inZ) },
      { name: "rim cliff (east)", x: 78, z: 22, yaw: Math.PI / 2 },
      { name: "Moon Gate row", x: 0.32, z: 76.5, yaw: 0 },
      { name: "bank under the Moon Gate (54-61 deg)", x: -6, z: 66, yaw: 0 },
      { name: "gorge bank by the bridge (51-56 deg)", x: 5, z: -47, yaw: 0 },
    ];
    const speed = MOVE.runSpeed;
    try {
      for (const scale of [1, 1.5]) {
        MOVE.runSpeed = speed * scale;
        for (const r of runs) {
          w.player.place(new Vector3(r.x, heightAt(r.x, r.z), r.z), r.yaw);
          h.idle(2);
          let top = -Infinity;
          for (let i = 0; i < 90; i++) {
            w.step(forward(r.yaw, i, true), 1 / 60);
            top = Math.max(top, w.player.pos.y - heightAt(r.x, r.z));
          }
          // a little up the foot of a bank, never up the wall / cliff / row / bank itself
          expect(top, `${r.name} at ${scale}x`).toBeLessThan(r.name.startsWith("bank") || r.name.startsWith("gorge") ? 2.6 : r.name.startsWith("rim") ? 1 : 0.3);
          expect(w.player.grounded, `${r.name} at ${scale}x`).toBe(true);
        }
      }
    } finally {
      MOVE.runSpeed = speed;
    }
    h.dispose();
  }, 60000);

  it("on the stair the feet stand on the tread under him (not a step above it) and take each step in two frames, up and down", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    w.setAi(false);
    const walk = FIELD_SOLIDS.find((sd) => sd.kind === "walk")!;
    const z = STAIRS[0]!.z;
    for (const [x0, yaw] of [[-35.5, Math.PI / 2], [-26.9, -Math.PI / 2]] as const) {
      w.player.place(new Vector3(x0, x0 < -30 ? heightAt(x0, z) : walk.y1, z), yaw);
      h.idle(2);
      let on = 0, n = 0;
      for (let i = 0; i < 44; i++) {
        w.step(forward(yaw, i, false), 1 / 60);
        const p = w.player.pos;
        if (p.x < STAIRS[0]!.x - 1.2 || p.x > STAIRS.at(-1)!.x) continue; // on the stair itself
        const under = w.floorAt(p.x, p.z, p.y);
        expect(Math.abs(p.y - under), `frame ${i}`).toBeLessThan(0.36);
        expect(w.player.grounded).toBe(true);
        n++;
        if (Math.abs(p.y - under) < 0.01) on++;
      }
      expect(n).toBeGreaterThan(20);
      expect(on / n).toBeGreaterThan(0.6); // was 1 in 4 going up (the feet held at the next step's height)
    }
    h.dispose();
  }, 60000);

  it("a Quick Run along the foot of the rim cliffs stays on the ground: no one-frame pop, no Quick Run restart", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    w.setAi(false);
    const yaw = Math.atan2(5, -4); // south-east along the north-east rim, the cliff a hand's width off his left
    w.player.place(new Vector3(42.3, heightAt(42.3, 82.2), 82.2), yaw);
    h.idle(2);
    w.drainEvents();
    let rush = 0;
    for (let i = 0; i < 70; i++) {
      const inp = forward(yaw, i, false);
      inp.held.quickRun = true;
      w.step(inp, 1 / 60);
      rush += w.drainEvents().filter((e) => e.type === "rush").length;
      expect(w.player.grounded, `frame ${i}`).toBe(true);
    }
    expect(rush).toBe(1);
    h.dispose();
  }, 30000);

  it("rolling off the wall walk's edge drops him off it, without a hop up first", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    w.setAi(false);
    const walk = FIELD_SOLIDS.find((sd) => sd.kind === "walk")!;
    w.player.place(new Vector3(-26, walk.y1, 34), Math.PI / 2);
    h.idle(2);
    let top = -Infinity;
    for (let i = 0; i < 20; i++) {
      const inp = forward(Math.PI / 2, i, false);
      inp.pressed.rush = inp.held.rush = i === 2;
      w.step(inp, 1 / 60);
      top = Math.max(top, w.player.pos.y);
    }
    expect(top).toBeLessThan(walk.y1 + 0.01);
    expect(w.player.grounded).toBe(false);
    h.dispose();
  }, 30000);

  it("a Jump pressed just before a ledge grab is spent on it: no jump fires after the climb lands", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    w.setAi(false);
    // the playtest repro: wall kicks up the outside of wellspring's north wall, the grab, the climb onto its top
    const cam = 3.3416;
    w.player.place(new Vector3(-24.762, heightAt(-24.762, -7.575), -7.575), cam);
    h.idle(2);
    w.drainEvents();
    const hub = new InputHub([]);
    hub.setScript(new ScriptInput(parseScript([{ at: 0, move: [0, 1] }, ...[0, 13, 26, 39, 52, 65, 78, 91, 97].map((at) => ({ at, tap: ["jump"] })), { at: 112, move: [0, 0] }])));
    const events: Ev[] = [];
    for (let i = 0; i < 170; i++) {
      w.step(hub.sample(cam), 1 / 60);
      for (const e of w.drainEvents()) if (e.type === "jump" || e.type === "ledgeGrab" || e.type === "ledgeClimb" || e.type === "land" || e.type === "wallKick" || e.type === "airJump") events.push({ ...e, at: i });
    }
    const climb = events.find((e) => e.type === "ledgeClimb");
    expect(climb).toBeDefined();
    const landed = events.find((e) => e.type === "land" && e.at > climb!.at);
    expect(landed).toBeDefined();
    expect(events.filter((e) => e.type === "jump" && e.at > climb!.at).map((e) => e.at)).toEqual([]);
    expect(w.player.grounded).toBe(true);
    h.dispose();
  }, 30000);
});
