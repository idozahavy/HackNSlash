import { Vector3 } from "@babylonjs/core";
import type { GameEvent } from "../../src/combat/events";
import { emptyFrame } from "../../src/input/actions";
import { headlessWorld } from "./headlessWorld";

/**
 * Gun damage by distance from the hero, the same scenarios on any version of the sim (only public World calls), so
 * a run on the round-11 code (before playtest 2 #14 moved the shots out to the drawn barrels) and one on today's can
 * be compared number for number: tests/gun-parity.test.ts holds the round-11 numbers.
 *
 * The hero stands at (0, -8) facing +z with seed 1, the training dummies gone, enemy AI off. `d` is the distance from
 * the hero's centre to each target's centre; the nearest target is the auto-aim target.
 */
export interface ParityRow {
  /** Scenario: gun, target kind, layout and distance. */
  key: string;
  /** Damage the hero's shots dealt (summed over every target). */
  damage: number;
  /** Hits landed. */
  hits: number;
  /** Frame (from the trigger press) of the first hit, -1 = none. */
  first: number;
}

type Layout = "single" | "fan";

/** `hold` = frames Shoot stays down (0 = a tap); `label` names the firing in the key. */
async function scenario(gun: "shotgun" | "spread" | "rocket" | "pistols", kind: "imp" | "gunner", layout: Layout, d: number, frames: number, hold: number, label: string): Promise<ParityRow> {
  const h = await headlessWorld(1);
  const w = h.world;
  for (const t of w.targets) t.kill(1e9);
  w.player.place(new Vector3(0, 0, -8), 0);
  for (let i = 0; i < 3; i++) w.step(emptyFrame(0), 1 / 60);
  w.player.guns.view.gun = gun;
  const ids: number[] = [];
  // a fan of 5: the same distance, 15 degrees apart (the middle one is the aim target)
  const angles = layout === "single" ? [0] : [0, -15, 15, -30, 30];
  for (const a of angles) {
    const r = (a * Math.PI) / 180;
    const [id] = w.spawn(kind, 1, { x: Math.sin(r) * d, z: -8 + Math.cos(r) * d });
    ids.push(id!);
  }
  w.setAi(false);
  for (const id of ids) {
    const e = w.enemyById(id)!;
    e.hp = e.hpMax = 1e6;
  }
  w.drainEvents();
  let damage = 0, hits = 0, first = -1;
  for (let i = 0; i < frames; i++) {
    const f = emptyFrame(0);
    f.pressed.shoot = i === 0;
    f.held.shoot = i === 0 || i < hold;
    w.step(f, 1 / 60);
    for (const e of w.drainEvents() as GameEvent[]) {
      if (e.type !== "hit" || e.attacker !== 0 || !ids.includes(e.target)) continue;
      damage += e.damage;
      hits++;
      if (first < 0) first = i;
    }
  }
  h.dispose();
  return { key: `${gun} ${label} ${kind} ${layout} ${d.toFixed(2)}`, damage: Math.round(damage * 10) / 10, hits, first };
}

/**
 * Every scenario: shotgun single shots (imp, gunner, a fan of 5 imps), spread single shots and 10 s of spread fire (one
 * imp, a fan of 5), rocket and charged-rocket shots and a pistol shot on one imp at 2-10 m (the frame of the first hit
 * matters there: the shots must land on the same frame as before).
 */
export async function gunParityRows(): Promise<ParityRow[]> {
  const rows: ParityRow[] = [];
  for (let d = 2; d <= 6.001; d += 0.25) {
    rows.push(await scenario("shotgun", "imp", "single", d, 40, 0, "shot"));
    rows.push(await scenario("shotgun", "gunner", "single", d, 40, 0, "shot"));
    rows.push(await scenario("shotgun", "imp", "fan", d, 40, 0, "shot"));
    rows.push(await scenario("spread", "imp", "single", d, 40, 0, "shot"));
    rows.push(await scenario("spread", "imp", "fan", d, 40, 0, "shot"));
  }
  for (let d = 2; d <= 6.001; d += 0.5) {
    rows.push(await scenario("spread", "imp", "single", d, 600, 600, "10s"));
    rows.push(await scenario("spread", "imp", "fan", d, 600, 600, "10s"));
  }
  for (let d = 2; d <= 10.001; d += 0.5) {
    rows.push(await scenario("rocket", "imp", "single", d, 60, 0, "shot"));
    rows.push(await scenario("rocket", "imp", "single", d, 140, 75, "charged"));
    rows.push(await scenario("pistols", "imp", "single", d, 30, 0, "shot"));
  }
  return rows;
}
