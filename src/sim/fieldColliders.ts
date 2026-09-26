import { Mesh, MeshBuilder, PhysicsAggregate, PhysicsShapeType, TransformNode, VertexData, type Scene } from "@babylonjs/core";
import { FIELD_SOLIDS, type Solid } from "./ground";
import { FIELD_BOUNDS, FIELD_SIZE, heightAt } from "./terrain";

/** Terrain collider mesh grid resolution (segments per side). ~2 m quads: fine enough for hills and the riverbed. */
export const TERRAIN_GRID = 96;

/**
 * Builds the terrain collider mesh from heightAt (the view draws its own finer, coloured heightfield from
 * the same function in view/field.ts; sim/ground.ts answers floor queries from heightAt directly).
 */
export function buildTerrainMesh(scene: Scene, name = "fieldGround"): Mesh {
  const mesh = new Mesh(name, scene);
  const seg = TERRAIN_GRID;
  const positions: number[] = [];
  for (let j = 0; j <= seg; j++) {
    for (let i = 0; i <= seg; i++) {
      const x = -FIELD_SIZE / 2 + (i / seg) * FIELD_SIZE;
      const z = -FIELD_SIZE / 2 + (j / seg) * FIELD_SIZE;
      positions.push(x, heightAt(x, z), z);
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
  vd.applyToMesh(mesh, true);
  return mesh;
}

/**
 * Invisible static collision for the field scene: a real Havok mesh collider under the terrain (hills,
 * riverbed), a tall soft boundary ring so nothing can walk or fly out, and one box per FIELD_SOLIDS entry
 * (ruined walls, the wall walk, pillars, stair steps, the tower and its climbing blocks). Owned by the
 * sim, never rendered (the view builds its own matching visual meshes from the same terrain.ts data in
 * view/field.ts). FIELD_SOLIDS is also what sim/ground.ts answers floor / wall queries from, so bodies
 * that are not on Havok (enemies, projectiles) agree with what the hero collides with.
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

  for (const sd of FIELD_SOLIDS) buildSolid(scene, root, sd);
  return { root, ground };
}

function buildSolid(scene: Scene, root: TransformNode, sd: Solid): void {
  const box = MeshBuilder.CreateBox(`${sd.kind}Col`, { width: sd.hx * 2, height: sd.y1 - sd.y0, depth: sd.hz * 2 }, scene);
  box.position.set(sd.x, (sd.y0 + sd.y1) / 2, sd.z);
  box.rotation.y = sd.yaw;
  prep(box, root);
  new PhysicsAggregate(box, PhysicsShapeType.BOX, { mass: 0, friction: 0.9 }, scene);
}

function prep(mesh: Mesh, root: TransformNode): void {
  mesh.parent = root;
  mesh.isVisible = false;
  mesh.isPickable = false;
}
