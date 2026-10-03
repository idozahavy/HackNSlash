import { Matrix, Quaternion, Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { canopyBlobs, TREE, trunkAxisAt } from "../src/sim/fieldProps";
import { FIELD_SEALS, FIELD_SOLIDS, FIELD_TREES, FieldGround, inFootprint, type Solid } from "../src/sim/ground";
import { MOBILITY, MOVE } from "../src/sim/player";
import { COURT, COURT_TRIM, courtTrim, ZONES } from "../src/sim/terrain";
import type { World } from "../src/sim/world";
import { probeCamera } from "./helpers/cameraProbe";
import { probeEscapes } from "./helpers/escapeProbe";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Playtest 2 #6 / #12 / #17: what you see is what you collide with. The courtyards' merlons, jamb pilasters and
 * keystones and the field's tree trunks are solids built from the same data the view draws; the hero can never end up
 * inside one (wall kicks, ledge climbs, dodges, knockbacks), stands between the merlons on a wall walk and hangs from
 * their tops; the camera keeps out of the tree crowns and ducks under a doorway's lintel on the way out.
 */

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

function play(h: H, frames: number, script: unknown[] = [], cameraYaw = 0, each?: (i: number, w: World, inp: InputFrame) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(cameraYaw);
    h.world.step(inp, 1 / 60);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
    each?.(i, h.world, inp);
  }
  return { events };
}
const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);

/** The solids the hero's capsule (shrunk by a contact tolerance) overlaps: never any, outside a ledge climb's root motion. */
function inside(w: World): Solid[] {
  const g = w.ground as FieldGround, p = w.player;
  const tol = 0.06;
  return g.near(p.pos.x, p.pos.z).filter((sd) => g.on(sd) && sd.y1 > p.pos.y + tol && sd.y0 < p.pos.y + p.height - tol && inFootprint(sd, p.pos.x, p.pos.z, p.radius - tol));
}
function neverInside(w: World): void {
  if (w.player.motion === "climb") return;
  const hits = inside(w);
  expect(hits.map((s) => `${s.kind} at ${s.x.toFixed(2)},${s.z.toFixed(2)} (hero ${w.player.pos.x.toFixed(2)},${w.player.pos.y.toFixed(2)},${w.player.pos.z.toFixed(2)} ${w.player.motion})`)).toEqual([]);
}

const zoneIndex = (id: string) => ZONES.findIndex((z) => z.id === id);
/** Along / across a solid: its local x axis (u) and z axis (v) in world x / z. */
const axes = (sd: Solid) => ({ ux: sd.c, uz: -sd.s, vx: sd.s, vz: sd.c });
/** A solid's local (u, v) of a world point. */
const local = (sd: Solid, x: number, z: number) => ({ u: (x - sd.x) * sd.c - (z - sd.z) * sd.s, v: (x - sd.x) * sd.s + (z - sd.z) * sd.c });

/** The round 11 trees as the view drew them (x, base y, z, scale), from a capture of the scene before they were solid. */
const ROUND11_TREES = [
  [-61.901, 2.122, 26.146, 1.329], [76.96, 0.694, 33.577, 0.827], [-11.352, 0.001, 57.141, 0.887], [25.481, -0.145, 60.755, 0.995],
  [-20.437, 0.316, 70.516, 1.015], [82.364, 4.438, 3.27, 1.039], [-64.602, 0.677, 17.537, 1.106], [-60.661, 1.774, -51.833, 1.235],
  [44.35, 1.401, -19.595, 1.128], [-9.697, -0.034, -25.259, 0.999], [-55.433, 1.767, -60.797, 0.997], [-4.236, -0.166, 35.53, 1.254],
  [-10.675, -0.191, 42.919, 1.266], [-65.784, 3.151, 32.914, 1.097], [-75.696, 3.785, 31.181, 1.426], [-32.775, 0.256, 73.916, 1.095],
  [-15.203, -0.08, 44.698, 1.392], [-31.736, 0.289, 10.601, 1.12], [68.553, 3.759, 22.617, 1.266], [27.842, -0.077, -78.423, 1.446],
  [-29.801, 0.137, 65.442, 1.05], [-66.93, -0.009, 11.112, 1.127], [6.319, -0.005, 23.896, 1.291], [48.759, -0.14, 65.132, 0.962],
  [-63.589, 1.448, -51.196, 1.228], [82.657, 3.038, -9.451, 1.277], [-76.549, 3.819, 32.181, 1.286], [24.478, -0.153, 65.111, 1.12],
  [-74.964, 0.005, 12.686, 1.015], [-77.184, 2.794, 22.032, 1.465], [25.093, 1.283, -26.782, 1.239],
] as const;

