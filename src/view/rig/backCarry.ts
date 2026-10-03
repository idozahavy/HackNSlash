import { Matrix, Quaternion, TransformNode, Vector3, VertexBuffer, type DeepImmutable, type Node } from "@babylonjs/core";
import { POSE_QUATS } from "./poses";

const DEG = Math.PI / 180;
/** Fit grid: the torso's x-y plane in 1 cm cells (x -0.6..0.6, y -0.9..1.7 m from the torso joint). */
const CELL = 0.01;
const X0 = -0.6;
const Y0 = -0.9;
const NX = 121;
const NY = 261;
/** Shaft samples are this far apart (m), and the shoulder blades start this high above the torso joint (m). */
const STEP = 0.02;
const BLADES_Y = 0.3;

/** A long weapon strapped to the back, in the torso's frame: where its middle sits and how it leans. */
export interface BackCarry {
  x: number;
  y: number;
  z: number;
  /** Backward tilt (deg; negative leans the top end back, away from the head). */
  tilt: number;
  /** The rotation: the tilt over `roll` and `flip` (BackFit). */
  rotation: Quaternion;
  /** Two-point contact (shoulder blades and lower back), or as close to it as the head allows. */
  contact: "two-point" | "head-limited";
  /** What is left between the shaft and the body beyond its rest gap (m) at the shoulder blades and at the lower back. */
  blades: number;
  lower: number;
  /** Closest the shaft comes to the head over the stance poses (m, surface to surface). */
  headClear: number;
}

/** The carry's fixed choices; the fit finds the tilt, the depth and how far left the middle slides. */
export interface BackFit {
  /** Roll off vertical (deg) and the turn about the shaft applied before it. */
  roll: number;
  flip: Quaternion;
  /** Where the shaft's middle starts (m, torso frame). */
  x: number;
  y: number;
  /** Half the shaft's length and its radius (m). */
  half: number;
  radius: number;
  /** How far the shaft's surface rests off the torso, and off the pelvis as it sits in the idle stance (m). */
  rest: { torso: number; pelvis: number };
  /** Tilts tried (deg). */
  tilts: readonly [number, number];
  /** How far left (m) the middle may slide, 1 cm at a time, until the shaft clears the head by `headClear` (m). */
  slide: number;
  headClear: number;
  /** The most backward tilt tried when no two-point carry clears the head (deg), and the depth used when no body mesh lies behind the shaft (m). */
  tiltFallback: number;
  zFallback: number;
}

/** Fresh world matrices from the scene root down to `node` (a cached parent matrix would be a frame old). */
export function freshChain(node: TransformNode): void {
  const chain: TransformNode[] = [];
  for (let n: Node | null = node; n instanceof TransformNode; n = n.parent) chain.unshift(n);
  for (const n of chain) n.computeWorldMatrix(true);
}

