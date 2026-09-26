import { Mesh, VertexBuffer, type Color4, type Vector3 } from "@babylonjs/core";
import type { Stage } from "../stage";
import { dotMaterial } from "./shaders";

/** Camera axes for billboarding, world space (unit vectors). */
export interface CamAxes {
  right: Vector3;
  up: Vector3;
  fwd: Vector3;
}

/**
 * Pooled CPU particles drawn as one mesh (one draw call for every spark on screen). Stepped by the
 * view's frame time, not Babylon's particle clock, so captures replay identically. Particles can
 * be round billboards or streaks stretched along their screen-space velocity.
 */
export class ParticleField {
  readonly mesh: Mesh;
  private n = 0;
  private drawn = 0;
  // structure of arrays, one slot per particle
  /** fy: the floor each particle skids on, looked up once at spawn (the field's terrain / a ruin top; 0 on the arena). */
  private readonly f: Record<"px" | "py" | "pz" | "vx" | "vy" | "vz" | "age" | "life" | "size" | "grow" | "stretch" | "grav" | "drag" | "fy", Float32Array>;
  private readonly c0: Float32Array;
  private readonly c1: Float32Array;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;

  constructor(private readonly stage: Stage, name: string, private readonly cap: number, additive: boolean) {
    const mk = () => new Float32Array(cap);
    this.f = { px: mk(), py: mk(), pz: mk(), vx: mk(), vy: mk(), vz: mk(), age: mk(), life: mk(), size: mk(), grow: mk(), stretch: mk(), grav: mk(), drag: mk(), fy: mk() };
    this.c0 = new Float32Array(cap * 4);
    this.c1 = new Float32Array(cap * 4);
    this.pos = new Float32Array(cap * 12);
    this.col = new Float32Array(cap * 16);
    const uv = new Float32Array(cap * 8);
    const idx = new Uint32Array(cap * 6);
    for (let i = 0; i < cap; i++) {
      uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
      const v = i * 4;
      idx.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
    }
    const m = (this.mesh = new Mesh(name, stage.scene));
    m.setVerticesData(VertexBuffer.PositionKind, this.pos, true);
    m.setVerticesData(VertexBuffer.UVKind, uv, false);
    m.setVerticesData(VertexBuffer.ColorKind, this.col, true, 4);
    m.setIndices(idx);
    m.parent = stage.root;
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true;
    m.material = dotMaterial(stage.scene, name + "M", additive);
    stage.noGlow(m);
    m.setEnabled(false);
  }

  get live(): number {
    return this.n;
  }

  /**
   * @param stretch streak length per m/s of screen velocity (0 = round dot)
   * @param grow size change over life (-0.6 = shrinks to 40%, 1 = doubles)
   */
  spawn(p: Vector3, v: Vector3, life: number, size: number, stretch: number, grav: number, drag: number, grow: number, c0: Color4, c1: Color4): void {
    if (this.n >= this.cap || life <= 0) return;
    const i = this.n++;
    const f = this.f;
    f.px[i] = p.x; f.py[i] = p.y; f.pz[i] = p.z;
    f.vx[i] = v.x; f.vy[i] = v.y; f.vz[i] = v.z;
    f.age[i] = 0; f.life[i] = life; f.size[i] = size; f.grow[i] = grow; f.stretch[i] = stretch; f.grav[i] = grav; f.drag[i] = drag;
    f.fy[i] = this.stage.ground.floorAt(p.x, p.z, p.y) + 0.02;
    const o = i * 4;
    this.c0[o] = c0.r; this.c0[o + 1] = c0.g; this.c0[o + 2] = c0.b; this.c0[o + 3] = c0.a;
    this.c1[o] = c1.r; this.c1[o + 1] = c1.g; this.c1[o + 2] = c1.b; this.c1[o + 3] = c1.a;
  }

  update(dt: number, cam: CamAxes): void {
    const f = this.f;
    // integrate; dead particles swap with the last live one
    for (let i = 0; i < this.n; ) {
      f.age[i]! += dt;
      if (f.age[i]! >= f.life[i]!) { this.kill(i); continue; }
      const k = Math.exp(-f.drag[i]! * dt);
      f.vx[i]! *= k; f.vz[i]! *= k;
      f.vy[i] = f.vy[i]! * k - f.grav[i]! * dt;
      f.px[i]! += f.vx[i]! * dt; f.py[i]! += f.vy[i]! * dt; f.pz[i]! += f.vz[i]! * dt;
      if (f.py[i]! < f.fy[i]! && f.vy[i]! < 0) { f.py[i] = f.fy[i]!; f.vy[i] = -f.vy[i]! * 0.3; f.vx[i]! *= 0.6; f.vz[i]! *= 0.6; } // skid on the floor
      i++;
    }
    this.write(cam);
  }

