import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { BLADE } from "../src/combat/movesets";
import { Projectile } from "../src/combat/projectiles";
import { Rng } from "../src/core/rng";
import type { InputFrame } from "../src/input/actions";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { CLIFF, FIELD_SOLIDS, FieldGround, inFootprint } from "../src/sim/ground";
import { LEDGE } from "../src/sim/player";
import {
  designHeight, FIELD_HALF, GRID_STEP, heightAt, MOON_GATE, RIM, rimDistance, RUIN_WALLS, SWORD, TOWER, VALLEY, ZONES,
} from "../src/sim/terrain";
import { castRay } from "../src/sim/wallSense";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

function play(h: H, frames: number, script: unknown[] = [], cameraYaw = 0, tweak?: (i: number, inp: InputFrame, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(cameraYaw);
    tweak?.(i, inp, h.world);
    h.world.step(inp, 1 / 60);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { events };
}
const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);

describe("field map (round 11): the authored terrain", () => {
  it("heightAt is the authored ground at every grid vertex and a plane inside each triangle (what the collider is built from)", () => {
    const rng = new Rng(5);
    for (let k = 0; k < 300; k++) {
      const i = Math.floor(rng.next() * 200), j = Math.floor(rng.next() * 200);
      const x = -FIELD_HALF + i * GRID_STEP, z = -FIELD_HALF + j * GRID_STEP;
      expect(heightAt(x, z)).toBeCloseTo(designHeight(x, z), 4);
      // halfway along a cell's bottom edge = the average of its two corners
      expect(heightAt(x + GRID_STEP / 2, z)).toBeCloseTo((heightAt(x, z) + heightAt(x + GRID_STEP, z)) / 2, 4);
    }
    // deterministic: the same numbers every call
    expect(heightAt(12.34, -56.78)).toBe(heightAt(12.34, -56.78));
  });

  it("has the landmarks' ground: a raised tower plateau, a ridge under the Moon Gate, a dry valley bed, flat courtyard floors", () => {
    expect(heightAt(TOWER.x, TOWER.z)).toBeGreaterThan(4);
    expect(heightAt(MOON_GATE.x, MOON_GATE.z)).toBeGreaterThan(5);
    expect(heightAt(SWORD.x, SWORD.z)).toBeGreaterThan(1.5);
    const [vx, vz] = VALLEY.points[5]!;
    expect(heightAt(vx, vz)).toBeCloseTo(VALLEY.bed, 1);
    expect(heightAt(0, -48.5)).toBeLessThan(VALLEY.bed - 1.5); // the gorge under the broken bridge
    for (const z of ZONES) {
      const c = heightAt(z.x, z.z);
      for (const [u, v] of [[-1, -1], [1, 1], [-1, 1], [1, -1]] as const) {
        const cc = Math.cos(z.yaw), s = Math.sin(z.yaw);
        const lx = u * z.hx, lz = v * z.hz;
        expect(Math.abs(heightAt(z.x + lx * cc + lz * s, z.z - lx * s + lz * cc) - c), z.id).toBeLessThan(0.05);
      }
    }
  });

  it("floorAt agrees with a Havok ray straight down anywhere on the map (terrain and every solid top)", async () => {
    const h = await headlessWorld(1, "field");
    const g = new FieldGround();
    const rng = new Rng(9);
    let solidTops = 0;
    for (let k = 0; k < 400; k++) {
      const a = rng.next() * Math.PI * 2, r = Math.sqrt(rng.next()) * 86;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (rimDistance(x, z) < 0.5) continue;
      const hit = castRay(h.world.scene, new Vector3(x, 60, z), new Vector3(0, -1, 0), 80);
      expect(hit).not.toBeNull();
      // a jamb pilaster, keystone or trunk top is no floor (Solid.noPerch): the ray meets it, the floor API looks past it
      if (g.near(x, z).some((sd) => sd.noPerch && Math.abs(sd.y1 - hit!.point.y) < 0.02 && inFootprint(sd, x, z, 0.01))) continue;
      const f = g.floorAt(x, z, hit!.point.y);
      if (f > g.terrainAt(x, z) + 0.01) solidTops++;
      expect(Math.abs(hit!.point.y - f), `${x.toFixed(2)}, ${z.toFixed(2)}`).toBeLessThan(0.02);
    }
    expect(solidTops).toBeGreaterThan(0); // some of the samples landed on ruins / landmarks
    h.dispose();
  });

  it("the solids' spatial hash answers like a scan of every solid", () => {
    const hashed = new FieldGround();
    const rng = new Rng(3);
    // same solids through the non-default path: a copy of the list builds its own grid
    const copy = new FieldGround([...FIELD_SOLIDS]);
    for (let k = 0; k < 2000; k++) {
      const x = (rng.next() - 0.5) * 190, z = (rng.next() - 0.5) * 190, y = rng.next() * 20 - 2;
      expect(hashed.floorAt(x, z, y)).toBe(copy.floorAt(x, z, y));
      expect(hashed.blocked(x, y, z)).toBe(copy.blocked(x, y, z));
      let brute = false;
      for (const sd of FIELD_SOLIDS) {
        if (sd.seal !== undefined || y < sd.y0 || y > sd.y1) continue;
        const dx = x - sd.x, dz = z - sd.z;
        const lx = dx * sd.c - dz * sd.s, lz = dx * sd.s + dz * sd.c;
        if (Math.abs(lx) <= sd.hx && Math.abs(lz) <= sd.hz) brute = true;
      }
      expect(hashed.blocked(x, y, z)).toBe(brute || y < heightAt(x, z));
    }
  });
});

