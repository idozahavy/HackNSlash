import { Mesh, MeshBuilder, TransformNode, VertexData, type Material, type Scene, type StandardMaterial } from "@babylonjs/core";
import { anchorAt, modelMaterials, nodeMeshes } from "../models/modelMeshes";
import type { Stage } from "../stage";

/**
 * The scythe (round 9), built from primitives plus two extruded crescents. Local frame like the sword's:
 * the grip (right fist) at the origin, the shaft along -y (it continues the forearm line, so aiming the arm
 * aims the shaft), the blade leaving the head along +x (the rig's edge hints turn +x toward the swing, so
 * the blade leads every sweep) and curving back toward the hands; its concave inner side is the cutting
 * edge. The left hand's two-handed grip sits SCYTHE.gripL up the shaft (+y, toward the butt).
 */
export const SCYTHE = {
  /** Shaft from the right fist to the head (m); the butt sticks out `butt` m behind the fist. */
  head: 1.72,
  butt: 0.46,
  /** Shaft thickness (m; design/models/contract.json scythe: "shaft 0.062 thick"). */
  shaft: 0.062,
  /** Where the left hand grips (m up the shaft from the right fist, toward the butt). */
  gripL: 0.4,
  /** Blade: how far it reaches out from the shaft and how far its tip curls back toward the hands. */
  reach: 1.05,
  curl: 0.4,
  thickness: 0.05,
} as const;

type P2 = [number, number];

/** Quadratic Bezier point. */
function bez(a: P2, c: P2, b: P2, t: number): P2 {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

/**
 * A flat-shaded solid band between two curves in the local xy plane (outer[i] -> inner[i]), `depth` m
 * thick along z: both faces plus the two rims. Used for the crescent blade and its glowing edge strip.
 */
function band(name: string, scene: Scene, outer: P2[], inner: P2[], depth: number): Mesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const h = depth / 2;
  const quad = (a: number[], b: number[], c: number[], d: number[]) => {
    const i = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    // a -> d -> c -> b: the corners below are listed the other way round, which built the band inside out (inward
    // normals, the far faces drawn); the ink outline's inverted hull needs outward faces (src/view/inkOutline.ts)
    idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  };
  for (let k = 0; k < outer.length - 1; k++) {
    const o0 = outer[k]!, o1 = outer[k + 1]!, i0 = inner[k]!, i1 = inner[k + 1]!;
    quad([o0[0], o0[1], h], [o1[0], o1[1], h], [i1[0], i1[1], h], [i0[0], i0[1], h]); // front
    quad([i0[0], i0[1], -h], [i1[0], i1[1], -h], [o1[0], o1[1], -h], [o0[0], o0[1], -h]); // back
    quad([o0[0], o0[1], -h], [o1[0], o1[1], -h], [o1[0], o1[1], h], [o0[0], o0[1], h]); // outer rim
    quad([i0[0], i0[1], h], [i1[0], i1[1], h], [i1[0], i1[1], -h], [i0[0], i0[1], -h]); // inner rim
  }
  // root cap
  const o = outer[0]!, i = inner[0]!;
  quad([o[0], o[1], h], [i[0], i[1], h], [i[0], i[1], -h], [o[0], o[1], -h]);
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  const normals: number[] = [];
  VertexData.ComputeNormals(pos, idx, normals);
  vd.normals = normals;
  const m = new Mesh(name, scene);
  vd.applyToMesh(m);
  m.convertToFlatShadedMesh();
  return m;
}

export interface ScytheParts {
  root: TransformNode;
  /** Trail anchors (the band the crescent trail sweeps): the blade root and its outer belly. */
  base: TransformNode;
  tip: TransformNode;
  /** The glowing cutting edge (the hero rig drives its colour with the sword's edge glow). */
  edge: StandardMaterial;
  /** Where the left hand grips, m up the shaft from the right fist (SCYTHE.gripL, or scythe.glb's gripL anchor). */
  gripL: number;
}

/** Trail anchors in the scythe's frame: radial (shaft -> head), sweeping the outer ~0.9 m of the reach. contract.json (scythe) mirrors these. */
export const SCYTHE_ANCHORS = {
  trailBase: [0, -SCYTHE.head + 0.85, 0],
  trailTip: [0.3, -SCYTHE.head - 0.16, 0],
  gripL: [0, SCYTHE.gripL, 0],
} as const;

/**
 * Builds one scythe under a new root node. `hero` = the one in the hero's hand (casts shadows, outlined);
 * the thrown copy skips shadows. Materials are named per `name` so each copy can be tinted on its own.
 * With scythe.glb (design/models/README.md) its parts replace the primitives; the glow strip is `edge`.
 */
