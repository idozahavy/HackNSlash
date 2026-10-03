import { Mesh, MeshBuilder, PhysicsAggregate, PhysicsShapeType, TransformNode, VertexData, type Scene } from "@babylonjs/core";
import { ignoreBodies } from "./arenaColliders";
import { FIELD_SEALS, FIELD_SOLIDS, type Solid } from "./ground";
import { FIELD_HALF, GRID_CELLS, GRID_STEP, HEIGHT_GRID } from "./terrain";

/** Terrain collider mesh resolution (segments per side): exactly the height grid, 1 m quads. */
export const TERRAIN_GRID = GRID_CELLS;

/** How far below its doorway an open seal's collider is parked (m): out of every ray, shape cast and body. */
const PARKED = 400;

/**
 * Builds the terrain collider mesh from the height grid (terrain.ts HEIGHT_GRID), with the same two
 * triangles per cell that heightAt interpolates, so the floor API and the hero's physics agree exactly.
 */
export function buildTerrainMesh(scene: Scene, name = "fieldGround"): Mesh {
  const mesh = new Mesh(name, scene);
  const seg = TERRAIN_GRID, n = seg + 1;
  const positions = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      positions[k * 3] = -FIELD_HALF + i * GRID_STEP;
      positions[k * 3 + 1] = HEIGHT_GRID[k]!;
      positions[k * 3 + 2] = -FIELD_HALF + j * GRID_STEP;
    }
  }
  const indices = new Uint32Array(seg * seg * 6);
  let p = 0;
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      indices[p++] = a; indices[p++] = b; indices[p++] = c;
      indices[p++] = b; indices[p++] = d; indices[p++] = c;
    }
  }
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  return mesh;
}

/** The field's static Havok world, plus the zone seals' colliders (one box per FIELD_SEALS entry, parked while open). */
export interface FieldColliders {
  root: TransformNode;
  ground: Mesh;
  /** Closes (in place across its doorway) or opens (parked far below) seal `i`'s collider; the physics step applies it. */
  setSeal(i: number, closed: boolean): void;
}

/**
 * Invisible static collision for the field scene: a real Havok mesh collider under the terrain (hills,
 * valley, the mountains behind the rim) and one box per FIELD_SOLIDS entry (ruined walls, the wall walk,
 * pillars, stair steps, the tower and its climbing blocks, the landmarks, the courtyards, the rim
 * cliffs). Seal boxes start parked; `setSeal` moves them into their doorways and back (the physics step
 * teleports them: `disablePreStep = false`). Owned by the sim, never rendered (the view builds its own
 * matching visual meshes from the same data). FIELD_SOLIDS is also what sim/ground.ts answers floor /
 * wall queries from, so bodies that are not on Havok (enemies, projectiles) agree with what the hero
 * collides with.
 */
export function buildFieldColliders(scene: Scene): FieldColliders {
  const root = new TransformNode("fieldColliders", scene);
  const ground = buildTerrainMesh(scene);
  prep(ground, root);
  ignoreBodies(new PhysicsAggregate(ground, PhysicsShapeType.MESH, { mass: 0, friction: 0.85 }, scene));

  const seals: { mesh: Mesh; y: number }[] = [];
  for (const sd of FIELD_SOLIDS) {
    const parked = sd.seal !== undefined;
    const box = buildSolid(scene, root, sd, parked ? PARKED : 0);
    if (parked) {
      seals[sd.seal!] = { mesh: box.mesh, y: (sd.y0 + sd.y1) / 2 };
      box.agg.body.disablePreStep = false;
    }
  }
  if (seals.length !== FIELD_SEALS.length) throw new Error("field seals out of sync with FIELD_SOLIDS");
  return {
    root,
    ground,
    setSeal(i, closed) {
      const s = seals[i];
      if (s) s.mesh.position.y = closed ? s.y : s.y - PARKED;
    },
  };
}

function buildSolid(scene: Scene, root: TransformNode, sd: Solid, drop: number): { mesh: Mesh; agg: PhysicsAggregate } {
  const h = sd.y1 - sd.y0;
  // a round solid (a tree trunk) is an upright cylinder, every other one a box
  const mesh = sd.round
    ? MeshBuilder.CreateCylinder(`${sd.kind}Col`, { diameter: sd.hx * 2, height: h, tessellation: 12 }, scene)
    : MeshBuilder.CreateBox(`${sd.kind}Col`, { width: sd.hx * 2, height: h, depth: sd.hz * 2 }, scene);
  mesh.position.set(sd.x, (sd.y0 + sd.y1) / 2 - drop, sd.z);
  mesh.rotation.y = sd.yaw;
  prep(mesh, root);
  const shape = sd.round ? PhysicsShapeType.CYLINDER : PhysicsShapeType.BOX;
  const agg = ignoreBodies(new PhysicsAggregate(mesh, shape, { mass: 0, friction: sd.kind === "cliff" || sd.kind === "seal" ? 0 : 0.9 }, scene));
  return { mesh, agg };
}

function prep(mesh: Mesh, root: TransformNode): void {
  mesh.parent = root;
  mesh.isVisible = false;
  mesh.isPickable = false;
}