  private kill(i: number): void {
    const j = --this.n;
    if (i === j) return;
    const f = this.f;
    for (const k in f) { const a = f[k as keyof typeof f]; a[i] = a[j]!; }
    this.c0.copyWithin(i * 4, j * 4, j * 4 + 4);
    this.c1.copyWithin(i * 4, j * 4, j * 4 + 4);
  }

  private write(cam: CamAxes): void {
    const n = this.n;
    if (n === 0 && this.drawn === 0) {
      this.mesh.setEnabled(false);
      return;
    }
    const f = this.f, P = this.pos, C = this.col;
    const R = cam.right, U = cam.up, F = cam.fwd;
    for (let i = 0; i < n; i++) {
      const t = f.age[i]! / f.life[i]!;
      const s = f.size[i]! * Math.max(0.05, 1 + f.grow[i]! * t) * 0.5;
      const x = f.px[i]!, y = f.py[i]!, z = f.pz[i]!;
      const o = i * 12;
      const st = f.stretch[i]!;
      let ax = 0, ay = 0, az = 0, L = 0;
      if (st > 0) {
        // velocity across the screen: drop the part along the view direction
        const vx = f.vx[i]!, vy = f.vy[i]!, vz = f.vz[i]!;
        const d = vx * F.x + vy * F.y + vz * F.z;
        ax = vx - F.x * d; ay = vy - F.y * d; az = vz - F.z * d;
        L = Math.hypot(ax, ay, az);
      }
      if (L > 1e-3) {
        ax /= L; ay /= L; az /= L;
        // side = axis x forward (unit, both are unit and perpendicular)
        const sx = (ay * F.z - az * F.y) * s, sy = (az * F.x - ax * F.z) * s, sz = (ax * F.y - ay * F.x) * s;
        const head = s, tail = s + L * st;
        const hx = x + ax * head, hy = y + ay * head, hz = z + az * head;
        const tx = x - ax * tail, ty = y - ay * tail, tz = z - az * tail;
        P[o] = tx - sx; P[o + 1] = ty - sy; P[o + 2] = tz - sz;
        P[o + 3] = tx + sx; P[o + 4] = ty + sy; P[o + 5] = tz + sz;
        P[o + 6] = hx + sx; P[o + 7] = hy + sy; P[o + 8] = hz + sz;
        P[o + 9] = hx - sx; P[o + 10] = hy - sy; P[o + 11] = hz - sz;
      } else {
        const rx = R.x * s, ry = R.y * s, rz = R.z * s, ux = U.x * s, uy = U.y * s, uz = U.z * s;
        P[o] = x - rx - ux; P[o + 1] = y - ry - uy; P[o + 2] = z - rz - uz;
        P[o + 3] = x + rx - ux; P[o + 4] = y + ry - uy; P[o + 5] = z + rz - uz;
        P[o + 6] = x + rx + ux; P[o + 7] = y + ry + uy; P[o + 8] = z + rz + uz;
        P[o + 9] = x - rx + ux; P[o + 10] = y - ry + uy; P[o + 11] = z - rz + uz;
      }
      const c = i * 4, q = i * 16;
      const r = this.c0[c]! + (this.c1[c]! - this.c0[c]!) * t;
      const g = this.c0[c + 1]! + (this.c1[c + 1]! - this.c0[c + 1]!) * t;
      const b = this.c0[c + 2]! + (this.c1[c + 2]! - this.c0[c + 2]!) * t;
      const a = this.c0[c + 3]! + (this.c1[c + 3]! - this.c0[c + 3]!) * t;
      for (let v = 0; v < 4; v++) { C[q + v * 4] = r; C[q + v * 4 + 1] = g; C[q + v * 4 + 2] = b; C[q + v * 4 + 3] = a; }
    }
    // quads that died since the last upload collapse to nothing
    if (this.drawn > n) P.fill(0, n * 12, this.drawn * 12);
    this.drawn = n;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, P, false, false);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, C, false, false);
    this.mesh.setEnabled(n > 0);
  }

  clear(): void {
    this.n = 0;
  }
}