describe("courtyard dressing is solid (playtest 2 #6, #12)", () => {
  it("every courtyard's merlons, pilasters and keystones are solids from terrain.ts courtTrim, on and against its walls", () => {
    ZONES.forEach((_z, zi) => {
      const trim = courtTrim(zi);
      const mine = FIELD_SOLIDS.filter((s) => s.zone === zi);
      for (const part of ["merlon", "pilaster", "keystone"] as const) {
        expect(mine.filter((s) => s.kind === part).length, `${ZONES[zi]!.id} ${part}s`).toBe(trim.filter((t) => t.part === part).length);
      }
      const walls = mine.filter((s) => s.kind === "court" || s.kind === "lintel");
      expect(mine.filter((s) => s.kind === "merlon").length).toBeGreaterThan(4);
      const zn = ZONES[zi]!;
      for (const m of mine.filter((s) => s.kind === "merlon")) {
        // standing on a wall or lintel top, its whole footprint on it
        const on = walls.find((w) => Math.abs(w.y1 - m.y0) < 1e-6 && inFootprint(w, m.x, m.z));
        expect(on, `merlon at ${m.x.toFixed(2)},${m.z.toFixed(2)}`).toBeDefined();
        const { ux, uz, vx, vz } = axes(m);
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) expect(inFootprint(on!, m.x + ux * m.hx * a + vx * m.hz * b, m.z + uz * m.hx * a + vz * m.hz * b)).toBe(true);
        // a parapet on the wall's outer edge (decision "Solid wall dressing"): its outer face `inset` in from the wall's
        // outer face, the wall walk inside it clear and wider than the hero (0.8 m) with room to spare
        const v = local(on!, m.x, m.z).v, outward = Math.sign(local(on!, on!.x + (on!.x - zn.x), on!.z + (on!.z - zn.z)).v);
        expect(Math.sign(v)).toBe(outward);
        expect(on!.hz - (Math.abs(v) + m.hz)).toBeCloseTo(COURT_TRIM.merlon.inset, 6);
        expect(2 * on!.hz - COURT_TRIM.merlon.inset - 2 * m.hz).toBeGreaterThanOrEqual(0.9);
        // the hero (0.8 m) fits between it and the next one on the same top
        for (const o of mine) {
          if (o === m || o.kind !== "merlon" || Math.abs(o.y0 - m.y0) > 1e-6 || !inFootprint(on!, o.x, o.z)) continue;
          const gap = Math.abs(local(m, o.x, o.z).u) - m.hx - o.hx;
          expect(gap, `gap between merlons at ${m.x.toFixed(1)},${m.z.toFixed(1)}`).toBeGreaterThanOrEqual(1);
        }
      }
    });
  });

  it("a jamb pilaster's sides are off the doorway's end face and its back is inside the wall face (no coplanar faces: #12)", () => {
    for (const sd of FIELD_SEALS) {
      const pil = FIELD_SOLIDS.filter((s) => s.kind === "pilaster" && s.zone === sd.zone && Math.hypot(s.x - sd.x, s.z - sd.z) < 3);
      expect(pil).toHaveLength(4);
      for (const p of pil) {
        const { u, v } = local(sd, p.x, p.z);
        const inner = Math.abs(u) - p.hx, back = Math.abs(v) - p.hz;
        // the doorway's end faces at +-doorWidth / 2: the pilaster's inner side stands 1-3 cm back from the opening
        expect(inner - COURT.doorWidth / 2).toBeGreaterThan(0.01);
        expect(inner - COURT.doorWidth / 2).toBeLessThan(0.03);
        // its back 1-5 cm inside the wall's face (thick / 2), its front proud of it
        expect(COURT.thick / 2 - back).toBeGreaterThan(0.01);
        expect(COURT.thick / 2 - back).toBeLessThan(0.05);
        expect(Math.abs(v) + p.hz).toBeGreaterThan(COURT.thick / 2 + 0.2);
      }
    }
  });
});