describe("field map (round 11): the physical edge", () => {
  it("the rim is closed by cliff solids all round, far taller than any jump", () => {
    const cliffs = FIELD_SOLIDS.filter((s) => s.kind === "cliff");
    expect(cliffs).toHaveLength(RIM.length);
    for (const c of cliffs) {
      expect(c.fence).toBe(true);
      expect(c.y1 - c.y0).toBe(CLIFF.height);
    }
    // every point just outside the rim is inside a cliff box (no gap at the corners)
    const g = new FieldGround();
    for (let k = 0; k < 360; k++) {
      const a = (k / 360) * Math.PI * 2;
      let r = 60;
      while (rimDistance(Math.sin(a) * r, Math.cos(a) * r) > -0.3) r += 0.1;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      expect(g.blocked(x, heightAt(x, z) + 1.5, z), `angle ${k}`).toBe(true);
    }
  });

  it("the hero running and jumping at the cliff is stopped at the rim", async () => {
    const h = await headlessWorld(2, "field");
    // east of the tower, running east
    h.world.player.place(new Vector3(74, h.world.groundY(74, 10), 10), Math.PI / 2);
    play(h, 200, [{ at: 0, move: [0, 1] }, ...[30, 44, 90, 104, 150, 164].map((at) => ({ at, tap: ["jump"] }))], Math.PI / 2);
    const p = h.world.player.pos;
    expect(rimDistance(p.x, p.z)).toBeGreaterThan(0.2);
    expect(rimDistance(p.x, p.z)).toBeLessThan(2); // he did reach it
    h.dispose();
  });

  it("an enemy knocked at the cliff stops at it (a wall slam), and a shot ends there", async () => {
    const h = await headlessWorld(3, "field");
    h.world.setAi(false);
    h.world.player.place(new Vector3(0, h.world.groundY(0, 12), 12), 0);
    const [id] = h.world.spawn("imp", 1, { x: 0, z: 80 });
    const e = h.world.enemyById(id!)!;
    e.body.applyHit({ damage: 0, reaction: "knockback", push: { x: 0, y: 6, z: 30 }, dir: { x: 0, y: 0, z: 1 }, stun: 40, style: 0, heavy: true, blocked: false }, h.world.frame);
    const r = play(h, 80);
    expect(rimDistance(e.pos.x, e.pos.z)).toBeGreaterThan(0);
    expect(of(r, "wallSlam").some((s) => s.actor === id && !s.seal)).toBe(true);
    // a level shot north from the ridge ends at the cliff
    const g = new FieldGround();
    const w = { arenaRadius: 97, ownerCenter: () => null, targetCenter: () => null, floorAt: (x: number, z: number, y: number) => g.floorAt(x, z, y), blocked: (x: number, y: number, z: number) => g.blocked(x, y, z) };
    const def = BLADE.projectiles.get("wave")!;
    const start = { x: 10, y: heightAt(10, 82) + 1.5, z: 82 };
    const shot = new Projectile(9, { ...def, ground: false, life: 200 }, 0, "t", 1, start, 0, null);
    for (let i = 0; i < 200 && !shot.done; i++) shot.step(1 / 60, w);
    expect(shot.done).toBe(true);
    expect(rimDistance(shot.pos.x, shot.pos.z)).toBeGreaterThan(-0.6);
    h.dispose();
  });
});

