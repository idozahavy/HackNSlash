import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { COMMAND_HEIGHT } from "../src/combat/reactions";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import { DODGE, LEDGE } from "../src/sim/player";
import { RUIN_WALLS, ZONES, zoneWorld, COURT } from "../src/sim/terrain";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * When E (the reaction command) may fire (project review): never from a ledge, never across a height the warp would
 * teleport him over, and a warp out of a dodge roll ends the roll. Also the per-step upkeep of a hanging hero
 * (MP refill, the open deck). Each test was red before its fix.
 */

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

function play(h: H, frames: number, tweak: (i: number, inp: InputFrame) => void = () => undefined): Ev[] {
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = emptyFrame(0);
    tweak(i, inp);
    h.world.step(inp, 1 / 60);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return events;
}
const pressE = (inp: InputFrame) => (inp.pressed.reaction = inp.held.reaction = true);

/** The hero hanging from the field's low wall (RUIN_WALLS[4]), AI off, a finishable imp on the floor beside him. */
async function hangingByWeakImp() {
  const h = await headlessWorld(5, "field");
  const w = h.world, wall = RUIN_WALLS[4]!;
  w.setAi(false);
  const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw);
  const off = wall.thick / 2 + 0.75;
  w.player.place(new Vector3(wall.x - nx * off, w.groundY(wall.x - nx * off, wall.z - nz * off), wall.z - nz * off), wall.yaw);
  play(h, 2);
  play(h, 40, (i, inp) => {
    if (i === 0) inp.pressed.jump = inp.held.jump = true;
  });
  expect(w.player.motion).toBe("hang");
  const [id] = w.spawn("imp", 1, { x: wall.x - nx * 2.6, z: wall.z - nz * 2.6 });
  const imp = w.enemyById(id!)!;
  imp.hp = 1;
  return { h, w, imp };
}

describe("reaction commands on a ledge", () => {
  it("hanging: no prompt, and E does nothing", async () => {
    const { h, w, imp } = await hangingByWeakImp();
    play(h, 1);
    expect(w.reaction.command).toBeNull();
    const at = w.player.pos.clone();
    const ev = play(h, 40, (i, inp) => { if (i === 0) pressE(inp); });
    expect(ev.filter((e) => e.type === "reactionUsed")).toEqual([]);
    expect(w.player.motion).toBe("hang");
    expect(w.player.fighter.move).toBeNull();
    expect(w.player.pos.subtract(at).length()).toBeLessThan(1e-6);
    expect(imp.alive).toBe(true);
    h.dispose();
  });

  it("climbing: no prompt, E does nothing, and the prompt is back once he stands", async () => {
    const { h, w } = await hangingByWeakImp();
    const ev = play(h, LEDGE.climbFrames - 2, (i, inp) => {
      if (i === 0) inp.pressed.jump = inp.held.jump = true;
      if (i === 6) pressE(inp);
      if (i > 0) expect(w.reaction.command).toBeNull();
    });
    expect(ev.some((e) => e.type === "ledgeClimb")).toBe(true);
    expect(ev.filter((e) => e.type === "reactionUsed")).toEqual([]);
    play(h, 6);
    expect(w.player.grounded).toBe(true);
    expect(w.reaction.command).toBe("finisher");
    h.dispose();
  });
});

describe("a hero on a ledge keeps his per-step upkeep", () => {
  it("MP refills while hanging, and letting go of the items deck closes it", async () => {
    const { h, w } = await hangingByWeakImp();
    const p = w.player;
    // an empty bar refills by time alone: compare with the same frames standing
    p.mp.value = 0;
    play(h, 60);
    const hung = p.mp.value;
    expect(p.motion).toBe("hang");
    p.place(new Vector3(20, w.groundY(20, 15), 15), 0);
    p.mp.value = 0;
    play(h, 60);
    expect(p.mp.value).toBeGreaterThan(0);
    expect(hung).toBeCloseTo(p.mp.value, 6);
    h.dispose();
  });

  it("the deck opens and closes with its key on a ledge, and nothing is cast or used there", async () => {
    const { h, w } = await hangingByWeakImp();
    const p = w.player;
    const ev = play(h, 30, (i, inp) => {
      if (i < 10) inp.held.itemDeck = true;
      if (i === 4) inp.pressed.slot1 = inp.held.slot1 = true;
      if (i === 14) inp.pressed.slot1 = inp.held.slot1 = true; // a spell
    });
    expect(ev.filter((e) => e.type === "deck")).toMatchObject([{ deck: "items", open: true, at: 0 }, { open: false, at: 10 }]);
    expect(p.motion).toBe("hang");
    expect(p.fighter.move).toBeNull();
    expect(ev.filter((e) => e.type === "spell" || e.type === "item" || e.type === "moveStart")).toEqual([]);
    h.dispose();
  });
});