describe("tree trunks are solid (playtest 2 #17)", () => {
  it("the trees are the round 11 layout, each with a trunk collider on the trunk the view draws", () => {
    expect(FIELD_TREES).toHaveLength(ROUND11_TREES.length);
    FIELD_TREES.forEach((t, i) => [t.x, t.y, t.z, t.s].forEach((v, k) => expect(Math.abs(v - ROUND11_TREES[i]![k]!), `tree ${i}`).toBeLessThan(0.002)));
    const trunks = FIELD_SOLIDS.filter((s) => s.kind === "trunk");
    expect(trunks).toHaveLength(FIELD_TREES.length);
    // the drawn trunk: fieldArt.ts scatter's instance matrix (yaw, then the lean about (cos 1.7 yaw, 0, sin 1.7 yaw))
    const q = new Quaternion(), q2 = new Quaternion(), m = new Matrix(), out = new Vector3();
    FIELD_TREES.forEach((t, i) => {
      Quaternion.RotationYawPitchRollToRef(t.yaw, 0, 0, q);
      Quaternion.RotationAxisToRef(new Vector3(Math.cos(t.yaw * 1.7), 0, Math.sin(t.yaw * 1.7)), t.lean, q2);
      q2.multiplyToRef(q, q);
      Matrix.ComposeToRef(new Vector3(t.s, t.s, t.s), q, new Vector3(t.x, t.y, t.z), m);
      // its axis 1 m up is where the collider stands
      Vector3.TransformCoordinatesFromFloatsToRef(0, 1 / (t.s * Math.cos(t.lean)), 0, m, out);
      const sd = trunks[i]!;
      expect(Math.hypot(out.x - sd.x, out.z - sd.z)).toBeLessThan(0.002);
      expect(out.y - t.y).toBeCloseTo(1, 3);
      expect(trunkAxisAt(t, 1)[0]).toBeCloseTo(sd.x, 6);
      expect(sd.round).toBe(true);
      expect(sd.hx).toBeCloseTo(TREE.trunk.rBottom * t.s, 6);
      expect(sd.y1).toBeGreaterThan(t.y + 2.5 * t.s);
      // the crowns the camera keeps out of are where the drawn crowns are
      canopyBlobs(t).forEach(([x, y, z], k) => {
        const [cx, cy, cz] = TREE.crowns[k]!;
        Vector3.TransformCoordinatesFromFloatsToRef(cx, cy, cz, m, out);
        expect(Math.hypot(out.x - x, out.y - y, out.z - z)).toBeLessThan(0.002);
      });
    });
  });

  // three trees near spawn, the hero from 7 m on open ground
  const NEAR_TREES = [[6.319, 23.896], [-4.236, 35.53], [-31.736, 10.601]] as const;
  for (const [i, [tx, tz]] of NEAR_TREES.entries()) {
    it(`running, dodging and being knocked into the trunk of tree ${i} (${tx}, ${tz}) stops the hero at its bark`, async () => {
      const h = await headlessWorld(1, "field");
      h.world.setAi(false);
      const trunk = FIELD_SOLIDS.find((s) => s.kind === "trunk" && Math.hypot(s.x - tx, s.z - tz) < 0.5)!;
      const a = Math.atan2(tx, tz - 12) + Math.PI * 0.75;
      const reach = trunk.hx + h.world.player.radius - 0.06;
      for (const [label, script, from] of [
        ["run", [{ at: 0, move: [0, 1] }], 7],
        ["dodge", [{ at: 0, move: [0, 1] }, { at: 0, tap: ["rush"] }], 3],
        ["Quick Run", [{ at: 0, move: [0, 1] }, { at: 0, press: ["quickRun"] }], 7],
      ] as const) {
        const sx = trunk.x + Math.sin(a) * from, sz = trunk.z + Math.cos(a) * from;
        const yaw = Math.atan2(trunk.x - sx, trunk.z - sz);
        h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), yaw);
        let closest = Infinity;
        play(h, 70, script as unknown as unknown[], yaw, (_f, w) => {
          closest = Math.min(closest, Math.hypot(w.player.pos.x - trunk.x, w.player.pos.z - trunk.z));
          neverInside(w);
        });
        expect(closest, label).toBeGreaterThan(reach);
        expect(closest, label).toBeLessThan(reach + 0.3); // he did get to it
      }
      // knocked back into it
      const sx = trunk.x + Math.sin(a) * 2.5, sz = trunk.z + Math.cos(a) * 2.5;
      h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), 0);
      h.idle(2);
      const dx = (trunk.x - sx) / 2.5, dz = (trunk.z - sz) / 2.5;
      h.world.player.takeHit({ damage: 1, reaction: "knockback", push: { x: dx * 14, y: 3, z: dz * 14 }, dir: { x: dx, y: 0, z: dz }, stun: 30, style: 0, heavy: true, blocked: false }, h.world.frame);
      let closest = Infinity;
      play(h, 60, [], 0, (_f, w) => {
        closest = Math.min(closest, Math.hypot(w.player.pos.x - trunk.x, w.player.pos.z - trunk.z));
        neverInside(w);
      });
      expect(closest).toBeGreaterThan(reach);
      h.dispose();
    });
  }

  it("an imp knocked into a trunk slams into it and stops on its side; a shot ends at the bark", async () => {
    const h = await headlessWorld(3, "field");
    h.world.setAi(false);
    const [tx, tz] = NEAR_TREES[0]!;
    const trunk = FIELD_SOLIDS.find((s) => s.kind === "trunk" && Math.hypot(s.x - tx, s.z - tz) < 0.5)!;
    const [id] = h.world.spawn("imp", 1, { x: trunk.x - 3, z: trunk.z });
    const e = h.world.enemyById(id!)!;
    h.idle(2);
    e.pos.set(trunk.x - 3, h.world.groundY(trunk.x - 3, trunk.z), trunk.z);
    e.syncCollider();
    e.body.applyHit({ damage: 0, reaction: "knockback", push: { x: 20, y: 2, z: 0 }, dir: { x: 1, y: 0, z: 0 }, stun: 30, style: 0, heavy: true, blocked: false }, h.world.frame);
    const r = play(h, 40);
    expect(of(r, "wallSlam").filter((s) => s.actor === e.id).length).toBeGreaterThanOrEqual(1);
    expect(e.pos.x).toBeLessThan(trunk.x - trunk.hx - e.radius + 0.05);
    expect(h.world.ground.blocked(trunk.x, trunk.y0 + 1, trunk.z)).toBe(true);
    h.dispose();
  });

  it("a trunk's top is never a ledge to hang from (a wall kick off the bark is fine)", async () => {
    const h = await headlessWorld(1, "field");
    const [tx, tz] = NEAR_TREES[1]!;
    const trunk = FIELD_SOLIDS.find((s) => s.kind === "trunk" && Math.hypot(s.x - tx, s.z - tz) < 0.5)!;
    // in the air beside it, its top at hand height, facing it, rising and falling past the top
    for (const rise of [0, 5]) {
      const x = trunk.x - (trunk.hx + h.world.player.radius + 0.1);
      h.world.player.place(new Vector3(x, trunk.y1 - 1.6, trunk.z), Math.PI / 2);
      h.world.player.vel.y = rise;
      const r = play(h, 40);
      expect(of(r, "ledgeGrab")).toHaveLength(0);
    }
    h.dispose();
  });
});

