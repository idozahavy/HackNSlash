import { Vector3, VertexBuffer } from "@babylonjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { arcHits } from "../src/combat/geometry";
import { isFrontal } from "../src/combat/guard";
import { PLAYER_ID, type Vec3 } from "../src/combat/types";
import { arcSector, buildHitboxLines, capsule, guardFan, HITBOX_COLORS, LineBuffer, sphere, type Rgb } from "../src/debugview/hitboxGeometry";
import { HitboxOverlay, installHitboxOverlay } from "../src/debugview/hitboxOverlay";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { DebugShapes } from "../src/sim/debugShapes";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

const DEG = Math.PI / 180;

/** Every vertex of the buffer (two per segment). */
function points(b: LineBuffer): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < b.count * 2; i++) out.push({ x: b.pos[i * 3]!, y: b.pos[i * 3 + 1]!, z: b.pos[i * 3 + 2]! });
  return out;
}

/** Colour of each segment as an [r, g, b] triple rounded for comparison. */
function colors(b: LineBuffer): string[] {
  const out: string[] = [];
  for (let i = 0; i < b.count; i++) out.push([0, 1, 2].map((k) => b.col[i * 8 + k]!.toFixed(2)).join(","));
  return out;
}
const key = (c: Rgb) => c.map((v) => v.toFixed(2)).join(",");

/** A capsule too small to matter: arcHits on it asks "is this point inside the shape?". */
const probe = (p: Vec3) => ({ pos: { x: p.x, y: p.y - 0.002, z: p.z }, radius: 0.002, height: 0.004 });

/** Local angle of p around c for an attacker facing yaw (degrees, 0 = ahead, + = right), as in arcHits. */
function localAngle(c: Vec3, yaw: number, p: Vec3): number {
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  return Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), dx * Math.sin(yaw) + dz * Math.cos(yaw)) / DEG;
}

