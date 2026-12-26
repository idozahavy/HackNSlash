import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { BURST_MOVE } from "../src/combat/burst";
import { GUN_ORDER } from "../src/combat/guns";
import { BLADE, GAUNTLETS, MELEE } from "../src/combat/movesets";
import type { MoveDef } from "../src/combat/types";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import type { Enemy } from "../src/sim/enemies";
import { COURT, insideZone, ZONES, zoneWorld } from "../src/sim/terrain";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * A sealed courtyard's walls work both ways (review of "climbing out leaves the wave running"): the enemies he left in
 * there cannot attack him, so nothing he does from outside may hurt or move them either (Thunder beat both parts of a
 * wave through the wall for free). Every way he has to hurt or move an enemy, from right outside the wall, against the
 * same distances with no wall between them. On the wall top he reaches both sides.
 */
type H = Awaited<ReturnType<typeof headlessWorld>>;
const ZI = ZONES.findIndex((z) => z.id === "hollow");
const ZONE = ZONES[ZI]!;
const NORTH = ZONE.yaw, SOUTH = ZONE.yaw + Math.PI;
const FULL = 1e6;

function step(h: H, frames: number, yaw: number, tweak: (i: number, inp: InputFrame) => void = () => undefined): void {
  for (let i = 0; i < frames; i++) {
    const inp = emptyFrame(yaw);
    tweak(i, inp);
    h.world.step(inp, 1 / 60);
    h.world.drainEvents();
  }
}
/** The hero at zone-local z `lz` (x 0), `up` m over the ground, or on the wall top there. */
function putHero(h: H, lz: number, yaw: number, up: number | "top" = 0): void {
  const p = zoneWorld(ZONE, 0, lz, { x: 0, z: 0 });
  h.world.player.place(new Vector3(p.x, up === "top" ? h.world.floorAt(p.x, p.z, 20) : h.world.groundY(p.x, p.z) + up, p.z), yaw);
}
function putFoe(h: H, e: Enemy, lx: number, lz: number): void {
  const p = zoneWorld(ZONE, lx, lz, { x: 0, z: 0 });
  e.body.reset();
  e.hp = e.hpMax = FULL;
  e.pos.set(p.x, h.world.groundY(p.x, p.z) + e.stats.hover, p.z);
  e.prevPos.copyFrom(e.pos);
}
/** The hollow's sealed wave, AI off. */
async function wave() {
  const h = await headlessWorld(7, "field");
  const w = h.world;
  w.setAi(false);
  putHero(h, 0, 0);
  step(h, 60, 0);
  const zone = w.zones.zones[ZI]!;
  expect(zone.sealed).toBe(true);
  const foes = zone.enemyIds.map((id) => w.enemyById(id)!);
  return { h, w, zone, foes };
}

interface Attack {
  name: string;
  frames: number;
  up?: number;
  start?: (h: H) => void;
  input?: (i: number, inp: InputFrame) => void;
}
const press = (a: "slot1" | "shoot") => (i: number, inp: InputFrame) => { if (i === 1) inp.pressed[a] = inp.held[a] = true; };
/** Every move of the four weapons that can hit or fires something, forced as it is (grips need a victim in hand). */
const MOVES: Attack[] = MELEE.flatMap((set) => [...set.moves.values()]
  .filter((m: MoveDef) => !m.holds)
  .map((m) => ({ name: m.id, frames: Math.min(260, m.frames + 130), up: m.air ? 1.2 : 0, start: (h: H) => { h.world.player.fighter.swap(set); h.world.player.forceMove(m, () => undefined); } })));
const OTHERS: Attack[] = [
  { name: "burst escape", frames: 70, start: (h) => h.world.player.forceMove(BURST_MOVE, () => undefined) },
  ...(["fire", "ice", "thunder", "gravity", "magnet", "aero"] as const).map((s): Attack => ({ name: s, frames: s === "aero" ? 330 : 240, start: (h) => h.world.setSpellLoadout([s, null, null, null]), input: press("slot1") })),
  ...GUN_ORDER.map((g): Attack => ({
    name: `gun ${g}`, frames: 90,
    start: (h) => { for (let k = 0; k < 4 && h.world.player.guns.view.gun !== g; k++) step(h, 2, NORTH, (i, inp) => { if (i === 0) inp.pressed.gunNext = true; }); },
    input: press("shoot"),
  })),
  { name: "gun rocket, charged", frames: 200, start: (h) => { for (let k = 0; k < 4 && h.world.player.guns.view.gun !== "rocket"; k++) step(h, 2, NORTH, (i, inp) => { if (i === 0) inp.pressed.gunNext = true; }); }, input: (i, inp) => { if (i === 1) inp.pressed.shoot = true; if (i >= 1 && i < 90) inp.held.shoot = true; } },
];

