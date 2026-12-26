import { NullEngine } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import "./helpers/viewShims";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { FIELD_SOLIDS, type Solid } from "../src/sim/ground";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * What you see is solid (playtest 2), the colonnade: the capitals stood 0.28 m over their columns' colliders (his feet
 * sank into them) and the plinths stuck out 0.14 m past them. The drawing keeps to the collider's box; the box, whose
 * top edges are the ledges he hangs from, stays where it was.
 */
const COLUMNS = FIELD_SOLIDS.filter((s) => s.kind === "pillar");
const beamOver = (c: Solid) => FIELD_SOLIDS.find((o) => o.kind === "beam" && Math.abs(o.x - c.x) < 0.01 && Math.abs(o.z - c.z) < o.hz);
/** The free-standing columns' tops (x, z, height) before this change: the ledges and platforms of the avenue. */
const TOPS = [[4.2, -14, 5.192], [4.2, -19, 2.983], [-4.2, -24, 2.349], [-4.2, -29, 5.396], [-4.2, -34, 3.651]] as const;

describe("the colonnade is solid where it is drawn", () => {
  it("every column's shaft, plinth and capital fill its collider's box and never leave it", async () => {
    const h = await headlessWorld(1, "field");
    const stage = new Stage(new NullEngine() as never);
    const view = new View(stage, h.world, "plaza", { ...DEFAULT_SETTINGS });
    const parts = stage.scene.meshes.filter((m) => m.name === "pillar" || m.name === "pillarCap");
    expect(COLUMNS).toHaveLength(10);
    expect(parts).toHaveLength(COLUMNS.length * 3);
    for (const c of COLUMNS) {
      const at = `column ${c.x},${c.z}`;
      const mine = parts.filter((m) => Math.hypot(m.position.x - c.x, m.position.z - c.z) < 0.01).map((m) => {
        m.computeWorldMatrix(true);
        return m.getBoundingInfo().boundingBox;
      });
      expect(mine, at).toHaveLength(3);
      let top = -Infinity, wide = 0;
      for (const b of mine) {
        for (const [lo, hi, mid] of [[b.minimumWorld.x, b.maximumWorld.x, c.x], [b.minimumWorld.z, b.maximumWorld.z, c.z]] as const) {
          expect(Math.max(hi - mid, mid - lo), `${at}: out of its side`).toBeLessThanOrEqual(c.hx + 1e-6);
          wide = Math.max(wide, hi - mid);
        }
        top = Math.max(top, b.maximumWorld.y);
      }
      expect(top, `${at}: over its top`).toBeLessThanOrEqual(c.y1 + 1e-6);
      expect(c.y1 - top, `${at}: its top is drawn`).toBeLessThan(0.001);
      expect(c.hx - wide, `${at}: its sides are drawn`).toBeLessThan(0.02);
    }
    view.render(0, 1 / 60, { dx: 0, dy: 0 }, h.world.drainEvents());
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  it("no ledge moved: the free-standing columns' colliders are where they were, and those under an architrave reach it", () => {
    const free = COLUMNS.filter((c) => !beamOver(c));
    expect(free).toHaveLength(TOPS.length);
    for (const [x, z, y] of TOPS) {
      const c = free.find((s) => s.x === x && s.z === z)!;
      expect(Math.abs(c.y1 - y), `column ${x},${z}`).toBeLessThan(0.001);
    }
    for (const c of COLUMNS) expect([c.hx, c.hz]).toEqual([0.55, 0.55]);
    // one stopped 6 cm short of its beam: the capital that hid the slit was not solid
    for (const c of COLUMNS.filter((s) => beamOver(s))) {
      const b = beamOver(c)!;
      expect(b.y0 - c.y1, `column ${c.x},${c.z}`).toBeLessThanOrEqual(1e-9);
      expect(c.y1).toBeLessThan(b.y1);
    }
    for (const [x, y] of [[4.2, 5.989], [-4.2, 5.807]] as const) expect(Math.abs(FIELD_SOLIDS.find((s) => s.kind === "beam" && s.x === x)!.y1 - y)).toBeLessThan(0.001);
  });
});
