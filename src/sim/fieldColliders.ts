import { Mesh, MeshBuilder, PhysicsAggregate, PhysicsShapeType, TransformNode, VertexData, type Scene } from "@babylonjs/core";
import { FIELD_BOUNDS, FIELD_SIZE, heightAt, PILLARS, RUIN_WALLS, STAIRS, TOWER, type PillarDef, type StepDef, type TowerDef, type WallSeg } from "./terrain";

/** Terrain collider mesh grid resolution (segments per side). ~2 m quads: fine enough for hills and the riverbed. */
export const TERRAIN_GRID = 96;

/**
 * Builds the terrain ground mesh (shared by the sim collider and the view, so they always agree).
 * `colorAt`: when given, fills a vertex-color buffer (view/field.ts blends grass / dirt / riverbed);
 * the sim's own (invisible) instance never passes it.
 */
export function buildTerrainMesh(scene: Scene, name = "fieldGround", colorAt?: (x: number, z: number) => readonly [number, number, number, number]): Mesh {
  const mesh = new Mesh(name, scene);
  const seg = TERRAIN_GRID;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] | undefined = colorAt ? [] : undefined;
  for (let j = 0; j <= seg; j++) {
    for (let i = 0; i <= seg; i++) {
      const x = -FIELD_SIZE / 2 + (i / seg) * FIELD_SIZE;
      const z = -FIELD_SIZE / 2 + (j / seg) * FIELD_SIZE;
      positions.push(x, heightAt(x, z), z);
      uvs.push((i / seg) * 24, (j / seg) * 24);
      if (colorAt && colors) colors.push(...colorAt(x, z));
    }
  }
  const indices: number[] = [];
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  if (colors) vd.colors = colors;
  vd.applyToMesh(mesh, true);
  return mesh;
}

/**
 * Invisible static collision for the field scene: a real Havok mesh collider under the terrain (hills,
 * riverbed), a tall soft boundary ring so nothing can walk or fly out, and boxes for the ruined walls,
 * pillars, stair steps and the climbable tower. Owned by the sim, never rendered (the view builds its
 * own matching visual meshes from the same `terrain.ts` data in view/field.ts).
 */
export function buildFieldColliders(scene: Scene): { root: TransformNode; ground: Mesh } {
  const root = new TransformNode("fieldColliders", scene);
  const ground = buildTerrainMesh(scene);
  prep(ground, root);
  new PhysicsAggregate(ground, PhysicsShapeType.MESH, { mass: 0, friction: 0.85 }, scene);

  const segments = 56;
  const segLen = (2 * Math.PI * (FIELD_BOUNDS + 1)) / segments + 0.5;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const x = Math.sin(a) * (FIELD_BOUNDS + 1), z = Math.cos(a) * (FIELD_BOUNDS + 1);
    const wall = MeshBuilder.CreateBox("fieldBoundCol", { width: segLen, height: 44, depth: 1.4 }, scene);
    wall.position.set(x, heightAt(x, z) + 20, z);
    wall.rotation.y = a;
    prep(wall, root);
    new PhysicsAggregate(wall, PhysicsShapeType.BOX, { mass: 0, friction: 0 }, scene);
  }

  for (const w of RUIN_WALLS) buildWall(scene, root, w);
  for (const p of PILLARS) buildPillar(scene, root, p);
  for (const s of STAIRS) buildStep(scene, root, s);
  buildTower(scene, root, TOWER);

  return { root, ground };
}

function buildWall(scene: Scene, root: TransformNode, w: WallSeg): void {
  const baseY = heightAt(w.x, w.z);
  const box = MeshBuilder.CreateBox("ruinWallCol", { width: w.length, height: w.height, depth: w.thick }, scene);
  box.position.set(w.x, baseY + w.height / 2, w.z);
  box.rotation.y = w.yaw;
  prep(box, root);
  new PhysicsAggregate(box, PhysicsShapeType.BOX, { mass: 0, friction: 0.9 }, scene);
}

function buildPillar(scene: Scene, root: TransformNode, p: PillarDef): void {
  const baseY = heightAt(p.x, p.z);
  // a square box collider under a round visual mesh: cheap and plenty accurate for a 0.55 m pillar
  const box = MeshBuilder.CreateBox("pillarCol", { width: p.radius * 2, height: p.height, depth: p.radius * 2 }, scene);
  box.position.set(p.x, baseY + p.height / 2, p.z);
  prep(box, root);
  new PhysicsAggregate(box, PhysicsShapeType.BOX, { mass: 0, friction: 0.9 }, scene);
}

function buildStep(scene: Scene, root: TransformNode, s: StepDef): void {
  const baseY = heightAt(s.x, s.z);
  const box = MeshBuilder.CreateBox("stairCol", { width: s.width, height: s.height, depth: s.depth }, scene);
  box.position.set(s.x, baseY + s.height / 2, s.z);
  box.rotation.y = s.yaw;
  prep(box, root);
  new PhysicsAggregate(box, PhysicsShapeType.BOX, { mass: 0, friction: 0.9 }, scene);
}

/** The tower shaft (a solid square pillar) plus a ledge collar every `ledgeEvery` metres to grab and climb. */
function buildTower(scene: Scene, root: TransformNode, t: TowerDef): void {
  const baseY = heightAt(t.x, t.z);
  const shaft = MeshBuilder.CreateBox("towerCol", { width: t.half * 2, height: t.height, depth: t.half * 2 }, scene);
  shaft.position.set(t.x, baseY + t.height / 2, t.z);
  prep(shaft, root);
  new PhysicsAggregate(shaft, PhysicsShapeType.BOX, { mass: 0, friction: 0.9 }, scene);

  for (let y = t.ledgeFirst; y < t.height; y += t.ledgeEvery) {
    const outer = t.half * 2 + t.ledgeOut * 2;
    const collar = MeshBuilder.CreateBox("towerLedgeCol", { width: outer, height: t.ledgeThick, depth: outer }, scene);
    collar.position.set(t.x, baseY + y, t.z);
    prep(collar, root);
    new PhysicsAggregate(collar, PhysicsShapeType.BOX, { mass: 0, friction: 0.9 }, scene);
  }
  // the top platform: a small roof to finish the climb on
  const top = MeshBuilder.CreateBox("towerTopCol", { width: t.half * 2 + 0.6, height: 0.4, depth: t.half * 2 + 0.6 }, scene);
  top.position.set(t.x, baseY + t.height, t.z);
  prep(top, root);
  new PhysicsAggregate(top, PhysicsShapeType.BOX, { mass: 0, friction: 0.9 }, scene);
}

function prep(mesh: Mesh, root: TransformNode): void {
  mesh.parent = root;
  mesh.isVisible = false;
  mesh.isPickable = false;
}