describe("hitbox view geometry (pure)", () => {
  const shapes = [
    { name: "blade.s1-like, asymmetric", c: { x: 1, y: 0.5, z: -2 }, yaw: 0.7, rMin: 0, rMax: 2.3, a0: -80, a1: 70, y0: 0.1, y1: 2.1 },
    { name: "ring band", c: { x: -3, y: 0, z: 4 }, yaw: -2.2, rMin: 1, rMax: 3, a0: -45, a1: 45, y0: 0.5, y1: 1.5 },
    { name: "full spin", c: { x: 0, y: 1.2, z: 0 }, yaw: 1, rMin: 0, rMax: 2.5, a0: -180, a1: 180, y0: -0.5, y1: 1.8 },
  ];

  for (const s of shapes) {
    it(`arc sector lines lie inside the sim's own arc test and trace its edges (${s.name})`, () => {
      const b = new LineBuffer();
      arcSector(b, s.c, s.yaw, s.rMin, s.rMax, s.a0, s.a1, s.y0, s.y1);
      const shape = { kind: "arc" as const, rMin: s.rMin, rMax: s.rMax, a0: s.a0, a1: s.a1, y0: s.y0, y1: s.y1 };
      const pts = points(b);
      expect(pts.length).toBeGreaterThan(40);
      for (const p of pts) expect(arcHits(shape, s.c, s.yaw, probe(p))).toBe(true);
      // Pushed 0.1 m outward, every outer-wall point leaves the shape: the drawing is the real reach.
      const outer = pts.filter((p) => Math.abs(Math.hypot(p.x - s.c.x, p.z - s.c.z) - s.rMax) < 1e-3);
      expect(outer.length).toBeGreaterThan(20);
      for (const p of outer) {
        const d = Math.hypot(p.x - s.c.x, p.z - s.c.z);
        const k = (d + 0.1) / d;
        expect(arcHits(shape, s.c, s.yaw, probe({ x: s.c.x + (p.x - s.c.x) * k, y: p.y, z: s.c.z + (p.z - s.c.z) * k }))).toBe(false);
      }
      // Both angular edges are drawn at a0 / a1 (not mirrored), both heights at y0 / y1.
      const angles = outer.map((p) => localAngle(s.c, s.yaw, p));
      const full = s.a1 - s.a0 >= 360;
      if (!full) {
        expect(Math.min(...angles)).toBeCloseTo(s.a0, 2);
        expect(Math.max(...angles)).toBeCloseTo(s.a1, 2);
      }
      expect(Math.min(...pts.map((p) => p.y))).toBeCloseTo(s.c.y + s.y0, 4);
      expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(s.c.y + s.y1, 4);
    });
  }

  it("capsules: every point on the capsule surface, feet to crown; dashed (invulnerable) draws about half", () => {
    const p = { x: 2, y: 0.3, z: -1 };
    const b = new LineBuffer();
    capsule(b, p, 0.4, 1.8);
    const solid = b.count;
    for (const q of points(b)) {
      const ay = Math.min(Math.max(q.y, p.y + 0.4), p.y + 1.8 - 0.4);
      expect(Math.hypot(q.x - p.x, q.y - ay, q.z - p.z)).toBeCloseTo(0.4, 4);
    }
    const ys = points(b).map((q) => q.y);
    expect(Math.min(...ys)).toBeCloseTo(p.y, 4);
    expect(Math.max(...ys)).toBeCloseTo(p.y + 1.8, 4);
    const dashed = new LineBuffer();
    capsule(dashed, p, 0.4, 1.8, true);
    expect(dashed.count / solid).toBeGreaterThan(0.4);
    expect(dashed.count / solid).toBeLessThan(0.75); // uprights split into 0.1 m dashes
  });

  it("spheres: three great circles at radius r", () => {
    const b = new LineBuffer();
    const c = { x: 1, y: 1.5, z: 2 };
    sphere(b, c, 0.6);
    expect(b.count).toBe(54);
    for (const q of points(b)) expect(Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z)).toBeCloseTo(0.6, 4);
  });

  it("guard fan covers exactly the guard's frontal test", () => {
    const b = new LineBuffer();
    const p = { x: 0.5, y: 0, z: 3 };
    guardFan(b, p, 1, 2.4, 75, 1.2);
    const rim = points(b).filter((q) => Math.hypot(q.x - p.x, q.z - p.z) > 1);
    for (const q of rim) expect(isFrontal(p, 2.4, q, 75 + 1e-3)).toBe(true); // edge points sit on the boundary (float32)
    const edge = rim.map((q) => localAngle(p, 2.4, q));
    expect(Math.min(...edge)).toBeCloseTo(-75, 2);
    expect(Math.max(...edge)).toBeCloseTo(75, 2);
    const beyond = { x: p.x + Math.sin(2.4 + 78 * DEG), y: 1, z: p.z + Math.cos(2.4 + 78 * DEG) };
    expect(isFrontal(p, 2.4, beyond, 75)).toBe(false);
  });

  it("line buffer: offsets shift points, grows by doubling (new version), then drops past max instead of throwing", () => {
    const b = new LineBuffer(4, 8);
    b.offset({ x: 1, y: 2, z: 3 });
    b.seg(0, 0, 0, 1, 1, 1);
    expect(Array.from(b.pos.slice(0, 6))).toEqual([1, 2, 3, 2, 3, 4]);
    expect(b.col[3]).toBe(1);
    for (let i = 0; i < 5; i++) b.seg(0, 0, 0, 1, 0, 0);
    expect(b.capacity).toBe(8);
    expect(b.version).toBe(1);
    expect(Array.from(b.pos.slice(0, 3))).toEqual([1, 2, 3]); // kept across the grow
    for (let i = 0; i < 5; i++) b.seg(0, 0, 0, 1, 0, 0);
    expect(b.count).toBe(8);
    expect(b.dropped).toBe(3);
    b.clear();
    expect([b.count, b.dropped]).toEqual([0, 0]);
  });

  it("colours: hero cyan, others yellow, invulnerable grey, guards blue / pulsing gold, shields violet, shots orange, hits red then white", () => {
    const v = (x: number, y: number, z: number) => ({ x, y, z });
    const d: DebugShapes = {
      frame: 10,
      hurt: [
        { id: PLAYER_ID, kind: "hero", team: "player", pos: v(0, 0, 0), radius: 0.4, height: 1.8, invuln: false },
        { id: 3, kind: "dummy", team: "enemy", pos: v(0, 0, 3), radius: 0.5, height: 2, invuln: false },
        { id: 4, kind: "brute", team: "enemy", pos: v(3, 0, 3), radius: 0.8, height: 2.6, invuln: true },
      ],
      guards: [
        { owner: PLAYER_ID, pos: v(0, 0, 0), yaw: 0, halfAngle: 75, held: 0, perfect: true, perfectLeft: 9 },
        { owner: 4, pos: v(3, 0, 3), yaw: Math.PI, halfAngle: 75, held: 0, perfect: false, perfectLeft: 0 },
      ],
      shots: [{ id: 1, kind: "bullet", owner: PLAYER_ID, team: "player", pos: v(0, 1, 5), r: 0.3 }],
      hits: [
        { kind: "arc", attacker: PLAYER_ID, move: "blade.s1", frame: 6, connected: false, center: v(0, 0, 0), yaw: 0, r: 0, rMin: 0, rMax: 2.3, a0: -80, a1: 70, y0: 0.1, y1: 2.1 },
        { kind: "sphere", attacker: 3, move: "x", frame: 2, connected: true, center: v(0, 1, 2), yaw: 0, r: 0.5, rMin: 0, rMax: 0, a0: 0, a1: 0, y0: 0, y1: 0 },
      ],
      hero: null,
    };
    const b = new LineBuffer();
    const n = buildHitboxLines(b, d);
    expect(n).toBe(b.count);
    const seen = new Set(colors(b));
    for (const c of ["hero", "enemy", "invuln", "perfect", "shield", "shot", "hit", "connected"] as const) expect(seen.has(key(HITBOX_COLORS[c])), c).toBe(true);
    expect(seen.has(key(HITBOX_COLORS.guard))).toBe(false);
    // The perfect window stays gold every frame and flashes an outer rim in 2-frame beats; closed, the fan is plain blue.
    const gold = (left: number) => {
      d.guards[0]!.perfectLeft = left;
      buildHitboxLines(b, d);
      return colors(b).filter((c) => c === key(HITBOX_COLORS.perfect)).length;
    };
    expect([9, 8, 7, 6, 5].map(gold).map((n) => n > gold(9))).toEqual([false, false, true, true, false]);
    d.guards[0]!.perfect = false;
    buildHitboxLines(b, d);
    expect(new Set(colors(b)).has(key(HITBOX_COLORS.guard))).toBe(true);
    expect(new Set(colors(b)).has(key(HITBOX_COLORS.perfect))).toBe(false);
  });
});