describe("a reaction out of a dodge roll", () => {
  it("ends the roll: he stays beside the target he warped to and strikes it there", async () => {
    const h = await headlessWorld(1);
    const w = h.world;
    for (const t of w.targets) t.kill(1e9);
    w.setAi(false);
    w.player.place(new Vector3(0, 0, -4), 0);
    const [id] = w.spawn("imp", 1, { x: 0, z: -1 });
    const imp = w.enemyById(id!)!;
    imp.hp = 1;
    play(h, 2);
    expect(w.reaction).toMatchObject({ command: "finisher", target: id });
    let far = 0;
    const ev = play(h, 60, (i, inp) => {
      if (i === 0) {
        inp.pressed.rush = inp.held.rush = true;
        inp.moveX = 1;
      }
      if (i === 3) {
        expect(w.player.dodge.active).toBe(true);
        pressE(inp);
      }
      if (i > 3 && imp.alive) far = Math.max(far, Math.hypot(w.player.pos.x - imp.pos.x, w.player.pos.z - imp.pos.z));
      if (i > 3) expect(w.player.dodge.active).toBe(false);
    });
    expect(ev.filter((e) => e.type === "reactionUsed")).toHaveLength(1);
    expect(ev.some((e) => e.type === "death" && e.actor === id)).toBe(true);
    expect(far).toBeLessThan(imp.radius + w.player.radius + 0.7); // the warp's stand-off
    expect(DODGE.frames).toBeGreaterThan(4); // the press really was inside the roll
    h.dispose();
  });
});

describe("the warp commands' height limit", () => {
  it("on a courtyard's wall top a weak imp at its foot gives no prompt, and E leaves him up there", async () => {
    const h = await headlessWorld(12, "field");
    const w = h.world;
    w.setAi(false);
    const zone = ZONES.find((z) => z.id === "hollow")!;
    const top = zoneWorld(zone, 0, zone.hz + COURT.thick / 2, { x: 0, z: 0 });
    const y = w.floorAt(top.x, top.z, 30);
    const foot = zoneWorld(zone, 0, zone.hz + COURT.thick + 1.2, { x: 0, z: 0 });
    w.player.place(new Vector3(top.x, y, top.z), 0);
    const [id] = w.spawn("imp", 1, foot);
    const imp = w.enemyById(id!)!;
    imp.hp = 1;
    expect(y - imp.pos.y).toBeGreaterThan(8);
    play(h, 3);
    expect(w.player.pos.y).toBeGreaterThan(y - 0.1);
    expect(w.reaction.command).toBeNull();
    play(h, 30, (i, inp) => { if (i === 0) pressE(inp); });
    expect(w.player.pos.y).toBeGreaterThan(y - 0.1);
    expect(imp.alive).toBe(true);
    h.dispose();
  });

  it("Wisp Snare has the same height limit: none for a wisp hovering 7 m below him, but beside him", async () => {
    const h = await headlessWorld(12, "field");
    const w = h.world;
    w.setAi(false);
    const zone = ZONES.find((z) => z.id === "hollow")!;
    const at = (d: number) => zoneWorld(zone, 0, zone.hz + COURT.thick / 2 + d, { x: 0, z: 0 });
    const top = at(0), foot = at(2.5);
    const [id] = w.spawn("wisp", 1, foot);
    const wisp = w.enemyById(id!)!;
    w.player.place(new Vector3(top.x, w.floorAt(top.x, top.z, 30), top.z), 0);
    play(h, 3);
    expect(w.player.pos.y - wisp.pos.y).toBeGreaterThan(COMMAND_HEIGHT);
    expect(w.reaction.command).toBeNull();
    const by = at(6);
    w.player.place(new Vector3(by.x, w.groundY(by.x, by.z), by.z), 0);
    play(h, 3);
    expect(w.reaction.command).toBe("snare");
    h.dispose();
  });

  it("the other way round: an enemy up on a 5 m ruin wall gives no prompt to the hero at its foot", async () => {
    const h = await headlessWorld(12, "field");
    const w = h.world, wall = RUIN_WALLS[12]!;
    w.setAi(false);
    const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw), off = wall.thick / 2 + 0.9;
    w.player.place(new Vector3(wall.x + nx * off, w.groundY(wall.x + nx * off, wall.z + nz * off), wall.z + nz * off), 0);
    const [id] = w.spawn("imp", 1, { x: wall.x + nx * 3, z: wall.z + nz * 3 });
    const imp = w.enemyById(id!)!;
    imp.hp = 1;
    play(h, 2);
    expect(w.reaction.command).toBe("finisher"); // beside him
    imp.pos.set(wall.x, w.floorAt(wall.x, wall.z, 30), wall.z);
    play(h, 3);
    expect(imp.pos.y - w.player.pos.y).toBeGreaterThan(COMMAND_HEIGHT);
    expect(imp.hurt.airborne).toBe(false);
    expect(w.reaction.command).toBeNull();
    h.dispose();
  });

  it("an enemy launched as high as the launchers send it still gets the Finisher, from the ground and from an air jump", async () => {
    const h = await headlessWorld(1);
    const w = h.world;
    for (const t of w.targets) t.kill(1e9);
    w.setAi(false);
    const put = (heroY: number, impY: number) => {
      w.player.place(new Vector3(0, heroY, 0), 0);
      const [id] = w.spawn("imp", 1, { x: 0, z: 2 });
      const imp = w.enemyById(id!)!;
      imp.hp = 1;
      imp.pos.y = imp.prevPos.y = impY;
      imp.hurt.airborne = impY > 0;
      play(h, 1);
      const got = w.reaction.command;
      w.clearEnemies();
      return got;
    };
    expect(put(0, 7)).toBe("finisher"); // the sky toss's apex
    expect(put(4.5, 7)).toBe("finisher");
    expect(put(4.5, 0)).toBe("finisher"); // the double jump's top over a standing one
    expect(put(COMMAND_HEIGHT + 1, 0)).toBeNull();
    h.dispose();
  });
});
