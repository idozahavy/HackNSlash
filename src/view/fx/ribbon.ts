import { Mesh, VertexBuffer, VertexData, type Color3, type ShaderMaterial, type Vector3 } from "@babylonjs/core";
import type { Stage } from "../stage";
import { trailMaterial } from "./shaders";

/**
 * Slash trail: a strip between two edges (blade base and tip) sampled newest-first. The mesh and its
 * buffers are allocated once; each frame rewrites the vertex data in place.
 */
export class Ribbon {
  readonly mesh: Mesh;
  readonly mat: ShaderMaterial;
  private readonly pos: Float32Array;
  private readonly uv: Float32Array;
  private n = 0;

  constructor(stage: Stage, name: string, private readonly max: number, core: Color3, edge: Color3, gain: number) {
    const scene = stage.scene;
    this.pos = new Float32Array(max * 2 * 3);
    this.uv = new Float32Array(max * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const m = (this.mesh = new Mesh(name, scene));
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.uvs = this.uv;
    vd.indices = idx;
    vd.applyToMesh(m, true);
    m.parent = stage.root;
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true; // bounds change every frame; skip culling instead of recomputing them
    m.material = this.mat = trailMaterial(scene, name + "M", core, edge, gain);
    stage.noGlow(m);
    m.setEnabled(false);
  }

  begin(): void {
    this.n = 0;
  }

  /** Adds the next older sample. */
  push(base: Vector3, tip: Vector3): void {
    if (this.n >= this.max) return;
    const o = this.n * 6;
    const p = this.pos;
    p[o] = base.x; p[o + 1] = base.y; p[o + 2] = base.z;
    p[o + 3] = tip.x; p[o + 4] = tip.y; p[o + 5] = tip.z;
    this.n++;
  }

  get count(): number {
    return this.n;
  }

  /** Uploads the samples; hides the ribbon when there is nothing to draw. */
  end(fade: number): void {
    const n = this.n;
    if (n < 2 || fade <= 0.001) {
      this.mesh.setEnabled(false);
      return;
    }
    const p = this.pos, uv = this.uv;
    // collapse unused samples onto the oldest one so they draw nothing
    for (let i = n; i < this.max; i++) for (let c = 0; c < 6; c++) p[i * 6 + c] = p[(n - 1) * 6 + c]!;
    for (let i = 0; i < this.max; i++) {
      const a = Math.min(1, i / (n - 1));
      uv[i * 4] = a; uv[i * 4 + 1] = 0; uv[i * 4 + 2] = a; uv[i * 4 + 3] = 1;
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, p, false, false);
    this.mesh.updateVerticesData(VertexBuffer.UVKind, uv, false, false);
    this.mat.setFloat("fade", fade);
    this.mesh.setEnabled(true);
  }
}
