import { Mesh, VertexData, type Color3, type ShaderMaterial, type Vector3 } from "@babylonjs/core";
import { layOnGround } from "../groundFx";
import type { Stage } from "../stage";
import { arcMaterial, arcMesh } from "./shaders";

interface Wave {
  disc: Mesh;
  wall: Mesh;
  discMat: ShaderMaterial;
  wallMat: ShaderMaterial;
  t: number;
  life: number;
  radius: number;
  height: number;
  gain: number;
}

export interface WaveOpts {
  /** Final radius (m): match the hit's reach so the wave reads as what knocked everyone back. */
  radius: number;
  /** Seconds to expand and fade. */
  life: number;
  /** Height of the light wall at the front (m); 0 = a floor ring only. */
  height?: number;
  gain?: number;
}

const POOL = 4;

/**
 * Ground shockwave (round 9 heavies, burst escape, grapple slams): a wide ring racing out along the floor
 * with a low wall of light standing at its front, both expanding fast (ease-out) and fading. Unlike the
 * camera-facing / thin floor rings in Vfx, it has height, so it reads from a low camera and in a still frame.
 * Pooled; the meshes are built once per look.
 */
export class Shockwaves {
  private readonly waves: Wave[] = [];
  private next = 0;

  constructor(private readonly stage: Stage, core: Color3, edge: Color3) {
    for (let i = 0; i < POOL; i++) {
      const disc = arcMesh(stage.scene, "shockDisc", 0.62, 1, -180, 180, 64, "xz");
      const wall = wallMesh(stage, "shockWall", 64);
      const discMat = arcMaterial(stage.scene, "shockDiscM" + i, core, edge);
      const wallMat = arcMaterial(stage.scene, "shockWallM" + i, core, edge);
      for (const [m, mat] of [[disc, discMat], [wall, wallMat]] as const) {
        m.parent = stage.root;
        m.material = mat;
        m.isPickable = false;
        m.alwaysSelectAsActiveMesh = true;
        stage.noGlow(m);
        m.setEnabled(false);
      }
      this.waves.push({ disc, wall, discMat, wallMat, t: 0, life: 1, radius: 1, height: 0, gain: 2 });
    }
  }

  /**
   * A wave from `at` (its y is the floor under the source). Within 0.6 m of the floor there it is laid on it,
   * tilted to a slope (the field; a ruin top stays level); higher up (a burst in the air) it stays level at `at`.
   */
  start(at: Vector3, o: WaveOpts): void {
    const w = this.waves[this.next]!;
    this.next = (this.next + 1) % POOL;
    w.t = 0;
    w.life = o.life;
    w.radius = o.radius;
    w.height = o.height ?? 0;
    w.gain = o.gain ?? 2.4;
    const ground = this.stage.ground;
    if (at.y - ground.floorAt(at.x, at.z, at.y + 0.3) < 0.6) {
      layOnGround(w.disc, ground, at.x, at.y, at.z, 0.04);
      layOnGround(w.wall, ground, at.x, at.y, at.z, 0.02);
    } else {
      w.disc.rotationQuaternion = w.wall.rotationQuaternion = null;
      w.disc.position.set(at.x, at.y + 0.04, at.z);
      w.wall.position.set(at.x, at.y + 0.02, at.z);
    }
    w.disc.setEnabled(true);
    w.wall.setEnabled(w.height > 0);
    this.apply(w);
  }

  update(dt: number): void {
    for (const w of this.waves) {
      if (!w.disc.isEnabled()) continue;
      w.t += dt;
      if (w.t >= w.life) {
        w.disc.setEnabled(false);
        w.wall.setEnabled(false);
        continue;
      }
      this.apply(w);
    }
  }

  clear(): void {
    for (const w of this.waves) {
      w.disc.setEnabled(false);
      w.wall.setEnabled(false);
    }
  }

  private apply(w: Wave): void {
    const k = Math.min(1, w.t / w.life);
    const grow = 1 - (1 - k) ** 3;
    const r = 0.35 + grow * (w.radius - 0.35);
    const fade = (1 - k) ** 1.6;
    w.disc.scaling.set(r, 1, r);
    w.discMat.setFloat("fade", fade);
    w.discMat.setFloat("gain", w.gain);
    if (w.height > 0) {
      // the wall is tallest as it leaves and sinks while it spreads
      w.wall.scaling.set(r, w.height * (1 - 0.65 * k), r);
      w.wallMat.setFloat("fade", fade);
      w.wallMat.setFloat("gain", w.gain * 0.8);
    }
  }
}

/** An open cylinder band of radius 1 and height 1; uv.y = 1 at the floor (the bright edge), 0 at the top. */
function wallMesh(stage: Stage, name: string, seg: number): Mesh {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const s = i / seg, a = s * Math.PI * 2;
    const x = Math.sin(a), z = Math.cos(a);
    pos.push(x, 0, z, x, 1, z);
    uv.push(s, 1, s, 0);
    if (i < seg) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const m = new Mesh(name, stage.scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.uvs = uv;
  vd.indices = idx;
  vd.applyToMesh(m);
  return m;
}
