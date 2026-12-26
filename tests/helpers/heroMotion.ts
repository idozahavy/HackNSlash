import { NullEngine, Quaternion, Vector3, type TransformNode } from "@babylonjs/core";
import "./viewShims";
import { DEFAULT_SETTINGS } from "../../src/core/settings";
import { emptyFrame, type InputFrame } from "../../src/input/actions";
import { FIELD_SOLIDS, type Solid } from "../../src/sim/ground";
import type { World } from "../../src/sim/world";
import { NO_MODELS } from "../../src/view/models/modelSet";
import type { HeroRig } from "../../src/view/rig/heroRig";
import { Stage } from "../../src/view/stage";
import { View } from "../../src/view/view";
import { headlessWorld } from "./headlessWorld";

/**
 * The hero as drawn, measured against the floor and the walls (item #25: the locomotion at the decision #13 speeds):
 * the real World and View on a NullEngine, rendered SUB times a sim step, each render sampled.
 */
export const SUB = 4;

/** The rig's private parts the measurements read (joints, the sword and its anchors, the debug leg state). */
interface RigParts {
  j: Record<string, TransformNode>;
  hips: TransformNode;
  root: TransformNode;
  sword: TransformNode;
  bladeBase: TransformNode;
  bladeTip: TransformNode;
  handL: TransformNode;
}

export async function heroView(scene: "arena" | "field" = "arena") {
  const h = await headlessWorld(1, scene);
  const world = h.world;
  world.setAi(false);
  if (scene === "arena") world.targets.forEach((t, i) => { t.pos.set(-12 + i * 2, 0, 14); t.prevPos.copyFrom(t.pos); });
  const stage = new Stage(new NullEngine() as never);
  stage.models = NO_MODELS;
  const view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
  const rig = (view as unknown as { hero: HeroRig }).hero;
  const parts = rig as unknown as RigParts;
  const draw = (alpha: number, dt: number, events = world.drainEvents()) => view.render(alpha, dt, { dx: 0, dy: 0 }, events);
  draw(0, 1 / 60);
  return {
    world,
    view,
    /** The camera as last drawn (its position, world). */
    camera: stage.camera,
    rig,
    parts,
    /** One sim step with `inp`, then SUB renders (alpha 1/SUB .. 1); `sample(k)` after each. */
    step(inp: InputFrame, sample?: (k: number) => void) {
      world.step(inp, 1 / 60);
      const ev = world.drainEvents();
      for (let k = 1; k <= SUB; k++) {
        draw(k / SUB, 1 / (60 * SUB), k === 1 ? ev : []);
        sample?.(k);
      }
    },
    /** Places the hero (feet at y) and lets him settle a few frames. */
    place(x: number, y: number, z: number, yaw: number) {
      world.lock.clear();
      world.player.place(new Vector3(x, y, z), yaw);
      for (let i = 0; i < 3; i++) {
        world.step(emptyFrame(yaw), 1 / 60);
        draw(0, 1 / 60);
      }
    },
    dispose() {
      stage.scene.dispose();
      stage.engine.dispose();
      h.dispose();
    },
  };
}
export type HeroView = Awaited<ReturnType<typeof heroView>>;

/** Stick input: `fwd` along `yaw` (camera looking that way), `side` to its right; rush / quickRun held. */
export function stick(yaw: number, fwd: number, side = 0, o: { quick?: boolean; rushTap?: boolean; lockTap?: boolean } = {}): InputFrame {
  const inp = emptyFrame(yaw);
  inp.moveY = fwd;
  inp.moveX = side;
  if (o.quick) inp.held.quickRun = true;
  if (o.rushTap) inp.pressed.rush = inp.held.rush = true;
  if (o.lockTap) inp.pressed.lock = inp.held.lock = true;
  return inp;
}

/** Points along a boot's sole from its heel to its toe (world), from rig.soles(). */
export function solePoints(sole: Vector3[], n = 14): Vector3[] {
  const [heel, , toe] = sole as [Vector3, Vector3, Vector3];
  return Array.from({ length: n }, (_, i) => Vector3.Lerp(heel, toe, i / (n - 1)));
}

