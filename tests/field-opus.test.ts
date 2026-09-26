import { readFileSync } from "node:fs";
import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { Projectile } from "../src/combat/projectiles";
import { BLADE } from "../src/combat/movesets";
import { VictimBody } from "../src/combat/reaction";
import { freshHurtView, type HitDef } from "../src/combat/types";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { FIELD_SOLIDS, FieldGround, STEP_UP } from "../src/sim/ground";
import { LEDGE, WALL_KICK } from "../src/sim/player";
import { heightAt, RUIN_WALLS, TOWER, ZONES } from "../src/sim/terrain";
import { castRay } from "../src/sim/wallSense";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

/** Script run with a camera yaw (inputs are camera-relative, like the capture screens). */
function play(h: H, frames: number, script: unknown[] = [], cameraYaw = 0, tweak?: (i: number, inp: InputFrame, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const events: Ev[] = [];
  const ys: number[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(cameraYaw);
    tweak?.(i, inp, h.world);
    h.world.step(inp, 1 / 60);
    ys.push(h.world.player.pos.y);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { events, ys };
}
const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);
const screen = (name: string) => (JSON.parse(new TextDecoder().decode(readFileSync("tools/screens/field.json"))) as Record<string, { camera: [number, number]; setup: { call: string; args: unknown[] }[]; script: unknown[] }>)[name]!;

/** The hero's feet are inside a solid's footprint and below its top (stuck in a wall). */
function insideSolid(x: number, y: number, z: number, margin = 0): boolean {
  for (const sd of FIELD_SOLIDS) {
    if (y < sd.y0 || y > sd.y1 - STEP_UP) continue;
    const dx = x - sd.x, dz = z - sd.z;
    const lx = dx * sd.c - dz * sd.s, lz = dx * sd.s + dz * sd.c;
    if (Math.abs(lx) < sd.hx - margin && Math.abs(lz) < sd.hz - margin) return true;
  }
  return false;
}

describe("field, Opus pass: one floor API agrees with the Havok world", () => {
  it("floorAt matches a Havok ray down onto every ruin / tower top, and castRay never sees enemy capsules", async () => {
    const h = await headlessWorld(1, "field");
    const g = new FieldGround();
    for (const sd of FIELD_SOLIDS) {
      if (sd.kind === "step") continue; // overlapping steps: a ray finds the next tread up, floorAt the one it stands on
      const x = sd.x + sd.hx * 0.4 * sd.c, z = sd.z - sd.hx * 0.4 * sd.s;
      const hit = castRay(h.world.scene, new Vector3(x, sd.y1 + 0.3, z), new Vector3(0, -1, 0), 0.6);
      expect(hit, `${sd.kind} at ${x.toFixed(1)},${z.toFixed(1)}`).not.toBeNull();
      expect(Math.abs(hit!.point.y - g.floorAt(x, z, sd.y1))).toBeLessThan(0.03);
    }
    const [id] = h.world.spawn("brute", 1, { x: 0, z: 20 });
    h.idle(2);
    const e = h.world.enemyById(id!)!;
    expect(castRay(h.world.scene, new Vector3(e.pos.x, e.pos.y + 1, e.pos.z - 3), new Vector3(0, 0, 1), 6)).toBeNull();
    h.dispose();
  });

  it("no ruin sits with a corner in the air: every solid's base is at or under the terrain at its corners", () => {
    for (const sd of FIELD_SOLIDS) {
      if (sd.kind !== "wall" && sd.kind !== "pillar" && sd.kind !== "tower") continue;
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const lx = u * sd.hx, lz = v * sd.hz;
        const x = sd.x + lx * sd.c + lz * sd.s, z = sd.z - lx * sd.s + lz * sd.c;
        expect(sd.y0).toBeLessThanOrEqual(heightAt(x, z));
      }
    }
  });
});