describe("on the courtyard walls: merlons are solid (playtest 2 #6)", () => {
  it("the wall-kick climb onto wellspring's north wall (the playtest's image 3) ends clear of every merlon, and he walks the wall walk without a hop", async () => {
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    const cam = 3.3416;
    h.world.player.place(new Vector3(-24.762, h.world.groundY(-24.762, -7.575), -7.575), cam);
    const taps = [0, 13, 26, 39, 52, 65, 78, 91, 97].map((at) => ({ at, tap: ["jump"] }));
    const r = play(h, 170, [{ at: 0, move: [0, 1] }, ...taps, { at: 112, move: [0, 0] }], cam, (_f, w) => neverInside(w));
    expect(of(r, "ledgeClimb").length).toBeGreaterThanOrEqual(1);
    const p = h.world.player;
    const zi = zoneIndex("wellspring");
    const walls = FIELD_SOLIDS.filter((s) => s.zone === zi && (s.kind === "court" || s.kind === "lintel"));
    const onWall = () => walls.find((s) => Math.abs(s.y1 - p.pos.y) < 0.08 && inFootprint(s, p.pos.x, p.pos.z, 0.35));
    expect(p.grounded).toBe(true);
    const wall = onWall();
    expect(wall, `on the wall walk at ${p.pos.y.toFixed(2)}`).toBeDefined();
    // west along the walk (stick right with the camera facing south), past the parapet's merlons, never a jump
    const before = p.pos.x;
    let jumps = 0;
    const r2 = play(h, 45, [{ at: 0, move: [1, 0] }], cam, (_f, w) => {
      neverInside(w);
      expect(onWall(), `still on the wall walk (${w.player.pos.x.toFixed(2)}, ${w.player.pos.y.toFixed(2)}, ${w.player.pos.z.toFixed(2)}) local ${JSON.stringify(local(wall!, w.player.pos.x, w.player.pos.z))} wall top ${wall!.y1.toFixed(2)} hx ${wall!.hx}`).toBeDefined();
    });
    jumps = of(r2, "jump").length;
    expect(jumps).toBe(0);
    expect(before - p.pos.x, "walked west along the wall").toBeGreaterThan(4);
    h.dispose();
  });

  /** A standing merlon on a wall piece of `zone` with room beside it, and the piece under it; n = outward (away from the courtyard). */
  function pickMerlon(zone: string, needGap: number) {
    const zi = zoneIndex(zone);
    const zn = ZONES[zi]!;
    for (const m of FIELD_SOLIDS.filter((s) => s.zone === zi && s.kind === "merlon")) {
      const piece = FIELD_SOLIDS.find((w) => w.zone === zi && w.kind === "court" && Math.abs(w.y1 - m.y0) < 1e-6 && inFootprint(w, m.x, m.z))!;
      if (!piece) continue;
      const lm = local(piece, m.x, m.z);
      // the next merlon along +u on this piece, and the free length to it (or to the piece's end)
      const others = FIELD_SOLIDS.filter((o) => o !== m && o.kind === "merlon" && o.zone === zi && Math.abs(o.y0 - m.y0) < 1e-6 && inFootprint(piece, o.x, o.z)).map((o) => local(piece, o.x, o.z).u).filter((u) => u > lm.u);
      const next = others.length ? Math.min(...others) - m.hx : piece.hx;
      if (next - (lm.u + m.hx) < needGap || piece.hx - Math.abs(lm.u) < 1.5) continue;
      const { vx, vz } = axes(piece);
      const sgn = (piece.x - zn.x) * vx + (piece.z - zn.z) * vz > 0 ? 1 : -1;
      return { m, piece, u: lm.u, nx: vx * sgn, nz: vz * sgn };
    }
    throw new Error(`no merlon with ${needGap} m beside it in ${zone}`);
  }

  it("a merlon's top is a ledge from outside: he hangs from it and climbs onto it", async () => {
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    const { m, piece, nx, nz } = pickMerlon("hollow", 1.2);
    const off = piece.hz + h.world.player.radius + 0.06;
    // under the merlon, on the wall's outer face (the merlon's own face stands inset behind it)
    const mv = local(piece, m.x, m.z), { ux, uz } = axes(piece);
    const x = piece.x + ux * mv.u + nx * off, z = piece.z + uz * mv.u + nz * off;
    h.world.player.place(new Vector3(x, m.y1 - 1.6, z), Math.atan2(-nx, -nz));
    let r = play(h, 20, [], 0, (_f, w) => neverInside(w));
    expect(of(r, "ledgeGrab")).toHaveLength(1);
    expect(h.world.player.ledge.top).toBeCloseTo(m.y1, 2);
    r = play(h, 40, [{ at: 0, tap: ["jump"] }], 0, (_f, w) => neverInside(w));
    expect(of(r, "ledgeClimb")).toHaveLength(1);
    const p = h.world.player;
    expect(p.pos.y).toBeCloseTo(m.y1, 1);
    expect(inFootprint(m, p.pos.x, p.pos.z)).toBe(true);
    h.dispose();
  });

  it("from inside, a climb onto the wall walk right in front of a merlon ends on the walk clear of it", async () => {
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    const { m, piece, nx, nz } = pickMerlon("hollow", 1.2);
    const mv = local(piece, m.x, m.z), { ux, uz } = axes(piece);
    // facing the inner face (outward), level with the merlon behind the wall walk
    const off = piece.hz + h.world.player.radius + 0.06;
    const x = piece.x + ux * mv.u - nx * off, z = piece.z + uz * mv.u - nz * off;
    h.world.player.place(new Vector3(x, piece.y1 - 1.6, z), Math.atan2(nx, nz));
    let r = play(h, 20, [], 0, (_f, w) => neverInside(w));
    expect(of(r, "ledgeGrab")).toHaveLength(1);
    expect(h.world.player.ledge.top).toBeCloseTo(piece.y1, 2);
    r = play(h, 40, [{ at: 0, tap: ["jump"] }], 0, (_f, w) => neverInside(w));
    expect(of(r, "ledgeClimb")).toHaveLength(1);
    const p = h.world.player;
    expect(p.pos.y).toBeCloseTo(piece.y1, 1);
    expect(inside(h.world)).toEqual([]);
    // on the walk, inside the parapet: his capsule short of the merlon's inner face
    expect(Math.abs(local(piece, p.pos.x, p.pos.z).v - local(piece, m.x, m.z).v)).toBeGreaterThanOrEqual(m.hz + p.radius - 0.06);
    h.dispose();
  });

  it("dodging, Quick Running and being knocked along the wall walk and into the parapet never puts him inside a merlon", async () => {
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    const { m, piece, u, nx, nz } = pickMerlon("hollow", 1.2);
    const { ux, uz } = axes(piece);
    // on the walk 0.5 m in from the parapet line, 2 m along from the merlon
    const v0 = local(piece, m.x, m.z).v, inward = -Math.sign(v0) * (m.hz + 0.55);
    const { vx, vz } = axes(piece);
    const stand = (along: number, yaw: number) => {
      const at = u + along, v = v0 + inward;
      h.world.player.place(new Vector3(piece.x + ux * at + vx * v, piece.y1, piece.z + uz * at + vz * v), yaw);
      h.idle(3);
    };
    for (const [along, yaw, script] of [
      [2, Math.atan2(-ux, -uz), [{ at: 0, move: [0, 1] }, { at: 0, tap: ["rush"] }]], // a dodge along the walk past it
      [2, Math.atan2(-ux, -uz), [{ at: 0, move: [0, 1] }, { at: 0, press: ["quickRun"] }]],
      [0, Math.atan2(nx, nz), [{ at: 0, move: [0, 1] }, { at: 0, tap: ["rush"] }]], // a dodge straight into the parapet
    ] as const) {
      stand(along, yaw);
      play(h, 40, script as unknown as unknown[], yaw, (_f, w) => neverInside(w));
    }
    stand(0, 0);
    h.world.player.takeHit({ damage: 1, reaction: "knockback", push: { x: nx * 14, y: 2, z: nz * 14 }, dir: { x: nx, y: 0, z: nz }, stun: 30, style: 0, heavy: true, blocked: false }, h.world.frame);
    play(h, 60, [], 0, (_f, w) => neverInside(w));
    h.dispose();
  });

  it("running, dodging and being knocked into a doorway's jamb pilaster never puts him inside it", async () => {
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    const sd = FIELD_SEALS.find((s) => ZONES[s.zone]!.id === "wellspring" && s.sealKind === "gate")!;
    const ax = Math.cos(sd.yaw), az = -Math.sin(sd.yaw);
    const jamb = FIELD_SOLIDS.find((s) => s.kind === "pilaster" && s.zone === sd.zone && (s.x - sd.x) * ax + (s.z - sd.z) * az > 0 && (s.x - sd.x) * sd.inX + (s.z - sd.z) * sd.inZ < 0)!;
    /** The hero's axis to the pilaster's footprint (m). */
    const gap = (w: World) => {
      const { u, v } = local(jamb, w.player.pos.x, w.player.pos.z);
      return Math.hypot(Math.max(0, Math.abs(u) - jamb.hx), Math.max(0, Math.abs(v) - jamb.hz));
    };
    // outside, beside the doorway along the wall's outer face, facing along it toward the outer jamb; his capsule
    // 0.2 m into the pilaster's depth (proud of the face to thick / 2 + 0.27), clear of the wall face
    const out = COURT.thick / 2 + 0.27 + 0.2, along = COURT.doorWidth / 2 + 3;
    const sx = sd.x - sd.inX * out + ax * along, sz = sd.z - sd.inZ * out + az * along;
    const yaw = Math.atan2(-ax, -az);
    const r = h.world.player.radius;
    for (const script of [[{ at: 0, move: [0, 1] }], [{ at: 0, move: [0, 1] }, { at: 4, tap: ["rush"] }], [{ at: 0, move: [0, 1] }, { at: 0, press: ["quickRun"] }]]) {
      h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), yaw);
      h.idle(2);
      let closest = Infinity;
      play(h, 60, script, yaw, (_f, w) => {
        neverInside(w);
        closest = Math.min(closest, gap(w));
      });
      expect(closest).toBeGreaterThan(r - 0.06);
      expect(closest, "he ran into it (the controller keeps ~0.1 m off a face)").toBeLessThan(r + 0.2);
    }
    h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), 0);
    h.idle(2);
    h.world.player.takeHit({ damage: 1, reaction: "knockback", push: { x: -ax * 16, y: 2, z: -az * 16 }, dir: { x: -ax, y: 0, z: -az }, stun: 30, style: 0, heavy: true, blocked: false }, h.world.frame);
    let closest = Infinity;
    play(h, 60, [], 0, (_f, w) => {
      neverInside(w);
      closest = Math.min(closest, gap(w));
    });
    expect(closest).toBeGreaterThan(r - 0.06);
    expect(closest, "knocked into it").toBeLessThan(r + 0.2);
    h.dispose();
  });
});