/** How far a point is inside the floor / a stair step under it (m, 0 when above). */
export function floorDepth(world: World, p: Vector3): number {
  return Math.max(0, world.floorAt(p.x, p.z, p.y + 0.6) - p.y);
}

/**
 * A boot on the floor: its lowest sole point within `near` m of the floor under that point. Then `overhang` = how
 * much of the sole (m) lies over a floor more than 5 cm below the one it stands on, within 5 cm of that floor's
 * height (a heel hanging off a stair nosing; not a heel raised high past it as the boot rolls off its toe).
 */
export function bootContact(world: World, sole: Vector3[], near = 0.03): { on: boolean; overhang: number; support: number; low: Vector3 } {
  const pts = solePoints(sole);
  const low = pts.reduce((a, b) => (b.y < a.y ? b : a));
  const support = world.floorAt(low.x, low.z, low.y + 0.1);
  const on = low.y - support < near;
  let over = 0;
  if (on) for (const p of pts) if (p.y < support + 0.05 && world.floorAt(p.x, p.z, support + 0.1) < support - 0.05) over++;
  const step = Vector3.Distance(pts[0]!, pts[1]!);
  return { on, overhang: over * step, support, low };
}

/** The deepest any point of the boot's sole is inside the floor / a riser (m). */
export function soleDepth(world: World, sole: Vector3[]): number {
  let d = 0;
  for (const p of solePoints(sole)) d = Math.max(d, floorDepth(world, p));
  return d;
}

function inside(sd: Solid, p: Vector3): number {
  if (p.y < sd.y0 || p.y > sd.y1) return 0;
  const dx = p.x - sd.x, dz = p.z - sd.z;
  if (dx * dx + dz * dz > sd.r * sd.r) return 0;
  const lx = Math.abs(dx * sd.c - dz * sd.s), lz = Math.abs(dx * sd.s + dz * sd.c);
  if (lx > sd.hx || lz > sd.hz) return 0;
  return Math.min(sd.hx - lx, sd.hz - lz, p.y - sd.y0, sd.y1 - p.y);
}

/** How deep a point is inside a field solid other than a floor it stands on (walls, seals; m). */
export function wallDepth(p: Vector3, kinds: readonly string[] = ["court", "wall", "seal", "lintel", "cliff", "pillar", "tower"]): number {
  let d = 0;
  for (const sd of FIELD_SOLIDS) if (kinds.includes(sd.kind)) d = Math.max(d, inside(sd, p));
  return d;
}

/** The drawn sword: whether it shows, and points from its grip to its tip (world). */
export function bladePoints(parts: RigParts, n = 10): { shown: boolean; pts: Vector3[] } {
  const s = parts.sword;
  if (!s.isEnabled()) return { shown: false, pts: [] };
  parts.bladeTip.computeWorldMatrix(true);
  parts.bladeBase.computeWorldMatrix(true);
  const grip = s.computeWorldMatrix(true).getTranslation();
  const tip = parts.bladeTip.absolutePosition.clone();
  return { shown: true, pts: Array.from({ length: n }, (_, i) => Vector3.Lerp(grip, tip, i / (n - 1))) };
}

/** World rotation of a node (fresh matrices). */
export function worldRot(n: TransformNode): Quaternion {
  const q = new Quaternion();
  n.computeWorldMatrix(true).decompose(undefined, q);
  return q;
}

/** The turn about the world vertical (deg) between two world rotations (the twist of b * a^-1). */
export function yawTurn(a: Quaternion, b: Quaternion): number {
  const d = b.multiply(Quaternion.Inverse(a));
  return (2 * Math.atan2(Math.abs(d.y), Math.abs(d.w)) * 180) / Math.PI;
}

/** World position of a node's local point (fresh matrices). */
export function at(n: TransformNode, x = 0, y = 0, z = 0): Vector3 {
  return Vector3.TransformCoordinates(new Vector3(x, y, z), n.computeWorldMatrix(true));
}

/** Angle (deg) between two vectors. */
export function angle(a: Vector3, b: Vector3): number {
  return (Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(a.normalizeToNew(), b.normalizeToNew())))) * 180) / Math.PI;
}