export function buildScythe(stage: Stage, name: string, o: { shadow?: boolean; edgeGlow?: number } = {}): ScytheParts {
  const { scene, look } = stage;
  const root = new TransformNode(name, scene);
  const shadow = o.shadow !== false;
  const S = SCYTHE;
  const edge = stage.emissive(name + "EdgeM", look.hero.glow, o.edgeGlow ?? 0.25);
  const base = new TransformNode(name + "TrailBase", scene);
  base.parent = root;
  const tipN = new TransformNode(name + "TrailTip", scene);
  tipN.parent = root;
  const sm = stage.models.get("scythe");
  if (sm) {
    nodeMeshes(stage, sm, "scythe", root, name, modelMaterials(stage, name, sm, () => edge), { shadow: (m) => shadow && !m.glow });
    base.position.set(...anchorAt(sm, "trailBase", SCYTHE_ANCHORS.trailBase));
    tipN.position.set(...anchorAt(sm, "trailTip", SCYTHE_ANCHORS.trailTip));
    return { root, base, tip: tipN, edge, gripL: anchorAt(sm, "gripL", SCYTHE_ANCHORS.gripL)[1] };
  }
  base.position.set(...SCYTHE_ANCHORS.trailBase);
  tipN.position.set(...SCYTHE_ANCHORS.trailTip);
  const mk = <T extends Mesh>(m: T, mat: Material, pos: [number, number, number], outline = true): T => {
    m.parent = root;
    m.material = mat;
    m.position.set(...pos);
    m.isPickable = false;
    if (outline) stage.outline(m);
    if (shadow) stage.caster(m);
    return m;
  };
  const shaftMat = stage.mat(name + "ShaftM", "#2c2531", { spec: 0.35, power: 40 });
  const trim = stage.mat(name + "TrimM", look.hero.trim, { spec: 0.7, power: 90 });
  const steel = stage.mat(name + "BladeM", "#dfe4ef", { spec: 0.9, power: 120, rimScale: 0.45 });
  // shaft (snath): butt cap, two grip wraps (right fist at 0, left hand up the shaft), a collar at the head
  const len = S.head + S.butt;
  mk(MeshBuilder.CreateCylinder(name + "Shaft", { diameter: S.shaft, height: len, tessellation: 8 }, scene), shaftMat, [0, (S.butt - S.head) / 2, 0]);
  // the trim (butt cap, two grip wraps, head collar, a short counter-spike opposite the blade for a readable
  // head silhouette) is merged into one mesh: one draw instead of five per pass (perf: draw calls)
  const part = (m: Mesh, pos: [number, number, number]) => { m.position.set(...pos); return m; };
  const spike = part(MeshBuilder.CreateCylinder(name + "Spike", { diameterTop: 0, diameterBottom: 0.08, height: 0.26, tessellation: 4 }, scene), [-0.14, -S.head - 0.02, 0]);
  spike.rotation.z = -Math.PI / 2 - 0.35;
  spike.scaling.z = 0.4;
  const trimMesh = Mesh.MergeMeshes([
    part(MeshBuilder.CreateCylinder(name + "Butt", { diameterTop: 0.1, diameterBottom: 0.07, height: 0.09, tessellation: 8 }, scene), [0, S.butt + 0.02, 0]),
    part(MeshBuilder.CreateCylinder(name + "WrapR", { diameter: 0.078, height: 0.13, tessellation: 8 }, scene), [0, 0.02, 0]),
    part(MeshBuilder.CreateCylinder(name + "WrapL", { diameter: 0.078, height: 0.13, tessellation: 8 }, scene), [0, S.gripL, 0]),
    part(MeshBuilder.CreateBox(name + "Collar", { width: 0.13, height: 0.2, depth: 0.09 }, scene), [0.02, -S.head + 0.02, 0]),
    spike,
  ], true)!;
  trimMesh.name = name + "Trim";
  mk(trimMesh, trim, [0, 0, 0]);
  // the crescent: spine (convex back) and edge (concave, cutting) meet at the tip, which curls back toward the hands
  const y0 = -S.head;
  const tip: P2 = [S.reach, y0 + S.curl];
  const spine: P2[] = [], cut: P2[] = [], glowIn: P2[] = [];
  const N = 14;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const sp = bez([-0.03, y0 - 0.09], [0.58, y0 - 0.36], tip, t);
    const ed = bez([0.02, y0 + 0.19], [0.5, y0 + 0.02], tip, t);
    spine.push(sp);
    cut.push(ed);
    // the glow strip: the inner 22% of the blade's width along the cutting edge
    glowIn.push([ed[0] + (sp[0] - ed[0]) * 0.22, ed[1] + (sp[1] - ed[1]) * 0.22]);
  }
  mk(band(name + "Blade", scene, spine, cut, S.thickness), steel, [0, 0, 0]);
  mk(band(name + "Edge", scene, glowIn, cut, S.thickness * 1.5), edge, [0, 0, 0], false);
  // the trail anchors run radially (shaft -> head, SCYTHE_ANCHORS): the blade itself points along the swing, so
  // a band along it would collapse to a line; this one sweeps the outer reach as a wide crescent
  return { root, base, tip: tipN, edge, gripL: S.gripL };
}