describe("no new perches (decision \"Solid wall dressing\": leaving a sealed courtyard still takes 2+ wall kicks)", () => {
  it("dropped onto any jamb pilaster, keystone or tree trunk top he slides off it, never stands on it", async () => {
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    const g = h.world.ground as FieldGround;
    const tops = FIELD_SOLIDS.filter((s) => s.kind === "pilaster" || s.kind === "keystone" || s.kind === "trunk");
    expect(tops).toHaveLength(68 + 34 + FIELD_TREES.length);
    const stood: string[] = [];
    for (const sd of tops) {
      expect(sd.noPerch).toBe(true);
      // floor queries never stand anything on it
      expect(g.floorAt(sd.x, sd.z, sd.y1 + 0.05)).toBeLessThan(sd.y1 - 0.01);
      expect(g.supportAt(sd.x, sd.z, sd.y1 + 0.02, 0.35)).toBeLessThan(sd.y1 - 0.01);
      for (const [dx, dz] of [[0, 0], [0.25, 0], [0, -0.25]] as const) {
        h.world.player.place(new Vector3(sd.x + dx, sd.y1 + 0.05, sd.z + dz), 0);
        let on = 0;
        for (let i = 0; i < 30; i++) {
          h.idle(1);
          const p = h.world.player.pos;
          if (h.world.player.grounded && Math.abs(p.y - sd.y1) < 0.2 && inFootprint(sd, p.x, p.z, h.world.player.radius - 0.05)) on++;
        }
        const p = h.world.player.pos;
        if (on > 2 || (Math.abs(p.y - sd.y1) < 0.3 && inFootprint(sd, p.x, p.z, h.world.player.radius - 0.05))) stood.push(`${sd.kind} at ${sd.x.toFixed(1)},${sd.z.toFixed(1)}`);
      }
    }
    expect(stood).toEqual([]);
    h.dispose();
  });

  it("a jamb pilaster's or keystone's top is never a ledge to hang from", async () => {
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    const zi = zoneIndex("wellspring");
    for (const sd of FIELD_SOLIDS.filter((s) => s.zone === zi && (s.kind === "pilaster" || s.kind === "keystone"))) {
      // in front of it, its top at hand height, facing it (toward the wall behind it)
      const { vx, vz } = axes(sd);
      // on its free face's side (the other side is the wall)
      for (const side of [-1, 1]) {
        const off = sd.hz + h.world.player.radius + 0.08;
        const x = sd.x + vx * side * off, z = sd.z + vz * side * off;
        if (h.world.ground.blocked(x, sd.y1 - 1, z)) continue; // that side is the wall
        for (const rise of [0, 4]) {
          h.world.player.place(new Vector3(x, sd.y1 - 1.6, z), Math.atan2(-vx * side, -vz * side));
          h.world.player.vel.y = rise;
          const r = play(h, 30);
          expect(of(r, "ledgeGrab").filter(() => Math.abs(h.world.player.ledge.top - sd.y1) < 0.05), `${sd.kind} at ${sd.x.toFixed(1)},${sd.z.toFixed(1)}`).toHaveLength(0);
        }
      }
    }
    h.dispose();
  });

  it("the escape probe (a light pass; the full one: tests/helpers/escapeProbe.ts defaults): every courtyard during a wave, no way out over the walls with fewer than 2 wall kicks", async () => {
    // a jump or a launcher's 13.5 m/s rise; the heavy launchers' 17 m/s plus one kick does get out, as on main (design/round11/field.md)
    const r = await probeEscapes({ step: 4, offsets: [0.6, 2.6], jambOffsets: [0.5, 2.5], rises: [0, 13.5], presses: [[0, 14, 28], [6, 26, 40]], frames: 150 });
    expect(r.runs).toBeGreaterThan(800);
    expect(r.escapes.slice(0, 10)).toEqual([]);
    expect(r.perches).toBe(0);
  }, 300_000);
});