/** Runs `a` with the foes `gap` m in front of the hero (facing along `yaw`), from hero z `from`; which foes it hurt, moved or shook. */
function run(h: H, foes: readonly Enemy[], a: Attack, from: number, foeZ: number, yaw: number): string[] {
  const w = h.world, p = w.player;
  putHero(h, from, yaw, a.up ?? 0);
  p.mp.value = p.mp.max;
  for (const e of foes) putFoe(h, e, 6, -6); // out of the way of what the last run still has in the air
  for (let k = 0; k < 40 && (w.projectiles.length > 0 || p.fighter.move || w.fields.aeroLeft > 0); k++) step(h, 10, yaw);
  expect(w.projectiles.length, `before ${a.name}`).toBe(0);
  p.mp.value = p.mp.max;
  a.start?.(h);
  putHero(h, from, yaw, a.up ?? 0);
  if (a.start && MOVES.includes(a)) a.start(h); // place() ends a move: again from the spot
  foes.forEach((e, i) => putFoe(h, e, (i - (foes.length - 1) / 2) * 1.3, foeZ));
  const at = foes.map((e) => e.pos.clone());
  const touched = new Set<string>();
  step(h, a.frames, yaw, (i, inp) => {
    a.input?.(i, inp);
    foes.forEach((e, k) => {
      if (e.hp < FULL) touched.add("hurt");
      if (e.hurt.reaction !== null) touched.add("shaken");
      if (Math.hypot(e.pos.x - at[k]!.x, e.pos.z - at[k]!.z) > 0.05) touched.add("moved");
    });
  });
  return [...touched].sort();
}

describe("from right outside a sealed courtyard's wall nothing he does reaches the enemies inside", () => {
  /** Hero to foes, both cases: his body to the outer face, theirs to the inner one. */
  const OUT = ZONE.hz + COURT.thick + 0.45, IN = ZONE.hz - 0.6;
  const GAP = OUT - IN;

  it.each([["every weapon move", MOVES], ["burst escape, spells, guns", OTHERS]] as const)("%s", async (_label, attacks) => {
    const { h, w, zone, foes } = await wave();
    const through: string[] = [], missed: string[] = [];
    for (const a of attacks) {
      const wall = run(h, foes, a, OUT, IN, SOUTH);
      if (wall.length > 0) through.push(`${a.name}: ${wall.join(", ")}`);
      // the control: the same distance inside, no wall between them
      if (!run(h, foes, a, 3, 3 - GAP, SOUTH).includes("hurt")) missed.push(a.name);
    }
    expect(through).toEqual([]);
    expect(missed, "the control: they all hit with no wall between").toEqual([]);
    expect(zone.state).toBe("active");
    expect(w.zones.zones[ZI]!.enemyIds).toHaveLength(foes.length);
    h.dispose();
  }, 120_000);
});