describe("field map (round 11): ledge shimmy", () => {
  /** Hangs the hero on RUIN_WALLS[i]'s face that looks at -normal, `along` m from its centre. Returns the wall's unit axis and normal. */
  async function hangOn(i: number, along: number, seed = 5) {
    const h = await headlessWorld(seed, "field");
    const wall = RUIN_WALLS[i]!;
    const ax = Math.cos(wall.yaw), az = -Math.sin(wall.yaw); // the wall's long axis
    const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw); // its face normal (the hero stands at -n, facing +n)
    const sx = wall.x + ax * along - nx * (wall.thick / 2 + 0.75), sz = wall.z + az * along - nz * (wall.thick / 2 + 0.75);
    h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), wall.yaw);
    const r = play(h, 40, [{ at: 0, tap: ["jump"] }], wall.yaw);
    expect(of(r, "ledgeGrab").length).toBe(1);
    expect(h.world.player.motion).toBe("hang");
    return { h, wall, ax, az, cam: wall.yaw };
  }
  const along = (h: H, wall: (typeof RUIN_WALLS)[number], ax: number, az: number) => (h.world.player.pos.x - wall.x) * ax + (h.world.player.pos.z - wall.z) * az;

  it("the stick along the ledge shimmies both ways at LEDGE.shimmySpeed, holding the hang height and the grip", async () => {
    const { h, wall, ax, az, cam } = await hangOn(4, 0);
    const y0 = h.world.player.pos.y;
    const a0 = along(h, wall, ax, az);
    // stick right (camera looks at the wall: +x of the stick is the hero's right = the wall's +axis... either way, it moves)
    let motions = new Set<string>();
    play(h, 30, [{ at: 0, move: [1, 0] }], cam, (_i, _inp, w) => motions.add(w.player.motion));
    const a1 = along(h, wall, ax, az);
    expect(Math.abs(a1 - a0)).toBeGreaterThan(LEDGE.shimmySpeed * 0.4);
    expect(Math.abs(a1 - a0)).toBeLessThan(LEDGE.shimmySpeed * 0.55);
    expect(motions.has("shimmy")).toBe(true);
    expect(Math.abs(h.world.player.pos.y - y0)).toBeLessThan(0.02);
    expect(h.world.player.shimmy.dir).not.toBe(0);
    // back the other way
    motions = new Set();
    play(h, 30, [{ at: 0, move: [-1, 0] }], cam, (_i, _inp, w) => motions.add(w.player.motion));
    expect(Math.abs(along(h, wall, ax, az) - a0)).toBeLessThan(0.1);
    // let go of the stick: still hanging, still
    play(h, 5, [{ at: 0, move: [0, 0] }], cam);
    expect(h.world.player.motion).toBe("hang");
    expect(h.world.player.shimmy.dir).toBe(0);
    h.dispose();
  });

  it("stops at the ledge's end (the wall's corner), still hanging; Jump then climbs up from there", async () => {
    const { h, wall, ax, az, cam } = await hangOn(4, 1.5);
    const half = wall.length / 2;
    // shimmy toward whichever end the stick sends him for 4 s: longer than the wall
    play(h, 240, [{ at: 0, move: [1, 0] }], cam);
    const a = along(h, wall, ax, az);
    expect(Math.abs(a)).toBeLessThan(half);
    expect(Math.abs(a)).toBeGreaterThan(half - 0.6); // he got to the end
    expect(h.world.player.motion).toBe("hang");
    const top = FIELD_SOLIDS.find((sd) => sd.kind === "wall" && Math.abs(sd.x - wall.x) < 0.01 && Math.abs(sd.z - wall.z) < 0.01)!.y1;
    const r = play(h, LEDGE.climbFrames + 10, [{ at: 0, tap: ["jump"] }], cam);
    expect(of(r, "ledgeClimb")).toHaveLength(1);
    expect(h.world.player.grounded).toBe(true);
    expect(Math.abs(h.world.player.pos.y - top)).toBeLessThan(0.05);
    h.dispose();
  });

  it("cannot shimmy into a wall standing across the ledge (the rampart's return wall runs into the rampart)", async () => {
    // RUIN_WALLS[6] (x -34.2..-26.2 at z 42.1, 3.6 m) meets the taller rampart (RUIN_WALLS[5] at x -26) at its east end
    const { h, wall, ax, az, cam } = await hangOn(6, 1);
    const rampart = RUIN_WALLS[5]!;
    let minGap = Infinity;
    // try both stick directions for 3 s each: one of them runs him into the rampart
    for (const sx of [1, -1]) {
      play(h, 180, [{ at: 0, move: [sx, 0] }], cam, (_i, _inp, w) => {
        minGap = Math.min(minGap, Math.abs(w.player.pos.x - rampart.x) - rampart.thick / 2);
      });
    }
    expect(minGap).toBeGreaterThan(h.world.player.radius - 0.05); // never into the rampart's face
    expect(minGap).toBeLessThan(0.8); // but he did shimmy up to it
    play(h, 3, [{ at: 0, move: [0, 0] }], cam);
    expect(h.world.player.motion).toBe("hang"); // still holding on
    expect(Math.abs(along(h, wall, ax, az))).toBeLessThan(wall.length / 2);
    h.dispose();
  });
});