describe("fast moves never end inside thin solids (playtest 2 review: dodges clipped 0.42 m into trunks)", () => {
  /** How far (m) the hero's capsule is inside a solid at the end of a step (its axis to the footprint, under his radius). */
  const depthIn = (w: World, sd: Solid) => {
    const p = w.player.pos;
    if (sd.y1 <= p.y + 0.6 || sd.y0 >= p.y + w.player.height) return 0;
    const { u, v } = local(sd, p.x, p.z);
    const d = sd.round ? Math.hypot(p.x - sd.x, p.z - sd.z) - sd.hx : Math.hypot(Math.max(0, Math.abs(u) - sd.hx), Math.max(0, Math.abs(v) - sd.hz));
    return Math.max(0, w.player.radius - d);
  };
  it("dodges at 21 m/s and Quick Runs at 18 m/s into trunks and columns from every side: never more than 5 cm in at a step's end", async () => {
    const h = await headlessWorld(1, "field");
    h.world.setAi(false);
    const rush = MOBILITY.rushRun;
    try {
      MOBILITY.rushRun = 18 / MOVE.runSpeed;
      const targets = [...FIELD_SOLIDS.filter((s) => s.kind === "trunk").slice(0, 8), ...FIELD_SOLIDS.filter((s) => s.kind === "pillar")];
      let worst = 0, where = "";
      for (const sd of targets) {
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          for (const lat of [-0.25, 0, 0.25]) {
            for (const [label, script, from] of [["dodge", [{ at: 0, move: [0, 1] }, { at: 0, tap: ["rush"] }], 2.5], ["Quick Run", [{ at: 0, move: [0, 1] }, { at: 0, press: ["quickRun"] }], 5]] as const) {
              const dx = Math.sin(a), dz = Math.cos(a);
              const sx = sd.x - dx * (from + sd.hx) - dz * lat, sz = sd.z - dz * (from + sd.hx) + dx * lat;
              if (h.world.ground.blocked(sx, h.world.groundY(sx, sz) + 1, sz)) continue;
              const yaw = Math.atan2(dx, dz);
              h.world.player.place(new Vector3(sx, h.world.groundY(sx, sz), sz), yaw);
              h.idle(2);
              play(h, 30, script as unknown as unknown[], yaw, (_f, w) => {
                const d = depthIn(w, sd);
                if (d > worst) {
                  worst = d;
                  where = `${label} into the ${sd.kind} at ${sd.x.toFixed(1)},${sd.z.toFixed(1)} from ${((a * 180) / Math.PI).toFixed(0)} deg`;
                }
              });
            }
          }
        }
      }
      expect(worst, where).toBeLessThan(0.05);
    } finally {
      MOBILITY.rushRun = rush;
    }
    h.dispose();
  }, 300_000);
});

