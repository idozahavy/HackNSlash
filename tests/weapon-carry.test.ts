import "./helpers/viewShims";
import { NullEngine, Vector3, type TransformNode } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { GAUNTLETS, SCYTHE as SCYTHE_SET } from "../src/combat/movesets";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput, type ScriptStep } from "../src/input/scriptInput";
import type { World } from "../src/sim/world";
import { NO_MODELS, type ModelSet } from "../src/view/models/modelSet";
import { SCYTHE } from "../src/view/rig/scytheMesh";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { fixtureModels } from "./helpers/fixtureModels";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Round 11 weapon carry (decision "Scythe carry": on the back whenever it is not attacking), measured frame by frame
 * on the real View (NullEngine), with the primitive body and with the fixture models.
 *
 * Playtest 2 (#3, "the scythe seems to float when walking, not attached"): the carry sat in the hero root's frame and
 * followed only part of the torso's lean / twist, so it hung 0.13-0.3 m off the back standing, 0.2-0.75 m when moving,
 * flipped through the body in one frame in the rolls and the air-jump somersault and sank up to 0.7 m into him in the
 * hurt poses. Now it is strapped to the torso like the sword's scabbard: in every frame of every scenario below the
 * scythe's transform relative to the torso is the same, and the shaft rests on the back: the gap between the shaft's
 * surface and the body, along rays from behind (the torso's +z) against the torso and hips meshes in the current
 * pose, stays within GAP_MIN .. GAP_MAX (0 = touching, < 0 = inside: the pelvis turns under the strapped torso and
 * presses into the shaft at the waist in the twisted idle stance and the hurt poses).
 *
 * Follow-ups: the carry's tilt is fitted so the straight shaft rests on both the shoulder blades and the lower back
 * (each within CONTACT of the body standing; it first touched only at the waist and stood ~10 cm off the shoulder blades)
 * without touching the head (HEAD_CLEAR); and it hides for the whole ground roll (every direction, standing, running,
 * locked on) and while it would be drawn in the floor he stands on (knocked down): shown, it is never more than
 * FLOOR_SINK under it, and it hides and shows at most once per scenario (no blinking with the lying sway or mid-roll).
 */
const GAP_MIN = -0.015;
const GAP_MAX = 0.03;
const CONTACT = 0.02;
const HEAD_CLEAR = 0.01;
const FLOOR_SINK = 0.03;
/** The shaft's radius (scytheMesh.ts; design/models/contract.json scythe: 0.062 thick). */
const R_SHAFT = SCYTHE.shaft / 2;
/** How far (m) the scythe may move relative to the torso from where it sat standing (float noise only). */
const RIGID_TOL = 1e-3;

type Hurt = "stagger" | "blown" | "down";
interface Scenario {
  script: ScriptStep[];
  frames: number;
  /** A view-only hurt pose (__game.previewHero), held for the whole run. */
  hurt?: Hurt;
  /** The scythe must be shown in every frame from this one on (default: no frame; it may hide near the floor). */
  shownFrom?: number;
  /** A training dummy stands here (x, z; the hero starts at 0, -6 facing +z) for the script to lock on to. */
  dummy?: [number, number];
}
const DIRS = { right: [1, 0], left: [-1, 0], forward: [0, 1], back: [0, -1] } as const satisfies Record<string, [number, number]>;
/** Dodge rolls (tap Rush with a direction), each hidden and shown once: from standing, out of a run, locked on. */
const ROLLS: Record<string, Scenario> = {};
for (const [dir, move] of Object.entries(DIRS)) {
  ROLLS[`dodge roll ${dir}`] = { script: [{ at: 0, move, tap: ["rush"] }, { at: 3, move: [0, 0] }], frames: 30, shownFrom: 30 };
  ROLLS[`run, dodge roll ${dir}`] = { script: [{ at: 0, move: [0, 1] }, { at: 20, move, tap: ["rush"] }, { at: 23, move: [0, 0] }], frames: 50, shownFrom: 50 };
  ROLLS[`locked on, dodge roll ${dir}`] = { script: [{ at: 0, tap: ["lock"] }, { at: 3, move, tap: ["rush"] }, { at: 6, move: [0, 0] }], frames: 40, shownFrom: 40, dummy: [0, -3] };
}
const SCENARIOS: Record<string, Scenario> = {
  idle: { script: [], frames: 40, shownFrom: 1 },
  "walk at 0.4": { script: [{ at: 0, move: [0, 0.4] }], frames: 50, shownFrom: 1 },
  run: { script: [{ at: 0, move: [0, 1] }], frames: 50, shownFrom: 1 },
  // the burst roll ends by frame ~18: the scythe is back for the run itself
  "Quick Run and its roll": { script: [{ at: 0, move: [0, 1] }, { at: 2, press: ["rush"] }], frames: 50, shownFrom: 25 },
  ...ROLLS,
  "air-jump flip": { script: [{ at: 0, tap: ["jump"] }, { at: 16, tap: ["jump"] }], frames: 50, shownFrom: 1 },
  glide: { script: [{ at: 0, tap: ["jump"] }, { at: 16, press: ["jump"], move: [0, 1] }], frames: 80, shownFrom: 1 },
  "stagger (hurt)": { script: [], frames: 20, hurt: "stagger" },
  "blown (hurt)": { script: [], frames: 20, hurt: "blown" },
  // a whole period of the lying sway (2.6 s): it must not blink as the blade rocks against the floor
  "down (hurt)": { script: [], frames: 160, hurt: "down" },
};

/** Body triangles (x, y, z per corner) of the meshes hanging directly on these nodes, in `frame`'s space. */
function bodyTriangles(nodes: readonly TransformNode[], frame: TransformNode): number[] {
  const inv = frame.getWorldMatrix().clone().invert();
  const out: number[] = [];
  const v = new Vector3();
  for (const n of nodes) {
    for (const m of n.getChildMeshes(true)) {
      if (!m.isEnabled() || m.getTotalVertices() === 0) continue;
      const pos = m.getVerticesData("position")!, idx = m.getIndices()!;
      const toFrame = m.computeWorldMatrix(true).multiply(inv);
      const p: number[] = [];
      for (let i = 0; i < pos.length; i += 3) {
        Vector3.TransformCoordinatesFromFloatsToRef(pos[i]!, pos[i + 1]!, pos[i + 2]!, toFrame, v);
        p.push(v.x, v.y, v.z);
      }
      for (const i of idx) out.push(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);
    }
  }
  return out;
}

/** The body's surface met first by a ray along +z (from behind) through (x, y): its z, or null if it misses. */
function backZ(tris: readonly number[], x: number, y: number): number | null {
  let best = Infinity;
  for (let i = 0; i < tris.length; i += 9) {
    const ax = tris[i]!, ay = tris[i + 1]!, bx = tris[i + 3]!, by = tris[i + 4]!, cx = tris[i + 6]!, cy = tris[i + 7]!;
    if ((x < ax && x < bx && x < cx) || (x > ax && x > bx && x > cx) || (y < ay && y < by && y < cy) || (y > ay && y > by && y > cy)) continue;
    const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-12) continue;
    const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / d;
    const w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
    if (u < 0 || w < 0 || u + w > 1) continue;
    best = Math.min(best, tris[i + 2]! + u * (tris[i + 5]! - tris[i + 2]!) + w * (tris[i + 8]! - tris[i + 2]!));
  }
  return best === Infinity ? null : best;
}

describe.each([
  ["primitives", () => NO_MODELS],
  ["fixture models", () => fixtureModels()],
] as const)("scythe strapped to the back (%s)", (label, models: () => ModelSet) => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  /** window.__game stand-in: the View registers its previews (previewHero) on it. */
  const debug: Record<string, (...a: unknown[]) => unknown> = {};
  const g = globalThis as { __game?: unknown };
  const node = (name: string) => {
    const n = stage.scene.getTransformNodeByName(name);
    if (!n) throw new Error(`no node ${name}`);
    return n;
  };
  /** Fresh world matrices down the chain from the scene root. */
  const fresh = (n: TransformNode) => {
    const chain: TransformNode[] = [];
    for (let p: TransformNode | null = n; p; p = p.parent as TransformNode | null) chain.unshift(p);
    for (const c of chain) c.computeWorldMatrix(true);
  };
  const step = (hub: InputHub) => {
    world.step(hub.sample(0), 1 / 60);
    view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
    stage.scene.render();
  };
  /** Back on the start mark, standing still, no preview; `frames` frames of no input. */
  const reset = (frames = 40) => {
    debug.previewHero!(null);
    world.player.place(new Vector3(0, world.groundY(0, -6), -6), 0);
    const hub = new InputHub([]);
    for (let i = 0; i < frames; i++) step(hub);
  };
  /** Points of the scythe (its own frame: shaft along y, butt +y, head -y, blade toward +x) in the torso's frame. */
  const inTorso = (local: readonly Vector3[], what = "heroScythe"): Vector3[] => {
    const sc = node(what), torso = node("torso");
    fresh(sc);
    fresh(torso);
    const m = sc.getWorldMatrix().multiply(torso.getWorldMatrix().clone().invert());
    return local.map((p) => Vector3.TransformCoordinates(p, m));
  };
  /** Points 2 cm apart along the shaft, butt to head, in the scythe's frame. */
  const SHAFT = Array.from({ length: 110 }, (_, i) => new Vector3(0, SCYTHE.butt - (i / 109) * (SCYTHE.butt + SCYTHE.head), 0));
  /**
   * Closest gap (m) between the shaft's surface and the torso / hips meshes, along rays from behind: over the whole
   * shaft, at the shoulder blades (torso height 0.3 m and up) and at the lower back (below).
   */
  const shaftGap = (): { all: number; blades: number; lower: number } => {
    const torso = node("torso");
    fresh(node("heroScythe"));
    const tris = bodyTriangles([torso, torso.parent as TransformNode], torso);
    const out = { all: Infinity, blades: Infinity, lower: Infinity };
    for (const p of inTorso(SHAFT)) {
      const z = backZ(tris, p.x, p.y);
      if (z === null) continue;
      const gap = z - p.z - R_SHAFT;
      out.all = Math.min(out.all, gap);
      if (p.y >= 0.3) out.blades = Math.min(out.blades, gap);
      else out.lower = Math.min(out.lower, gap);
    }
    return out;
  };
  /** Closest the shaft's surface comes to the head's meshes (m). */
  const headClearance = (): number => {
    const sc = node("heroScythe"), head = node("head");
    fresh(sc);
    const a = Vector3.TransformCoordinates(SHAFT[0]!, sc.getWorldMatrix()), b = Vector3.TransformCoordinates(SHAFT[SHAFT.length - 1]!, sc.getWorldMatrix());
    const ab = b.subtract(a), l2 = ab.lengthSquared(), v = new Vector3();
    let best = Infinity;
    for (const m of head.getChildMeshes(false)) {
      const pos = m.getVerticesData("position")!;
      fresh(m);
      for (let i = 0; i < pos.length; i += 3) {
        Vector3.TransformCoordinatesFromFloatsToRef(pos[i]!, pos[i + 1]!, pos[i + 2]!, m.getWorldMatrix(), v);
        const t = Math.max(0, Math.min(1, Vector3.Dot(v.subtract(a), ab) / l2));
        best = Math.min(best, Vector3.Distance(v, a.add(ab.scale(t))) - R_SHAFT);
      }
    }
    return best;
  };
  /** How far the scythe's lowest vertex is above the floor under the hero (m; shown or not). */
  const aboveFloor = (): number => {
    const sc = node("heroScythe"), v = new Vector3(), p = world.player.pos;
    fresh(sc);
    let low = Infinity;
    for (const m of sc.getChildMeshes(false)) {
      const pos = m.getVerticesData("position")!;
      const w = m.computeWorldMatrix(true);
      for (let i = 0; i < pos.length; i += 3) low = Math.min(low, Vector3.TransformCoordinatesFromFloatsToRef(pos[i]!, pos[i + 1]!, pos[i + 2]!, w, v).y);
    }
    return low - world.ground.floorAt(p.x, p.z, p.y);
  };
  const ENDS = [new Vector3(0, SCYTHE.butt, 0), new Vector3(0, -SCYTHE.head, 0), new Vector3(SCYTHE.reach, -SCYTHE.head + SCYTHE.curl, 0)];
  let rest: Vector3[] = [];

  beforeAll(async () => {
    g.__game = debug;
    h = await headlessWorld(1);
    world = h.world;
    stage = new Stage(new NullEngine() as never);
    stage.models = models();
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    expect(typeof debug.previewHero).toBe("function");
    // the training dummies out of the way: the runs below cross the arena's middle
    world.targets.forEach((t, i) => { t.pos.set(-14 + i * 3, 0, 14); t.prevPos.copyFrom(t.pos); });
    world.player.fighter.swap(SCYTHE_SET);
    reset();
    rest = inTorso(ENDS);
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
    delete g.__game;
  });

  test.each(Object.keys(SCENARIOS))(`${label}: %s: on the back, rigid on the torso, resting on it, clear of the head, never drawn in the floor`, (name) => {
    const s = SCENARIOS[name]!;
    const dummy = world.targets[0]!, away = dummy.pos.clone();
    if (s.dummy) {
      dummy.pos.set(s.dummy[0], 0, s.dummy[1]);
      dummy.prevPos.copyFrom(dummy.pos);
    }
    world.lock.clear();
    reset();
    if (s.hurt) debug.previewHero!(s.hurt, 0);
    const hub = new InputHub([]);
    hub.setScript(new ScriptInput(parseScript(s.script)));
    const gaps: number[] = [];
    let moved = 0, head = Infinity, shownLow = Infinity, hidden = 0, flips = 0, was: boolean | null = null, frames = "", locked = false;
    for (let f = 1; f <= s.frames; f++) {
      step(hub);
      locked ||= world.lock.target !== null;
      const sc = node("heroScythe");
      expect(sc.parent?.name, `${name} frame ${f}: the scythe is on the back`).toBe("heroScytheBack");
      const shown = sc.isEnabled(), low = aboveFloor();
      frames += shown ? "B" : "-";
      // the whole ground roll hides it (a floor check alone popped the crescent in mid-roll for one frame)
      if (world.player.motion === "dodge") expect(shown, `${name} frame ${f}: hidden while he rolls`).toBe(false);
      if (s.shownFrom !== undefined && f >= s.shownFrom) expect(shown, `${name} frame ${f}: shown (lowest point ${low.toFixed(3)} m over the floor)`).toBe(true);
      if (shown) shownLow = Math.min(shownLow, low);
      else hidden++;
      if (was !== null && shown !== was) flips++;
      was = shown;
      const pts = inTorso(ENDS);
      for (let i = 0; i < pts.length; i++) moved = Math.max(moved, Vector3.Distance(pts[i]!, rest[i]!));
      gaps.push(shaftGap().all);
      head = Math.min(head, headClearance());
    }
    if (s.dummy) {
      world.lock.clear();
      dummy.pos.copyFrom(away);
      dummy.prevPos.copyFrom(away);
      expect(locked, `${name}: locked on`).toBe(true);
    }
    const lo = Math.min(...gaps), hi = Math.max(...gaps);
    console.log(`${label} / ${name}: gap ${lo.toFixed(3)} .. ${hi.toFixed(3)} m, moved vs torso ${moved.toFixed(3)} m, head ${head.toFixed(3)} m, shown lowest ${shownLow.toFixed(3)} m over the floor, hidden ${hidden}/${s.frames}, frames ${frames}`);
    expect(flips, `${name}: hidden / shown changes (B shown, - hidden): ${frames}`).toBeLessThanOrEqual(2);
    expect(moved, `${name}: the scythe moved relative to the torso (m)`).toBeLessThan(RIGID_TOL);
    expect(lo, `${name}: closest shaft-to-back gap (m, < 0 = inside the body)`).toBeGreaterThanOrEqual(GAP_MIN);
    expect(hi, `${name}: closest shaft-to-back gap (m, floating off the back)`).toBeLessThanOrEqual(GAP_MAX);
    expect(head, `${name}: the shaft's closest approach to the head (m)`).toBeGreaterThanOrEqual(HEAD_CLEAR);
    expect(shownLow, `${name}: the shown scythe's lowest point over the floor (m)`).toBeGreaterThanOrEqual(-FLOOR_SINK);
  });

  test(`${label}: standing, the shaft rests on both the shoulder blades and the lower back`, () => {
    reset();
    const standing = shaftGap();
    console.log(`${label}: standing gap at the shoulder blades ${standing.blades.toFixed(3)} m, at the lower back ${standing.lower.toFixed(3)} m`);
    for (const [where, gap] of [["shoulder blades", standing.blades], ["lower back", standing.lower]] as const) {
      expect(gap, `${where} (m)`).toBeGreaterThanOrEqual(GAP_MIN);
      expect(gap, `${where} (m)`).toBeLessThanOrEqual(CONTACT);
    }
  });

  test(`${label}: standing and running: head up behind the left shoulder, butt low behind him, crossing the strap`, () => {
    for (const mode of ["idle", "run"] as const) {
      reset();
      const hub = new InputHub([]);
      hub.setScript(new ScriptInput(parseScript(mode === "run" ? [{ at: 0, move: [0, 1] }] : [])));
      for (let i = 0; i < 40; i++) step(hub);
      if (mode === "run") expect(Math.hypot(world.player.vel.x, world.player.vel.z)).toBeGreaterThan(3);
      // nothing else in the empty right fist: the whip handle stays hidden unless the whip is the weapon
      expect(node("whipHandle").isEnabled()).toBe(false);
      const hero = node("hero"), sc = node("heroScythe");
      fresh(sc);
      fresh(hero);
      const toHero = sc.getWorldMatrix().multiply(hero.getWorldMatrix().clone().invert());
      const [butt, head] = ENDS.map((p) => Vector3.TransformCoordinates(p, toHero)) as [Vector3, Vector3, Vector3];
      expect(head.y, `${mode} head end above the shoulders`).toBeGreaterThan(1.7);
      expect(butt.y, `${mode} butt off the floor`).toBeGreaterThan(0.25);
      // round 11 second review: head behind the LEFT shoulder, butt low on the right, so the shaft crosses the model's
      // harness strap (right shoulder -> left hip) in an X instead of lining up with it; the crescent curls to the
      // right. In the torso's frame, where the strap is. The fit slides the shaft left until it clears the head, which
      // brings the butt in toward the spine (never left of it, never out by the hanging right hand: it read as a baton
      // in the fist). Whether it goes into the body is the per-frame gap check against the real meshes above.
      const [tb, th, tt, tm] = inTorso([...ENDS, new Vector3(0, (SCYTHE.butt - SCYTHE.head) / 2, 0)]) as [Vector3, Vector3, Vector3, Vector3];
      expect(th.x, `${mode} head end`).toBeLessThan(-0.1);
      expect(tb.x, `${mode} butt`).toBeGreaterThan(-0.05);
      expect(tb.x, `${mode} butt`).toBeLessThan(0.2);
      expect(tt.x).toBeGreaterThan(th.x + 0.4);
      // behind the back: the head end, the shaft's middle and the blade tip; the butt hangs below the waist, behind the hips
      for (const p of [th, tm, tt]) expect(p.z, `${mode} ${p.toString()} behind the back`).toBeLessThan(-0.14);
      expect(tb.z, `${mode} butt ${tb.toString()} behind the hips`).toBeLessThan(-0.05);
    }
  });

  test(`${label}: control: the sheathed sword (gauntlets equipped) rides the torso the same way`, () => {
    world.player.fighter.swap(GAUNTLETS);
    try {
      reset();
      expect(node("scabbard").isEnabled()).toBe(true);
      const mouth = [new Vector3(0, -0.2, 0), new Vector3(0, -1.22, 0)];
      const sheathRest = inTorso(mouth, "scabbard");
      const hub = new InputHub([]);
      hub.setScript(new ScriptInput(parseScript([{ at: 0, move: [0, 1] }])));
      for (let i = 0; i < 40; i++) {
        step(hub);
        const now = inTorso(mouth, "scabbard");
        for (let k = 0; k < now.length; k++) expect(Vector3.Distance(now[k]!, sheathRest[k]!)).toBeLessThan(RIGID_TOL);
      }
    } finally {
      world.player.fighter.swap(SCYTHE_SET);
    }
  });
});