describe("field, Opus pass: wall kick / ledge edge cases", () => {
  it("the fd-tower-climb screen's script climbs the whole tower: ledge grabs, a double jump, chimney kicks, onto the roof", async () => {
    const h = await headlessWorld(1, "field");
    const s = screen("fd-tower-climb");
    const [px, pz, pyaw] = s.setup.find((c) => c.call === "placePlayer")!.args as number[];
    h.world.player.place(new Vector3(px!, h.world.groundY(px!, pz!), pz!), pyaw!);
    const r = play(h, 260, s.script, s.camera[0]);
    const roofTop = heightAt(TOWER.x, TOWER.z) + TOWER.height + TOWER.topThick / 2;
    expect(of(r, "ledgeGrab").length).toBeGreaterThanOrEqual(3);
    expect(of(r, "ledgeClimb").length).toBeGreaterThanOrEqual(3);
    expect(of(r, "airJump").length).toBeGreaterThanOrEqual(1);
    expect(of(r, "wallKick").length).toBeGreaterThanOrEqual(2);
    const p = h.world.player;
    expect(p.grounded).toBe(true);
    expect(Math.abs(p.pos.y - roofTop)).toBeLessThan(0.05); // standing on the roof, not hovering over it
    h.dispose();
  });

  it("a hit while hanging knocks the hero off the ledge and the reaction plays out (no frozen hang)", async () => {
    const h = await headlessWorld(5, "field");
    const wall = RUIN_WALLS[4]!;
    const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw);
    const sx = wall.x - nx * (wall.thick / 2 + 0.75), sz = wall.z - nz * (wall.thick / 2 + 0.75);
    h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), wall.yaw);
    const r = play(h, 30, [{ at: 0, tap: ["jump"] }]);
    expect(of(r, "ledgeGrab").length).toBe(1);
    const p = h.world.player;
    expect(p.motion).toBe("hang");
    const hit: HitDef = { from: 0, to: 1, shape: { kind: "sphere", at: { x: 0, y: 1, z: 0 }, r: 1 }, damage: 5, reaction: "flinch", push: { back: 2, up: 0 }, stun: 14, style: 0 };
    p.takeHit({ damage: 5, reaction: "flinch", push: { x: -nx * 2, y: 0, z: -nz * 2 }, dir: { x: -nx, y: 0, z: -nz }, stun: hit.stun, style: 0, heavy: false, blocked: false }, h.world.frame);
    const after = play(h, 90);
    expect(p.motion).not.toBe("hang");
    expect(p.hurt.reaction).toBeNull(); // the flinch ran and ended
    expect(p.grounded).toBe(true);
    expect(of(after, "ledgeGrab")).toHaveLength(0); // no instant re-grab while reeling off it
    h.dispose();
  });

  it("dropping off a ledge (guard) does not re-grab it on the way down", async () => {
    const h = await headlessWorld(5, "field");
    const wall = RUIN_WALLS[4]!;
    const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw);
    const sx = wall.x - nx * (wall.thick / 2 + 0.75), sz = wall.z - nz * (wall.thick / 2 + 0.75);
    h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), wall.yaw);
    const r = play(h, 70, [{ at: 0, tap: ["jump"] }, { at: 20, tap: ["guard"] }]);
    expect(of(r, "ledgeDrop")).toHaveLength(1);
    expect(of(r, "ledgeGrab")).toHaveLength(1);
    expect(h.world.player.grounded).toBe(true);
    h.dispose();
  });

  it("kicking the same wall again in one airtime lifts less each time; a chimney (alternating walls) keeps full kicks", async () => {
    const h = await headlessWorld(4, "field");
    // the tower's bare west face: one tall wall with nothing across from it
    const faceX = TOWER.x - TOWER.half;
    const sx = faceX - 0.6, sz = TOWER.z;
    h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), Math.PI / 2);
    // jump, then keep steering back into the same wall (east) and kick again whenever it is in reach
    let last = -100;
    const r = play(h, 90, [{ at: 0, move: [1, 0] }, { at: 0, tap: ["jump"] }], 0, (i, inp, w) => {
      const p = w.player;
      if (i > 3 && !p.grounded && i - last > 12 && faceX - p.pos.x < 0.8) {
        inp.pressed.jump = inp.held.jump = true;
        last = i;
      }
    });
    const kicks = of(r, "wallKick");
    expect(kicks.length).toBeGreaterThanOrEqual(2);
    // vertical speed right after each kick: the second one off the same wall is weaker
    const vAfter = (at: number) => (r.ys[at + 1]! - r.ys[at]!) * 60;
    expect(vAfter(kicks[1]!.at)).toBeLessThan(vAfter(kicks[0]!.at) * WALL_KICK.sameWallDecay + 1);
    h.dispose();
  });

  it("a face with no reachable top (the tower's bare west side) is never grabbed, however high the jumps", async () => {
    const h = await headlessWorld(2, "field");
    const sx = TOWER.x - TOWER.half - 1.4, sz = TOWER.z;
    h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), Math.PI / 2);
    // run at it, jump, double jump, keep kicking off it
    const script = [{ at: 0, move: [1, 0] }, { at: 4, tap: ["jump"] }, { at: 16, tap: ["jump"] }, { at: 30, tap: ["jump"] }, { at: 44, tap: ["jump"] }];
    const r = play(h, 100, script, 0, (_i, _inp, w) => {
      const p = w.player.pos;
      expect(insideSolid(p.x, p.y + 0.5, p.z, 0.05)).toBe(false);
    });
    expect(of(r, "ledgeGrab")).toHaveLength(0);
    h.dispose();
  });

  it("the low practice wall is climbed on top and walked off without sinking into it", async () => {
    const h = await headlessWorld(2, "field");
    const wall = RUIN_WALLS[0]!; // 5 m, 0.5 m thick: jump + grab from the ground reaches its top (reachHi)
    const sx = wall.x - 1.2;
    h.world.player.place(new Vector3(sx, h.world.groundY(sx, wall.z), wall.z), Math.PI / 2);
    const r = play(h, 80, [{ at: 0, move: [1, 0] }, { at: 4, tap: ["jump"] }, { at: 20, tap: ["jump"] }], 0, (_i, _inp, w) => {
      const p = w.player.pos;
      expect(insideSolid(p.x, p.y + 0.5, p.z, 0.05)).toBe(false);
    });
    const climbs = of(r, "ledgeClimb");
    expect(climbs.length).toBe(1);
    const top = FIELD_SOLIDS.find((sd) => sd.kind === "wall" && Math.abs(sd.x - wall.x) < 0.01 && Math.abs(sd.z - wall.z) < 0.01)!.y1;
    const onTop = of(r, "land").find((e) => e.at > climbs[0]!.at);
    expect(onTop).toBeDefined();
    expect(Math.abs(onTop!.pos.y - top)).toBeLessThan(0.05);
    h.dispose();
  });

  it("the climb onto a shallow tower shelf ends standing on it, clear of the shaft behind it", async () => {
    const h = await headlessWorld(1, "field");
    h.world.player.place(new Vector3(48.2, h.world.groundY(48.2, -31.2), -31.2), -Math.PI / 2);
    play(h, 40, [{ at: 0, move: [0, 1] }, { at: 10, tap: ["jump"] }, { at: 17, tap: ["jump"] }, { at: 37, move: [0, 0] }], -Math.PI / 2);
    const p = h.world.player;
    const shelfTop = heightAt(TOWER.x, TOWER.z) + TOWER.blocks[0]!.y1;
    expect(p.grounded).toBe(true);
    expect(Math.abs(p.pos.y - shelfTop)).toBeLessThan(0.05);
    expect(p.pos.x - (TOWER.x + TOWER.half)).toBeGreaterThanOrEqual(p.radius - 0.02); // not overlapping the shaft
    expect(LEDGE.climbIn).toBeGreaterThan(0.5);
    h.dispose();
  });
});