describe("the camera keeps out of the crowns and ducks under a doorway's lintel (playtest 2 #17 and the moonward exit)", () => {
  const insideCrown = (x: number, y: number, z: number) =>
    FIELD_TREES.some((t) => canopyBlobs(t).some(([cx, cy, cz, r, ry]) => ((x - cx) / r) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / r) ** 2 < 1));

  it("a crown on the camera's orbit behind the hero: the camera never sits in its leaves", async () => {
    for (const [tx, tz] of [[6.319, 23.896], [-4.236, 35.53]] as const) {
      const yaw = Math.atan2(-tx, 12 - tz); // from the tree toward spawn
      const at = [tx + Math.sin(yaw) * 6.1, tz + Math.cos(yaw) * 6.1] as const;
      for (const script of [[], [{ at: 0, move: [0, -1] }]]) {
        const rows = await probeCamera({ scene: "field", at, heroYaw: yaw, camYaw: yaw, script, frames: 50 });
        expect(rows.flatMap((r, i) => (insideCrown(r.cam.x, r.cam.y, r.cam.z) ? [`f${i} ${r.cam.x.toFixed(2)},${r.cam.y.toFixed(2)},${r.cam.z.toFixed(2)}`] : [])), `camera in a crown by ${tx}, ${tz}`).toEqual([]);
        expect(rows.flatMap((r, i) => (r.inSolid ? [`f${i} ${r.cam.x.toFixed(2)},${r.cam.y.toFixed(2)},${r.cam.z.toFixed(2)}`] : [])), `camera in a solid by ${tx}, ${tz}`).toEqual([]);
      }
    }
  });

  it("running out of moonward's doorways (run, Quick Run, dodge) the camera never jumps in and the soffit stays out of the frame", async () => {
    const zi = zoneIndex("moonward");
    for (const sd of FIELD_SEALS.filter((s) => s.zone === zi)) {
      const lintel = FIELD_SOLIDS.find((s) => s.kind === "lintel" && Math.hypot(s.x - sd.x, s.z - sd.z) < 0.01)!;
      const ox = -sd.inX, oz = -sd.inZ, yaw = Math.atan2(ox, oz);
      // the keystone on the courtyard side, and how far out of the doorway's middle it stands (negative: inside)
      const key = FIELD_SOLIDS.find((s) => s.kind === "keystone" && Math.hypot(s.x - sd.x, s.z - sd.z) < 1 && (s.x - sd.x) * ox + (s.z - sd.z) * oz < 0)!;
      const kv = (key.x - sd.x) * ox + (key.z - sd.z) * oz;
      for (const script of [[{ at: 0, move: [0, 1] }], [{ at: 0, move: [0, 1] }, { at: 0, press: ["quickRun"] }], [{ at: 0, move: [0, 1] }, { at: 0, press: ["rush"] }]]) {
        const rows = await probeCamera({
          scene: "field", at: [sd.x - ox * 7, sd.z - oz * 7], heroYaw: yaw, camYaw: yaw, script, frames: 110,
          setup: (w) => {
            // inside: the wave starts and seals the doorways; clear it and let the seals open, then start from there
            const p = w.player.pos.clone();
            w.step(emptyFrame(), 1 / 60);
            w.clearEnemies();
            for (let i = 0; i < 80; i++) w.step(emptyFrame(), 1 / 60);
            w.player.place(p, yaw);
          },
        });
        const passed = rows.filter((r) => (r.cam.x - sd.x) * ox + (r.cam.z - sd.z) * oz > COURT.thick / 2);
        expect(passed.length, "the camera came out through the doorway").toBeGreaterThan(5);
        for (let i = 1; i < rows.length; i++) {
          expect(rows[i]!.chest / rows[i - 1]!.chest, `frame ${i}: camera to chest ${rows[i - 1]!.chest.toFixed(2)} -> ${rows[i]!.chest.toFixed(2)}`).toBeGreaterThan(0.95);
          // the soffit's inner edge and the inner keystone's lower front edge, seen from a camera still inside: over
          // the frame's top edge (fov 0.9: half 0.45)
          const r = rows[i]!;
          for (const [v, y, what] of [[-lintel.hz, lintel.y0, "soffit"], [kv - key.hz, key.y0, "keystone"]] as const) {
            const ahead = (sd.x + ox * v - r.cam.x) * ox + (sd.z + oz * v - r.cam.z) * oz;
            if (ahead > 0.05 && ahead < 2.5) expect(Math.atan2(y - r.cam.y, ahead) - r.viewElev, `frame ${i}: the ${what} in view`).toBeGreaterThan(0.46);
          }
        }
      }
    }
  });
});
