import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import type { HitResult } from "../src/combat/hits";
import { GAUNTLETS } from "../src/combat/movesets";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import type { Enemy } from "../src/sim/enemies";
import { insideZone, ZONES, zoneWorld } from "../src/sim/terrain";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Bodies the hero carries (project review): a Gravity / Magnet clump and a grip are placed by the sim, not moved by
 * physics. Beside a sealed courtyard's wall they were put inside or behind it, stayed outside, and the wave could never
 * be cleared. In every courtyard, at every inner wall, facing it from touching distance: whoever was inside stays inside.
 */

type H = Awaited<ReturnType<typeof headlessWorld>>;

const stagger: HitResult = { damage: 0, reaction: "stagger", push: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: -1 }, stun: 90, style: 0, heavy: false, blocked: false };
/** Per side: outward zone-local direction and how far along it the inner face is. */
const SIDES = [["n", 0, 1], ["s", 0, -1], ["e", 1, 0], ["w", -1, 0]] as const;

function play(h: H, frames: number, yaw: number, tweak: (i: number, inp: InputFrame) => void = () => undefined): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = emptyFrame(yaw);
    tweak(i, inp);
    h.world.step(inp, 1 / 60);
    events.push(...h.world.drainEvents());
  }
  return events;
}

/** A sealed wave in courtyard `zi`, AI off, four of its imps kept (plenty of HP), the hero in the gauntlets. */
async function sealed(zi: number) {
  const h = await headlessWorld(7, "field");
  const w = h.world, zone = ZONES[zi]!;
  w.setAi(false);
  w.player.place(new Vector3(zone.x, w.groundY(zone.x, zone.z), zone.z), 0);
  play(h, 60, 0);
  const z = w.zones.zones[zi]!;
  expect(z.state).toBe("active");
  expect(z.seals.every((s) => s.solid)).toBe(true);
  const foes = z.enemyIds.map((id) => w.enemyById(id)!);
  for (const e of foes) e.hp = e.hpMax = 1e6;
  w.setSpellLoadout(["gravity", "magnet", "thunder", "heal"]);
  w.player.fighter.swap(GAUNTLETS);
  return { h, w, zone, z, foes };
}

/** The hero touching the inner face on side (ax, az) at `u` along it, facing it; foes[0] in his reach, the rest beside him. */
function atWall(h: H, zi: number, ax: number, az: number, u: number, foes: Enemy[]): number {
  const w = h.world, zone = ZONES[zi]!;
  const P = { x: 0, z: 0 };
  const half = (ax !== 0 ? zone.hz : zone.hx) - 0.9; // never into the walls beside it
  const put = (inward: number, along: number) => {
    const v = Math.max(-half, Math.min(half, u + along));
    return zoneWorld(zone, ax !== 0 ? ax * (zone.hx - inward) : v, az !== 0 ? az * (zone.hz - inward) : v, P);
  };
  const c = Math.cos(zone.yaw), s = Math.sin(zone.yaw);
  const yaw = Math.atan2(ax * c + az * s, -ax * s + az * c);
  const at = put(0.42, 0);
  w.player.place(new Vector3(at.x, w.groundY(at.x, at.z), at.z), yaw);
  w.player.mp.value = w.player.mp.max;
  foes.forEach((e, i) => {
    const q = put(0.75, i === 0 ? 0.95 : (i % 2 === 0 ? 1 : -1) * (1.2 + i));
    e.body.reset();
    e.pos.set(q.x, w.groundY(q.x, q.z) + e.stats.hover, q.z);
    e.prevPos.copyFrom(e.pos);
  });
  return yaw;
}

/** Everyone of `foes` who ended outside the courtyard's inner faces. */
const outside = (zi: number, foes: Enemy[]) => foes.filter((e) => !insideZone(ZONES[zi]!, e.pos.x, e.pos.z)).map((e) => `${e.kind} ${e.id} at ${e.pos.x.toFixed(2)}, ${e.pos.z.toFixed(2)}`);

/** Spots along a wall: its middle and near both corners. */
const spots = (half: number) => [-(half - 2), 0, half - 2];

describe.each(ZONES.map((z, zi) => [z.id, zi] as const))("%s: carried bodies stay on their side of the walls", (id, zi) => {
  it("Gravity and Magnet clumps", async () => {
    const { h, w, zone, foes } = await sealed(zi);
    const bad: string[] = [];
    for (const [side, ax, az] of SIDES) {
      for (const u of spots(ax !== 0 ? zone.hz : zone.hx)) {
        for (const [slot, name, frames] of [["slot1", "gravityWell", 100], ["slot2", "magnetWell", 230]] as const) {
          const yaw = atWall(h, zi, ax, az, u, foes);
          const ev = play(h, frames, yaw, (i, inp) => { if (i === 2) inp.pressed[slot] = inp.held[slot] = true; });
          expect(ev.some((e) => e.type === name && e.phase === "crush"), `${id} ${side} ${u} ${name}`).toBe(true);
          bad.push(...outside(zi, foes).map((s) => `${name} at ${side} ${u.toFixed(1)}: ${s}`));
        }
      }
    }
    expect(w.zones.zones[zi]!.state).toBe("active");
    expect(bad).toEqual([]);
    h.dispose();
  });

  it("Giant Swing and Bowling", async () => {
    const { h, w, zone, foes } = await sealed(zi);
    const victim = foes.find((e) => e.kind === "imp")!;
    const rest = foes.filter((e) => e !== victim);
    const bad: string[] = [];
    let swings = 0, bowls = 0;
    for (const [side, ax, az] of SIDES) {
      for (const u of spots(ax !== 0 ? zone.hz : zone.hx)) {
        for (const name of ["gauntlets.giantSwing", "gauntlets.bowling"]) {
          const yaw = atWall(h, zi, ax, az, u, [victim, ...rest]);
          victim.body.applyHit(stagger, w.frame);
          const seen: string[] = [];
          for (const e of play(h, 24, yaw, (i, inp) => {
            // face the victim beside him for the grab, whatever the wall's direction
            if (i === 0) w.player.yaw = Math.atan2(victim.pos.x - w.player.pos.x, victim.pos.z - w.player.pos.z);
            if (i === 1) inp.pressed.attack = inp.held.attack = true;
          })) if (e.type === "moveStart" && e.actor === 0) seen.push(e.move);
          expect(w.held?.id, `${id} ${side} ${u}: grabbed (${seen.join(", ")})`).toBe(victim.id);
          w.player.yaw = yaw; // now the wall again, victim in hand
          const ev = play(h, 130, yaw, (i, inp) => {
            if (i === 1) {
              inp.pressed.heavy = inp.held.heavy = true;
              if (name === "gauntlets.bowling") inp.moveY = 1;
            }
            // let the swing go straight at the wall
            if (name === "gauntlets.giantSwing" && i > 50 && i < 80) inp.moveY = 1;
          });
          if (ev.some((e) => e.type === "moveStart" && e.move === "gauntlets.giantSwing")) swings++;
          if (ev.some((e) => e.type === "moveStart" && e.move === "gauntlets.bowling")) bowls++;
          expect(w.held, `${id} ${side} ${u} ${name}: let go`).toBeNull();
          bad.push(...outside(zi, foes).map((s) => `${name} at ${side} ${u.toFixed(1)}: ${s}`));
        }
      }
    }
    expect([swings, bowls]).toEqual([12, 12]); // every run really did its move
    expect(bad).toEqual([]);
    h.dispose();
  });
});