describe("a sealed courtyard's walls, the other cases", () => {
  it("a splash off an enemy outside stops at the wall; inside it spreads", async () => {
    const { h, w, foes } = await wave();
    const [victim, ...rest] = foes;
    const launcher = [...BLADE.moves.values()].find((m) => !m.air && m.hits.some((x) => x.splash && x.splash.radius >= 3))!;
    expect(launcher).toBeDefined();
    const hit = (hero: number, first: number, others: number) => {
      putHero(h, hero, SOUTH);
      putFoe(h, victim!, 0, first);
      rest.forEach((e, i) => putFoe(h, e, (i - 1) * 1.2, others));
      w.player.fighter.swap(BLADE);
      w.player.forceMove(launcher, () => undefined);
      const shaken = new Set<number>();
      step(h, 60, SOUTH, () => rest.forEach((e) => { if (e.hurt.reaction !== null || e.hp < FULL) shaken.add(e.id); }));
      expect(victim!.hp).toBeLessThan(FULL);
      step(h, 90, SOUTH);
      return shaken.size;
    };
    const wall = COURT.thick + 0.5;
    expect(hit(ZONE.hz + wall + 1.5, ZONE.hz + wall, ZONE.hz - 0.5)).toBe(0);
    expect(hit(3.5, 2, 0.3)).toBeGreaterThan(0);
    h.dispose();
  });

  it("a throw outside picks no mark behind the wall, and an enemy that got out cannot be hurt from inside", async () => {
    const { h, w, foes } = await wave();
    w.setSpellLoadout(["thunder", "gravity", null, null]);
    foes.forEach((e, i) => putFoe(h, e, (i - 1) * 1.3, ZONE.hz + COURT.thick + 0.6));
    for (const slot of ["slot1", "slot2"] as const) {
      putHero(h, ZONE.hz - 0.5, NORTH);
      w.player.mp.value = w.player.mp.max;
      step(h, 200, NORTH, (i, inp) => { if (i === 1) inp.pressed[slot] = inp.held[slot] = true; });
      expect(foes.map((e) => e.hp)).toEqual(foes.map(() => FULL));
    }
    putHero(h, ZONE.hz + COURT.thick + 0.5, SOUTH);
    foes.forEach((e, i) => putFoe(h, e, (i - 1) * 1.3, ZONE.hz - 0.6));
    step(h, 1, SOUTH);
    const mark = (w as unknown as { throwMark(yaw: number, exclude: number, any: boolean): Enemy | null }).throwMark(SOUTH, -1, true);
    expect(mark).toBeNull();
    h.dispose();
  });

  it("up on the wall top he hits those below on both sides, and a shot he fired from there still lands after he dropped off outside", async () => {
    const { h, w, foes } = await wave();
    const top = ZONE.hz + COURT.thick / 2;
    const inner = foes[0]!, outer = foes[1]!;
    for (const e of foes) putFoe(h, e, 6, -6);
    w.setSpellLoadout(["thunder", "gravity", null, null]);
    putHero(h, top, SOUTH, "top");
    putFoe(h, inner, 0, ZONE.hz - 1.5);
    putFoe(h, outer, 0, ZONE.hz + COURT.thick + 1.5);
    w.player.mp.value = w.player.mp.max;
    step(h, 120, SOUTH, press("slot1"));
    expect(inner.hp).toBeLessThan(FULL);
    expect(outer.hp).toBeLessThan(FULL);
    // the pistol at the one inside, 7 m out: hit while he stands up there; and one still flying when he is outside
    for (const drop of [false, true]) {
      step(h, 120, SOUTH);
      putHero(h, top, SOUTH, "top");
      putFoe(h, inner, 0, -ZONE.hz + 2);
      putFoe(h, outer, -7, ZONE.hz + 9);
      step(h, 3, SOUTH, (i, inp) => { if (i === 0 && !w.lock.target) inp.pressed.lock = true; });
      expect(w.lock.target?.id).toBe(inner.id);
      let fired = false;
      for (let i = 0; i < 60 && !fired; i++) {
        step(h, 1, SOUTH, (_k, inp) => { inp.pressed.shoot = i === 0; });
        fired = w.projectiles.length > 0;
      }
      expect(fired).toBe(true);
      expect(inner.hp).toBe(FULL);
      if (drop) putHero(h, ZONE.hz + COURT.thick + 1, SOUTH);
      step(h, 60, SOUTH);
      expect(inner.hp, drop ? "dropped off" : "on top").toBeLessThan(FULL);
    }
    h.dispose();
  });

  it("pacing over the wall top's edges he keeps his lock on one below on the far side", async () => {
    const { h, w, foes } = await wave();
    for (const e of foes) putFoe(h, e, 6, -6);
    const foe = foes[0]!;
    for (const [z, edge, yaw] of [[ZONE.hz + COURT.thick + 2, ZONE.hz, NORTH], [ZONE.hz - 2, ZONE.hz + COURT.thick, SOUTH]] as const) {
      putFoe(h, foe, 0, z);
      putHero(h, ZONE.hz + COURT.thick / 2, yaw, "top");
      if (w.lock.armed) step(h, 1, yaw, (_i, inp) => { inp.pressed.lock = true; });
      step(h, 1, yaw, (_i, inp) => { inp.pressed.lock = true; });
      expect(w.lock.target?.id).toBe(foe.id);
      for (let k = -30; k <= 30; k++) {
        putHero(h, edge + (k / 30) * 0.3, yaw, "top"); // his capsule rests on the edge up to 0.3 m past it
        const y = zoneWorld(ZONE, 0, ZONE.hz + COURT.thick / 2, { x: 0, z: 0 });
        w.player.pos.y = w.floorAt(y.x, y.z, 20);
        w.player.vel.setAll(0);
        step(h, 1, yaw);
        expect(w.lock.target?.id, `edge ${edge}, ${k} cm past`).toBe(foe.id);
      }
    }
    h.dispose();
  });

  it("a victim in his grip up on the wall top's outer half goes back down on its own side", async () => {
    const { h, w, foes } = await wave();
    const imp = foes.find((e) => e.kind === "imp")!;
    for (const e of foes) if (e !== imp) putFoe(h, e, 6, -6);
    w.player.fighter.swap(GAUNTLETS);
    for (const d of [0.2, 0.6, 0.9, 1.1]) {
      putHero(h, ZONE.hz + d, NORTH, "top");
      putFoe(h, imp, 0, ZONE.hz - 0.6);
      (w as unknown as { attach(t: Enemy): void }).attach(imp);
      expect(w.held?.id).toBe(imp.id);
      step(h, 200, NORTH, (i, inp) => { if (i === 20) inp.pressed.heavy = true; });
      expect(w.held).toBeNull();
      expect(insideZone(ZONE, imp.pos.x, imp.pos.z), `hero ${d} m onto the wall`).toBe(true);
    }
    h.dispose();
  });
});
