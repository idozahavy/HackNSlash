import { Vector3 } from "@babylonjs/core";
import { emptyFrame } from "../../src/input/actions";
import { FIELD_SOLIDS } from "../../src/sim/ground";
import { COURT, insideZone, ZONES } from "../../src/sim/terrain";
import { headlessWorld } from "./headlessWorld";

/**
 * The courtyard escape rule (decision round 11, kept by "Solid wall dressing"): leaving a sealed courtyard over its
 * walls takes 2+ wall kicks. A brute-force climber, during a wave: from spots along every inner wall face and at every
 * doorway's inner jamb (pilasters, keystone), facing the wall, it jumps, presses Jump again at two chosen moments of
 * every airtime (an air jump, or a kick when a wall is in reach), climbs any ledge it hangs from, jumps again from
 * anything it lands on above the floor, and pushes on outward. A run escapes when the hero ends past the courtyard's
 * outer wall faces. Returns every escape with the wall kicks it took.
 */
export interface Escape {
  zone: string;
  spot: string;
  presses: readonly [number, number, number];
  /** The first rise: 0 = a jump, else a launcher's follow-up speed (m/s) the hero rides up with. */
  rise: number;
  kicks: number;
  perched: number;
}

export interface EscapeProbe {
  runs: number;
  escapes: Escape[];
  /** Runs that stood on something 1.5 m or more above the courtyard floor without a wall kick (a perch). */
  perches: number;
}

/** [first jump at frame, air press at, second air press at] (frames after each takeoff for the air presses). */
const PRESSES: readonly (readonly [number, number, number])[] = [0, 6].flatMap((j) => [[8, 22], [14, 28], [20, 34], [26, 40]].map(([a, b]) => [j, a!, b!] as const));

export async function probeEscapes(opts: { zones?: readonly string[]; step?: number; offsets?: readonly number[]; frames?: number; rises?: readonly number[]; presses?: readonly (readonly [number, number, number])[]; jambOffsets?: readonly number[] } = {}): Promise<EscapeProbe> {
  const out: EscapeProbe = { runs: 0, escapes: [], perches: 0 };
  const rises = opts.rises ?? [0], presses = opts.presses ?? PRESSES, jambOffsets = opts.jambOffsets ?? [0.5, 1, 2.5, 3.5];
  const step = opts.step ?? 2, offsets = opts.offsets ?? [0.6, 1.4, 2.6, 3.8], frames = opts.frames ?? 170;
  for (const [zi, zone] of ZONES.entries()) {
    if (opts.zones && !opts.zones.includes(zone.id)) continue;
    const h = await headlessWorld(7, "field");
    const w = h.world;
    w.setAi(false);
    const c = Math.cos(zone.yaw), s = Math.sin(zone.yaw);
    const world = (lx: number, lz: number) => ({ x: zone.x + lx * c + lz * s, z: zone.z - lx * s + lz * c });
    const floor = w.groundY(zone.x, zone.z);
    // spots: [label, local x, local z, outward local direction]
    const spots: [string, number, number, number, number][] = [];
    for (const [side, ax, az, half] of [["n", 0, 1, zone.hx], ["s", 0, -1, zone.hx], ["e", 1, 0, zone.hz], ["w", -1, 0, zone.hz]] as const) {
      for (let u = -half + 0.8; u <= half - 0.8; u += step) {
        for (const d of offsets) {
          const lx = ax !== 0 ? ax * (zone.hx - d) : u, lz = az !== 0 ? az * (zone.hz - d) : u;
          spots.push([`${side} u${u.toFixed(1)} d${d}`, lx, lz, ax, az]);
        }
      }
    }
    // the inner jambs: right under each inner pilaster and keystone, facing out through the wall
    for (const sd of FIELD_SOLIDS.filter((t) => t.zone === zi && (t.kind === "pilaster" || t.kind === "keystone"))) {
      const lx = (sd.x - zone.x) * c - (sd.z - zone.z) * s, lz = (sd.x - zone.x) * s + (sd.z - zone.z) * c;
      if (Math.abs(lx) > zone.hx || Math.abs(lz) > zone.hz) continue; // the outer face's ones
      const ax = Math.abs(lx) / zone.hx > Math.abs(lz) / zone.hz ? Math.sign(lx) : 0, az = ax === 0 ? Math.sign(lz) : 0;
      for (const d of jambOffsets) spots.push([`${sd.kind} ${lx.toFixed(1)},${lz.toFixed(1)} d${d}`, lx - ax * d, lz - az * d, ax, az]);
    }
    for (const [label, lx, lz, ax, az] of spots) {
      for (const press3 of presses) for (const rise of rises) {
        const p = world(lx, lz);
        // outward in world, and the camera yaw that makes stick-forward push that way
        const ox = ax * c + az * s, oz = -ax * s + az * c, yaw = Math.atan2(ox, oz);
        // during a wave: from the courtyard's middle until it is active with every doorway sealed (it stays so: an escape leaves it running)
        const zr = w.zones.zones[zi]!;
        for (let k = 0; k < 60 && !(zr.state === "active" && zr.seals.every((sl) => sl.solid)); k++) {
          if (k === 0) w.player.place(new Vector3(zone.x, w.groundY(zone.x, zone.z), zone.z), yaw);
          w.step(emptyFrame(yaw), 1 / 60);
        }
        if (!(zr.state === "active" && zr.seals.every((sl) => sl.solid))) throw new Error(`${zone.id}: no wave`);
        w.player.place(new Vector3(p.x, w.groundY(p.x, p.z), p.z), yaw);
        w.drainEvents();
        let kicks = 0, sinceTakeoff = -1, hangFor = 0, perched = 0, wasGrounded = true;
        for (let f = 0; f < frames; f++) {
          const inp = emptyFrame(yaw);
          inp.moveY = 1;
          const pl = w.player;
          let press = false;
          if (pl.motion === "hang") press = ++hangFor > 3;
          else hangFor = 0;
          if (pl.grounded && !press) {
            // from the floor at the start, then from anything high it landed on (a perch, a wall top)
            if ((f === press3[0] && rise === 0) || pl.pos.y > floor + 1.5) press = true;
            // a launcher (lock + away + attack: the blade / gauntlets / scythe / whip one carries him up at its follow speed)
            if (f === press3[0] && rise > 0) {
              pl.vel.y = rise;
              (pl as unknown as { grounded: boolean }).grounded = false;
              sinceTakeoff = 0;
            }
          }
          if (!pl.grounded && pl.motion !== "hang" && pl.motion !== "climb" && sinceTakeoff >= 0 && (sinceTakeoff === press3[1] || sinceTakeoff === press3[2])) press = true;
          if (press) inp.pressed.jump = inp.held.jump = true;
          w.step(inp, 1 / 60);
          for (const e of w.drainEvents()) {
            if (e.type === "wallKick") kicks++;
            if (e.type === "jump" || e.type === "wallKick" || e.type === "airJump") sinceTakeoff = 0;
          }
          if (sinceTakeoff >= 0) sinceTakeoff++;
          if (w.player.grounded && !wasGrounded && w.player.pos.y > floor + 1.5 && kicks === 0) perched++;
          wasGrounded = w.player.grounded;
          if (w.player.grounded && w.player.pos.y <= floor + 0.3) sinceTakeoff = -1;
        }
        out.runs++;
        if (perched) out.perches++;
        const q = w.player.pos;
        if (!insideZone(zone, q.x, q.z, -(COURT.thick + 0.2)) && kicks < 2) out.escapes.push({ zone: zone.id, spot: label, presses: press3, rise, kicks, perched });
      }
    }
    h.dispose();
  }
  return out;
}