type H = Awaited<ReturnType<typeof headlessWorld>>;

function play(h: H, frames: number, script: unknown[], each?: (i: number, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: ReturnType<World["snapshot"]>[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(0), 1 / 60);
    snaps.push(h.world.snapshot());
    each?.(i, h.world);
  }
  return snaps;
}

async function arena() {
  const h = await headlessWorld(1);
  h.world.player.place(new Vector3(0, 0, 0.3), 0);
  h.idle(2);
  return h;
}

describe("hitbox overlay on a headless World", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("off costs nothing: no mesh in the scene and the World is never asked for shapes", async () => {
    const h = await arena();
    const meshes = h.world.scene.meshes.length;
    const overlay = new HitboxOverlay(h.world.scene, h.world);
    const spy = vi.spyOn(h.world, "debugShapes");
    play(h, 5, [{ at: 0, tap: ["attack"] }], () => overlay.update(0.5));
    expect(spy).not.toHaveBeenCalled();
    expect(h.world.scene.meshes.length).toBe(meshes);
    h.dispose();
  });

  it("on: one line mesh on the top group, red arc while active, white on the connecting step; paused renders rebuild nothing", async () => {
    const h = await arena();
    const overlay = new HitboxOverlay(h.world.scene, h.world);
    h.world.setDebugShapes(true);
    overlay.setEnabled(true);
    const hitColors: string[][] = [];
    play(h, 12, [{ at: 0, tap: ["attack"] }], (_, w) => {
      overlay.update(0);
      hitColors.push(w.debugShapes()!.hits.map((x) => (x.connected ? "white" : "red")));
    });
    const mesh = h.world.scene.getMeshByName("debug.hitboxes")!;
    expect(mesh.renderingGroupId).toBe(3);
    expect(mesh.isEnabled()).toBe(true);
    expect(mesh.isPickable).toBe(false);
    const impact = hitColors.findIndex((c) => c.includes("white"));
    expect(impact).toBeGreaterThan(0);
    expect(hitColors[impact + 1]).toEqual(["red"]); // still active, already connected
    // Re-run to the impact step and check the drawn colours, the GPU-side vertex count and the draw range.
    const h2 = await arena();
    const o2 = new HitboxOverlay(h2.world.scene, h2.world);
    h2.world.setDebugShapes(true);
    o2.setEnabled(true);
    play(h2, impact + 1, [{ at: 0, tap: ["attack"] }]);
    o2.update(0);
    const cols = new Set(colors(o2.lines));
    expect(cols.has(key(HITBOX_COLORS.connected))).toBe(true);
    expect(cols.has(key(HITBOX_COLORS.hero))).toBe(true);
    expect(cols.has(key(HITBOX_COLORS.enemy))).toBe(true);
    const m2 = h2.world.scene.getMeshByName("debug.hitboxes")!;
    expect(o2.segments).toBe(o2.lines.count);
    expect(m2.subMeshes[0]!.indexCount).toBe(o2.lines.count * 2);
    expect(m2.getVertexBuffer(VertexBuffer.PositionKind)!.getSize()).toBe(3);
    const rebuilds = o2.rebuilds;
    for (let i = 0; i < 5; i++) o2.update(0);
    expect(o2.rebuilds).toBe(rebuilds);
    o2.update(0.5);
    expect(o2.rebuilds).toBe(rebuilds + 1);
    o2.setEnabled(false);
    expect(m2.isEnabled()).toBe(false);
    h.dispose();
    h2.dispose();
  });

  it("draws owners where the view draws them: alpha 0 = prevPos, alpha 1 = the sim position", async () => {
    const h = await arena();
    const overlay = new HitboxOverlay(h.world.scene, h.world);
    h.world.setDebugShapes(true);
    overlay.setEnabled(true);
    play(h, 12, [{ at: 0, move: [1, 0] }]); // sideways: a dummy stands 2 m ahead
    const p = h.world.player;
    const step = Math.hypot(p.pos.x - p.prevPos.x, p.pos.z - p.prevPos.z);
    expect(step).toBeGreaterThan(0.01); // running
    overlay.update(1);
    const at1 = points(overlay.lines)[0]!;
    overlay.update(0);
    const at0 = points(overlay.lines)[0]!; // hero capsule comes first
    expect(at0.x - at1.x).toBeCloseTo(p.prevPos.x - p.pos.x, 4);
    expect(at0.z - at1.z).toBeCloseTo(p.prevPos.z - p.pos.z, 4);
    h.dispose();
  });

  it("does not change the simulation", async () => {
    const script = [{ at: 0, tap: ["attack"] }, { at: 8, tap: ["attack"] }, { at: 30, tap: ["lock"] }, { at: 40, move: [0, -1], tap: ["attack"] }, { at: 42, move: [0, 0] }, { at: 70, tap: ["shoot"] }];
    const run = async (overlayOn: boolean) => {
      const h = await arena();
      h.world.spawn("imp", 3, { x: 3, z: 3 });
      const overlay = new HitboxOverlay(h.world.scene, h.world);
      h.world.setDebugShapes(overlayOn);
      overlay.setEnabled(overlayOn);
      const snaps = play(h, 120, script, (i) => overlay.update((i % 3) / 3));
      h.dispose();
      return snaps;
    };
    expect(await run(true)).toEqual(await run(false));
  });

  it("__game.hitboxes(on?) validates, switches the World's shapes and the overlay together, and reports", async () => {
    const h = await arena();
    const g: Record<string, unknown> = {};
    vi.stubGlobal("window", { __game: g });
    const hook = installHitboxOverlay({ stage: { scene: h.world.scene }, world: h.world });
    const hitboxes = g.hitboxes as (on?: unknown) => { on: boolean; segments: number };
    for (const bad of ["true", 1, null]) expect(() => hitboxes(bad)).toThrow();
    expect(hitboxes()).toMatchObject({ on: false, segments: 0 });
    expect(hitboxes(true).on).toBe(true);
    expect(h.world.debugShapes()).not.toBe(null);
    hook.update(0);
    expect(hitboxes().segments).toBeGreaterThan(100);
    expect(hitboxes(false)).toMatchObject({ on: false, segments: 0 });
    expect(h.world.debugShapes()).toBe(null);
    vi.unstubAllGlobals(); // Babylon's dispose would call the stub's (missing) removeEventListener
    h.dispose();
  });
});
