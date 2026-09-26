import { Mesh, VertexBuffer, type Color3, type ShaderMaterial, type Vector3 } from "@babylonjs/core";
import type { Stage } from "../stage";
import type { CamAxes } from "./particles";
import { beamMaterial } from "./shaders";

/**
 * A straight glowing strip from `a` to `b` that always faces the camera (laser sights, bullet
 * tracers). Four vertices rewritten in place each frame; one draw call.
 */
export class Beam {
  readonly mesh: Mesh;
  readonly mat: ShaderMaterial;
  private readonly pos = new Float32Array(12);

  constructor(stage: Stage, name: string, core: Color3, edge: Color3) {
    const m = (this.mesh = new Mesh(name, stage.scene));
    m.setVerticesData(VertexBuffer.PositionKind, this.pos, true);
    m.setVerticesData(VertexBuffer.UVKind, [0, 0, 0, 1, 1, 1, 1, 0], false);
    m.setIndices([0, 1, 2, 0, 2, 3]);
    m.parent = stage.root;
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true;
    m.material = this.mat = beamMaterial(stage.scene, name + "M", core, edge);
    stage.noGlow(m);
    m.setEnabled(false);
  }

  /** Shows the beam from a to b, `width` metres across, with brightness `fade`. */
  set(a: Vector3, b: Vector3, width: number, fade: number, cam: CamAxes): void {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const F = cam.fwd;
    // side = along x view direction, so the strip turns its face to the camera
    let sx = dy * F.z - dz * F.y, sy = dz * F.x - dx * F.z, sz = dx * F.y - dy * F.x;
    const l = Math.hypot(sx, sy, sz);
    if (l < 1e-6) { sx = cam.up.x; sy = cam.up.y; sz = cam.up.z; }
    else { sx /= l; sy /= l; sz /= l; }
    const h = width / 2, p = this.pos;
    p[0] = a.x - sx * h; p[1] = a.y - sy * h; p[2] = a.z - sz * h;
    p[3] = a.x + sx * h; p[4] = a.y + sy * h; p[5] = a.z + sz * h;
    p[6] = b.x + sx * h; p[7] = b.y + sy * h; p[8] = b.z + sz * h;
    p[9] = b.x - sx * h; p[10] = b.y - sy * h; p[11] = b.z - sz * h;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, p, false, false);
    this.mat.setFloat("fade", fade);
    this.mesh.setEnabled(fade > 0.001);
  }

  hide(): void {
    this.mesh.setEnabled(false);
  }
}