/** Vertices (x, y, z) of the meshes under `owner` (`direct`: its own meshes only) in the frame `toFrame` maps world space into, deduplicated to 0.5 mm. */
function points(owner: TransformNode, toFrame: Matrix, direct: boolean): number[] {
  const out: number[] = [];
  const seen = new Set<string>();
  const v = new Vector3();
  for (const m of owner.getChildMeshes(direct)) {
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    if (!pos) continue;
    const mt = m.computeWorldMatrix(true).multiply(toFrame);
    for (let i = 0; i < pos.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(pos[i]!, pos[i + 1]!, pos[i + 2]!, mt, v);
      const key = `${Math.round(v.x * 2000)},${Math.round(v.y * 2000)},${Math.round(v.z * 2000)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(v.x, v.y, v.z);
    }
  }
  return out;
}

/**
 * Fits a long weapon carried on the back to the body that was built (primitives or hero.glb), once: the straight
 * shaft rests on the back at two points, the shoulder blades and the lower back (the pelvis as it sits under the torso
 * in the idle stance counts as lower back), each `rest` off the body. A shaft resting on both lies where the back of
 * the head is too (head, shoulder blades and seat line up when standing straight), so the middle slides left, 1 cm at
 * a time, until the shaft clears the head in every stance pose's head turn. When no place within `slide` does, the
 * shaft stays at the start place, tilted as far forward as the head allows (head-limited). Depths come from rays from
 * behind (the torso's +z): the body's surfaces are rasterised once into a 1 cm grid of how deep the shaft's axis may
 * reach.
 */
export function fitBackCarry(torso: TransformNode, head: TransformNode | null, o: BackFit): BackCarry {
  freshChain(torso);
  const hips = torso.parent instanceof TransformNode ? torso.parent : null;
  // how deep (torso z) the shaft's axis may reach at each cell: the nearest surface from behind, less radius and rest
  const reach = new Float32Array(NX * NY).fill(Infinity);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const raster = (owner: TransformNode, toTorso: Matrix, rest: number) => {
    for (const m of owner.getChildMeshes(true)) {
      const pos = m.getVerticesData(VertexBuffer.PositionKind), idx = m.getIndices();
      if (!pos || !idx) continue;
      const mt = m.computeWorldMatrix(true).multiply(toTorso);
      const at = (i: number, out: Vector3) => Vector3.TransformCoordinatesFromFloatsToRef(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!, mt, out);
      for (let k = 0; k + 2 < idx.length; k += 3) {
        at(idx[k]!, a);
        at(idx[k + 1]!, b);
        at(idx[k + 2]!, c);
        const d = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
        if (Math.abs(d) < 1e-12) continue;
        const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) - X0) / CELL)), i1 = Math.min(NX - 1, Math.floor((Math.max(a.x, b.x, c.x) - X0) / CELL));
        const j0 = Math.max(0, Math.ceil((Math.min(a.y, b.y, c.y) - Y0) / CELL)), j1 = Math.min(NY - 1, Math.floor((Math.max(a.y, b.y, c.y) - Y0) / CELL));
        for (let j = j0; j <= j1; j++) {
          const y = Y0 + j * CELL;
          for (let i = i0; i <= i1; i++) {
            const x = X0 + i * CELL;
            const u = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)) / d, w = ((b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)) / d;
            if (u < -1e-9 || w < -1e-9 || u + w > 1 + 1e-9) continue;
            const z = a.z + u * (b.z - a.z) + w * (c.z - a.z) - o.radius - rest;
            if (z < reach[j * NX + i]!) reach[j * NX + i] = z;
          }
        }
      }
    }
  };
  raster(torso, torso.getWorldMatrix().clone().invert(), o.rest.torso);
  if (hips) raster(hips, hips.getWorldMatrix().clone().invert().multiply(Matrix.Compose(Vector3.OneReadOnly, POSE_QUATS.idle.torso, torso.position).invert()), o.rest.pelvis);
  const reachAt = (x: number, y: number): number => {
    const i = Math.round((x - X0) / CELL), j = Math.round((y - Y0) / CELL);
    return i < 0 || j < 0 || i >= NX || j >= NY ? Infinity : reach[j * NX + i]!;
  };

  // the head's points in the torso's frame, turned as in every stance pose (the head joint is the only thing that moves)
  const headPts: number[] = [];
  if (head) {
    const local = points(head, head.computeWorldMatrix(true).clone().invert(), false);
    const turns = [Quaternion.Identity(), ...Object.values(POSE_QUATS).map((p) => p.head)];
    const m = new Matrix(), v = new Vector3();
    for (const q of turns) {
      Matrix.ComposeToRef(Vector3.OneReadOnly, q, head.position, m);
      for (let i = 0; i < local.length; i += 3) {
        Vector3.TransformCoordinatesFromFloatsToRef(local[i]!, local[i + 1]!, local[i + 2]!, m, v);
        if (v.z < 0) headPts.push(v.x, v.y, v.z); // the shaft is behind him: the face never comes near it
      }
    }
  }

  const n = Math.ceil((2 * o.half) / STEP);
  const rot = new Quaternion(), local = new Matrix(), p = new Vector3(), mid = new Vector3();
  const place = (x: number, tilt: number) => {
    Quaternion.RotationYawPitchRollToRef(0, tilt * DEG, o.roll * DEG, rot).multiplyInPlace(o.flip);
    Matrix.ComposeToRef(Vector3.OneReadOnly, rot, mid.set(x, o.y, 0), local);
  };
  /** The depth at which the shaft rests at its closest point, and what is left at the shoulder blades and the lower back. */
  const evaluate = (x: number, tilt: number) => {
    place(x, tilt);
    const ds: number[] = [], ys: number[] = [];
    let z = Infinity;
    for (let i = 0; i <= n; i++) {
      Vector3.TransformCoordinatesFromFloatsToRef(0, o.half - (2 * o.half * i) / n, 0, local, p);
      const r = reachAt(p.x, p.y);
      if (r === Infinity) continue;
      ds.push(r - p.z);
      ys.push(p.y);
      z = Math.min(z, r - p.z);
    }
    let blades = Infinity, lower = Infinity;
    for (let k = 0; k < ds.length; k++) {
      if (ys[k]! >= BLADES_Y) blades = Math.min(blades, ds[k]! - z);
      else lower = Math.min(lower, ds[k]! - z);
    }
    return { z, blades, lower };
  };
  /** Closest the shaft's surface comes to the head (m); stops early once it is under `stop`. */
  const headClearance = (x: number, tilt: number, z: number, stop = -Infinity): number => {
    place(x, tilt);
    const e0 = Vector3.TransformCoordinates(new Vector3(0, o.half, 0), local), e1 = Vector3.TransformCoordinates(new Vector3(0, -o.half, 0), local);
    e0.z += z;
    e1.z += z;
    const dx = e1.x - e0.x, dy = e1.y - e0.y, dz = e1.z - e0.z, l2 = dx * dx + dy * dy + dz * dz;
    let best = Infinity;
    for (let i = 0; i < headPts.length && best - o.radius >= stop; i += 3) {
      const px = headPts[i]! - e0.x, py = headPts[i + 1]! - e0.y, pz = headPts[i + 2]! - e0.z;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / l2));
      best = Math.min(best, Math.hypot(px - dx * t, py - dy * t, pz - dz * t));
    }
    return best - o.radius;
  };
  const depth = (x: number, tilt: number): number => {
    const z = evaluate(x, tilt).z;
    return Number.isFinite(z) ? z : o.zFallback;
  };
  const clears = (x: number, tilt: number): boolean => headClearance(x, tilt, depth(x, tilt), o.headClear) >= o.headClear;
  const carry = (x: number, tilt: number, contact: BackCarry["contact"]): BackCarry => {
    const e = evaluate(x, tilt), z = depth(x, tilt), headClear = headClearance(x, tilt, z);
    place(x, tilt);
    return { x, y: o.y, z, tilt, rotation: rot.clone(), contact, blades: e.blades, lower: e.lower, headClear };
  };
  /** The tilt at which the shaft rests on both the shoulder blades and the lower back (tilting the top end forward closes the blades and opens the lower back), or null. */
  const twoPoint = (x: number): number | null => {
    let lo = o.tilts[0], hi = o.tilts[1];
    const first = evaluate(x, lo), last = evaluate(x, hi);
    if (!(first.blades > first.lower) || !(last.blades < last.lower) || !Number.isFinite(first.blades) || !Number.isFinite(last.lower)) return null;
    for (let it = 0; it < 24; it++) {
      const t = (lo + hi) / 2, e = evaluate(x, t);
      if (e.blades > e.lower) lo = t;
      else hi = t;
    }
    return (lo + hi) / 2;
  };

  for (let k = 0; k <= Math.round(o.slide / CELL); k++) {
    const x = o.x - k * CELL, tilt = twoPoint(x);
    if (tilt !== null && clears(x, tilt)) return carry(x, tilt, "two-point");
  }
  // no place within the slide clears the head with both points resting: at the start place, the most forward tilt
  // (between the fallback and the two-point tilt) that still clears it: the shoulder blades as close as the head allows
  let lo = o.tiltFallback, hi = Math.max(o.tiltFallback, twoPoint(o.x) ?? o.tiltFallback);
  if (!clears(o.x, lo)) return carry(o.x, lo, "head-limited");
  for (let it = 0; it < 24; it++) {
    const t = (lo + hi) / 2;
    if (clears(o.x, t)) lo = t;
    else hi = t;
  }
  return carry(o.x, lo, "head-limited");
}

/**
 * The lowest point of a weapon, cheaply, every frame: its mesh vertices (deduplicated, in the weapon root's frame)
 * and their bounding sphere.
 */
export class LowestPoint {
  private readonly pts: Float32Array;
  private readonly cx: number;
  private readonly cy: number;
  private readonly cz: number;
  private readonly r: number;

  constructor(root: TransformNode) {
    freshChain(root);
    const pts = points(root, root.getWorldMatrix().clone().invert(), false);
    this.pts = new Float32Array(pts);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pts.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, pts[i + k]!);
        hi[k] = Math.max(hi[k]!, pts[i + k]!);
      }
    }
    const empty = pts.length === 0;
    this.cx = empty ? 0 : (lo[0]! + hi[0]!) / 2;
    this.cy = empty ? 0 : (lo[1]! + hi[1]!) / 2;
    this.cz = empty ? 0 : (lo[2]! + hi[2]!) / 2;
    let r = 0;
    for (let i = 0; i < pts.length; i += 3) r = Math.max(r, Math.hypot(pts[i]! - this.cx, pts[i + 1]! - this.cy, pts[i + 2]! - this.cz));
    this.r = r;
  }

  /** Whether every point lies at or above world height `y` with the root at world matrix `world`. */
  above(world: DeepImmutable<Matrix>, y: number): boolean {
    const m = world.m;
    const centre = this.cx * m[1]! + this.cy * m[5]! + this.cz * m[9]! + m[13]!;
    if (centre - this.r * Math.hypot(m[1]!, m[5]!, m[9]!) >= y) return true;
    const p = this.pts;
    for (let i = 0; i < p.length; i += 3) if (p[i]! * m[1]! + p[i + 1]! * m[5]! + p[i + 2]! * m[9]! + m[13]! < y) return false;
    return true;
  }

  /** World height of the lowest point with the root at world matrix `world`. */
  lowest(world: DeepImmutable<Matrix>): number {
    const m = world.m, p = this.pts;
    let low = Infinity;
    for (let i = 0; i < p.length; i += 3) low = Math.min(low, p[i]! * m[1]! + p[i + 1]! * m[5]! + p[i + 2]! * m[9]! + m[13]!);
    return low;
  }
}