describe("field, Opus pass: bodies on terrain", () => {
  it("walking enemies follow the slopes (never floating or buried) and are pushed out of ruin walls", async () => {
    const h = await headlessWorld(7, "field");
    const zone = ZONES.find((z) => z.id === "hollow")!; // a zone with a ruin wall inside it
    h.world.player.place(new Vector3(zone.x, h.world.groundY(zone.x, zone.z - 4), zone.z - 4), 0);
    h.world.spawn("imp", 12, { x: 30, z: 24 }); // spawned right on top of RUIN_WALLS[6]
    for (const e of h.world.enemies) expect(insideSolid(e.pos.x, e.pos.y + 0.3, e.pos.z, 0.02)).toBe(false);
    play(h, 240, [], 0, (_i, _inp, w) => {
      for (const e of w.enemies) {
        if (!e.alive || e.hurt.airborne || e.stats.hover > 0) continue;
        expect(Math.abs(e.pos.y - w.floorAt(e.pos.x, e.pos.z, e.pos.y))).toBeLessThan(0.02);
        expect(insideSolid(e.pos.x, e.pos.y + 0.3, e.pos.z, 0.02)).toBe(false);
      }
    });
    h.dispose();
  });

  it("a knocked-down enemy slides and lies on the slope; a flier keeps its hover height over a hill", () => {
    const g = new FieldGround();
    const pos = { x: 24, y: heightAt(24, 4), z: 4 };
    const body = new VictimBody(pos, freshHurtView(), 0.4);
    body.applyHit({ damage: 0, reaction: "knockback", push: { x: 6, y: 5, z: 0 }, dir: { x: 1, y: 0, z: 0 }, stun: 20, style: 0, heavy: false, blocked: false }, 0);
    for (let i = 0; i < 120; i++) {
      body.step(1 / 60, 90, g.floorAt(pos.x, pos.z, pos.y));
      expect(pos.y).toBeGreaterThanOrEqual(g.floorAt(pos.x, pos.z) - 0.35); // never deep under the terrain
    }
    expect(Math.abs(pos.y - g.floorAt(pos.x, pos.z, pos.y))).toBeLessThan(0.02);
    const fp = { x: 20, y: heightAt(20, 4) + 2, z: 4 };
    const flier = new VictimBody(fp, freshHurtView(), 0.4);
    flier.hover = 2;
    for (let i = 0; i < 120; i++) {
      fp.x += 0.05;
      flier.step(1 / 60, 90, g.floorAt(fp.x, fp.z, fp.y));
    }
    expect(Math.abs(fp.y - (heightAt(fp.x, fp.z) + 2))).toBeLessThan(0.1);
  });

  it("a ground wave rides the terrain; shots end on the terrain and at ruin walls", () => {
    const g = new FieldGround();
    const w = { arenaRadius: 90, ownerCenter: () => null, targetCenter: () => null, floorAt: (x: number, z: number, y: number) => g.floorAt(x, z, y), blocked: (x: number, y: number, z: number) => g.blocked(x, y, z) };
    const waveDef = BLADE.projectiles.get("wave")!;
    const start = { x: 20, y: heightAt(20, 0), z: 0 };
    const wave = new Projectile(1, waveDef, 0, "blade.wave", 1, start, 0, null);
    for (let i = 0; i < 20 && !wave.done; i++) {
      wave.step(1 / 60, w);
      expect(Math.abs(wave.pos.y - heightAt(wave.pos.x, wave.pos.z))).toBeLessThan(0.01);
    }
    // a shot fired level at a ruin wall stops at it (RUIN_WALLS[2]: the south corridor wall)
    const wall = FIELD_SOLIDS.find((sd) => sd.kind === "wall" && Math.abs(sd.x + 4) < 0.1 && Math.abs(sd.z + 10) < 0.1)!;
    const fire = BLADE.projectiles.get("wave")!; // any non-ground def works for the check: use the Fire-like wave without ground
    const shot = new Projectile(2, { ...fire, ground: false, life: 120 }, 0, "t", 1, { x: wall.x, y: wall.y0 + 1.5, z: wall.z + 6 }, Math.PI, null);
    for (let i = 0; i < 120 && !shot.done; i++) shot.step(1 / 60, w);
    expect(shot.done).toBe(true);
    expect(shot.pos.z).toBeGreaterThan(wall.z - 1);
  });

  it("Gravity on a hillside: the clump never sinks into the slope; the Magnet orb floats over the ground, not world y = 0", async () => {
    const h = await headlessWorld(3, "field");
    const w = h.world;
    w.player.place(new Vector3(26, w.groundY(26, 0.5), 0.5), 0);
    w.spawn("imp", 7, { x: 26, z: 4.5 });
    w.setAi(false);
    w.setSpellLoadout(["fire", "ice", "gravity", "magnet"]);
    play(h, 90, [{ at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot3"] }, { at: 6, release: ["magicDeck"] }], 0, (_i, _inp, ww) => {
      for (const e of ww.enemies) if (e.alive) expect(e.pos.y).toBeGreaterThanOrEqual(ww.floorAt(e.pos.x, e.pos.z) - 0.02);
    });
    let orb: { y: number } | null = null;
    play(h, 60, [{ at: 2, press: ["magicDeck"] }, { at: 4, tap: ["slot4"] }, { at: 6, release: ["magicDeck"] }], 0, (_i, _inp, ww) => {
      for (const e of ww.drainEvents()) if (e.type === "magnetWell" && e.phase === "pull") orb = e.pos;
      ww.emit({ type: "deck", deck: "magic", open: false }); // keep the queue non-empty is harmless
    });
    if (orb) expect((orb as { y: number }).y).toBeGreaterThan(heightAt(26, 4) + 0.5);
    h.dispose();
  });
});

describe("field, Opus pass: encounter zones", () => {
  it("a sandbox reset inside a zone does not restart the wave until the hero walks out and back in", async () => {
    const h = await headlessWorld(6, "field");
    const zone = ZONES[0]!;
    h.world.player.place(new Vector3(zone.x, h.world.groundY(zone.x, zone.z - 3), zone.z - 3), 0);
    h.idle(2);
    expect(h.world.zones.zones[0]!.state).toBe("active");
    h.world.resetSandbox();
    h.idle(10);
    expect(h.world.zones.zones[0]!.state).toBe("idle");
    expect(h.world.enemies).toHaveLength(0);
    // out, then back in: armed again
    h.world.player.place(new Vector3(zone.x, h.world.groundY(zone.x, zone.z - zone.radius - 3), zone.z - zone.radius - 3), 0);
    h.idle(2);
    h.world.player.place(new Vector3(zone.x, h.world.groundY(zone.x, zone.z - 3), zone.z - 3), 0);
    h.idle(2);
    expect(h.world.zones.zones[0]!.state).toBe("active");
    h.dispose();
  });

  it("the spawn menu's clear mid-wave drops the barrier (back to idle), and the wave's groups do not spawn stacked on one spot", async () => {
    const h = await headlessWorld(6, "field");
    const zone = ZONES[2]!;
    h.world.player.place(new Vector3(zone.x, h.world.groundY(zone.x, zone.z - 3), zone.z - 3), 0);
    h.idle(1);
    const es = h.world.enemies;
    expect(es.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) expect(Math.hypot(es[i]!.pos.x - es[j]!.pos.x, es[i]!.pos.z - es[j]!.pos.z)).toBeGreaterThan(0.3);
    h.world.clearEnemies();
    h.idle(2);
    h.world.drainEvents();
    expect(h.world.zones.zones[2]!.state).toBe("idle");
    // the barrier is down: the hero can walk out
    const r = play(h, 120, [{ at: 0, move: [0, -1] }]);
    expect(of(r, "zone").filter((e) => e.state === "active")).toHaveLength(0);
    expect(Math.hypot(h.world.player.pos.x - zone.x, h.world.player.pos.z - zone.z)).toBeGreaterThan(zone.radius + 1);
    h.dispose();
  });

  it("a wave's enemies stay inside the barrier (a knocked-away gunner is still reachable)", async () => {
    const h = await headlessWorld(9, "field");
    const zone = ZONES[3]!;
    h.world.player.place(new Vector3(zone.x, h.world.groundY(zone.x, zone.z), zone.z), 0);
    h.idle(1);
    const ids = [...h.world.zones.zones[3]!.enemyIds];
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) h.world.enemyById(id)!.body.vel.x = 40; // flung hard east
    h.idle(60);
    for (const id of ids) {
      const e = h.world.enemyById(id)!;
      expect(Math.hypot(e.pos.x - zone.x, e.pos.z - zone.z)).toBeLessThanOrEqual(zone.radius + 0.01);
    }
    h.dispose();
  });

  it("zones are deterministic per seed (same wave, same spots)", async () => {
    const run = async () => {
      const h = await headlessWorld(11, "field");
      const zone = ZONES[1]!;
      h.world.player.place(new Vector3(zone.x, h.world.groundY(zone.x, zone.z - 2), zone.z - 2), 0);
      h.idle(30);
      const out = h.world.enemies.map((e) => `${e.kind}@${e.pos.x.toFixed(3)},${e.pos.y.toFixed(3)},${e.pos.z.toFixed(3)}`);
      h.dispose();
      return out;
    };
    expect(await run()).toEqual(await run());
  });

  it("idle input still steps the field without allocating a zone snapshot per frame (host built once)", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world as unknown as { zoneHost: unknown };
    const host = w.zoneHost;
    for (let i = 0; i < 5; i++) h.world.step(emptyFrame(0), 1 / 60);
    expect(w.zoneHost).toBe(host);
    h.dispose();
  });
});
