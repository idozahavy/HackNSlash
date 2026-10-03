import { Matrix, Quaternion, TransformNode, Vector3, type Color3, type Mesh, type Observer, type Scene, type StandardMaterial } from "@babylonjs/core";
import { FLASH_BUFFER } from "./instanceFlash";

/**
 * Enemy skin parts drawn as THIN instances (perf/state.md PERF-015, the 100+ enemy request).
 *
 * PERF-007 drew every rig's skin part as an InstancedMesh of the kind's part source: one draw per part, but Babylon
 * still evaluated each InstancedMesh as a scene mesh every frame (world matrix with its parent-sync checks, bounding
 * box, frustum test, activation) and refilled the instance buffers from those meshes for every pass. At 150 enemies
 * that was ~1150 scene meshes and the largest cost of the frame. Here each kind part is ONE scene mesh (its source)
 * with a thin-instance buffer: once per frame, before the scene renders, `ThinCrowd.flush` walks the shown rigs,
 * composes the world matrices of the nodes their parts hang from (plain local TRS times the parent's, the same
 * product Babylon forms) and writes one matrix + one hit flash vec4 per part. Babylon then sees ~30 meshes whose
 * buffers are already filled, for every pass (main, shadow, outline).
 *
 * What a rig's part looks like is unchanged: same geometry, material, outline, shadow casting, character light and
 * per-rig hit flash / tint (InstanceFlashPlugin reads the `flash` attribute, now a thin-instance attribute). A part
 * shows while its rig's root and every node above the part are enabled (pooled and dissolved rigs are disabled).
 * Rig nodes must be plain TransformNodes (no pivot, billboard or infinite distance): `ThinRig.prepare` refuses others.
 */

const TQ = new Quaternion();
const TM = new Matrix();
const IDENTITY = Matrix.Identity();
/**
 * How far a matrix's 3x3 part can stretch a vector at most (an upper bound of its largest singular value): the
 * smaller of the Frobenius norm and sqrt(max column sum x max row sum) of |entries|, both >= the spectral norm. Exact
 * enough (x 1 .. 1.7) for a box, cheap per instance, and right for any scale or shear a rig may pose.
 */
function stretch(m: ArrayLike<number>): number {
  const a = Math.abs(m[0]!), b = Math.abs(m[1]!), c = Math.abs(m[2]!);
  const d = Math.abs(m[4]!), e = Math.abs(m[5]!), f = Math.abs(m[6]!);
  const g = Math.abs(m[8]!), h = Math.abs(m[9]!), i = Math.abs(m[10]!);
  const frob = Math.sqrt(a * a + b * b + c * c + d * d + e * e + f * f + g * g + h * h + i * i);
  const rows = Math.max(a + b + c, d + e + f, g + h + i), cols = Math.max(a + d + g, b + e + h, c + f + i);
  return Math.min(frob, Math.sqrt(rows * cols));
}

/** One kind part in one look: the mesh drawn with every shown rig's copy of the part as a thin instance. */
export class ThinSource {
  /** The part's own transform under its node (null = identity, the merged parts), applied before the node's. */
  private readonly local: Matrix | null;
  /** Radius round the node's origin that holds the part's geometry (m, in the node's own units). */
  private readonly radius: number;
  private matrices = new Float32Array(0);
  private flashes = new Float32Array(0);
  private count = 0;
  private readonly min = new Vector3();
  private readonly max = new Vector3();

  /** @param flash whether the instances carry a hit flash vec4 (the skin parts; not the glow parts). */
  constructor(readonly mesh: Mesh, private readonly flash = true) {
    mesh.computeWorldMatrix(true);
    const L = mesh.getWorldMatrix().clone(); // its parent (the look's part holder) sits at the origin
    this.local = L.isIdentity() ? null : L;
    // the part keeps its non-uniform-scaling shading if its own transform had it (the instances' matrices carry it now)
    const nonUniform = mesh.nonUniformScaling;
    mesh.position.setAll(0);
    mesh.rotationQuaternion = null;
    mesh.rotation.setAll(0);
    mesh.scaling.setAll(1);
    mesh.ignoreNonUniformScaling = true;
    mesh._updateNonUniformScalingState(nonUniform);
    mesh.computeWorldMatrix(true);
    const b = mesh.getBoundingInfo().boundingBox;
    const corner = new Vector3();
    let r = 0;
    for (const c of b.vectors) r = Math.max(r, Vector3.TransformCoordinatesToRef(c, L, corner).length());
    this.radius = r;
    mesh.doNotSyncBoundingInfo = true; // the box is the crowd's, set by end(); Babylon must not refit it to the geometry
    // one submesh: the crowd's box decides. Several would each be culled by their own (rest-pose) box: never cull them
    mesh.alwaysSelectAsActiveMesh = mesh.subMeshes.length > 1;
    this.grow(32);
    mesh.setEnabled(false); // nothing to draw until a rig shows (a thin-instance mesh with none would draw itself)
  }

  begin(): void {
    this.count = 0;
    this.min.setAll(Infinity);
    this.max.setAll(-Infinity);
  }

  /** One shown part: its node's world matrix and its rig's flash (x = hit flash, yzw = tint). */
  push(world: Matrix, flash: Float32Array | null): void {
    if (this.count * 16 >= this.matrices.length) this.grow(this.count * 2);
    const i = this.count++;
    if (this.local) this.local.multiplyToArray(world, this.matrices, i * 16);
    else world.copyToArray(this.matrices, i * 16);
    if (flash) this.flashes.set(flash, i * 4);
    // the part lies within radius x the node's largest stretch of the node's origin, whatever the pose
    const m = world.m, x = m[12]!, y = m[13]!, z = m[14]!, r = this.radius * stretch(m);
    this.min.minimizeInPlaceFromFloats(x - r, y - r, z - r);
    this.max.maximizeInPlaceFromFloats(x + r, y + r, z + r);
  }

  /** Hands this frame's instances to Babylon (only `count` matrices are uploaded) and fits the box round them. */
  end(): void {
    const mesh = this.mesh, n = this.count;
    if (n === 0) {
      if (mesh.isEnabled(false)) mesh.setEnabled(false);
      return;
    }
    mesh.thinInstanceCount = n;
    mesh.thinInstanceBufferUpdated("matrix");
    if (this.flash) mesh.thinInstanceBufferUpdated(FLASH_BUFFER);
    // the box round every posed part (push); the mesh's own world matrix is identity
    mesh.getBoundingInfo().reConstruct(this.min, this.max, IDENTITY);
    if (!mesh.isEnabled(false)) mesh.setEnabled(true);
  }

  /** Room for `n` instances (fresh buffers: Babylon re-creates its GPU buffers for the new size). */
  private grow(n: number): void {
    const cap = Math.max(32, n);
    const m = new Float32Array(cap * 16);
    m.set(this.matrices);
    this.matrices = m;
    this.mesh.thinInstanceSetBuffer("matrix", m, 16, false);
    if (this.flash) {
      const f = new Float32Array(cap * 4);
      f.set(this.flashes);
      this.flashes = f;
      this.mesh.thinInstanceSetBuffer(FLASH_BUFFER, f, 4, false);
    }
    this.mesh.thinInstanceCount = 0;
  }
}

interface Slot {
  readonly src: ThinSource;
  readonly node: TransformNode;
  /** Index of `node` in the rig's chain (set by prepare). */
  at: number;
}

/**
 * A rig's own glow mesh (eyes, visor, halo, emblem; PERF-020). Its material is the rig's (telegraphs brighten it,
 * a death fades it), so the mesh stays; but while that material shows exactly its build colour (`base`: an idle
 * enemy) the part is drawn as a thin instance of the kind's shared copy (same geometry, a material clone at the
 * build colour) and the rig's mesh is disabled, so Babylon neither evaluates nor draws it. The rig must not toggle
 * the mesh itself (the wisp's orb does: it is not shared).
 */
interface GlowSlot {
  readonly src: ThinSource;
  readonly own: Mesh;
  readonly mat: StandardMaterial;
  readonly base: Color3;
  readonly alpha: number;
  /** Index of the mesh's parent node in the rig's chain (set by prepare). */
  at: number;
  readonly world: Matrix;
}

/** One rig's thin parts: the nodes they hang from, their world matrices this frame, the rig's hit flash. */
export class ThinRig {
  /** x = hit flash, yzw = flat tint: written by the rig every frame (RigSkin.setFlash), copied into each part. */
  readonly flash = new Float32Array(4);
  private readonly slots: Slot[] = [];
  private readonly glows: GlowSlot[] = [];
  /** Every node from the root down to the part nodes, parents before children; `parent[i]` < i, -1 for the root. */
  private chain: TransformNode[] = [];
  private parent: number[] = [];
  private world: Matrix[] = [];
  private shown: boolean[] = [];
  private dirty = false;

  constructor(readonly root: TransformNode) {}

  add(src: ThinSource, node: TransformNode): void {
    this.slots.push({ src, node, at: -1 });
    this.dirty = true;
  }

  /** A glow mesh of this rig, shared through `src` while `mat` shows the colour it has now (call at build). */
  addGlow(src: ThinSource, own: Mesh, mat: StandardMaterial): void {
    if (!(own.parent instanceof TransformNode)) throw new Error(`glow part ${own.name} has no parent node`);
    this.glows.push({ src, own, mat, base: mat.emissiveColor.clone(), alpha: mat.alpha, at: -1, world: new Matrix() });
    this.dirty = true;
  }

  /** The node chain the parts need (once, after the build). */
  private prepare(): void {
    const index = new Map<TransformNode, number>();
    const chain: TransformNode[] = [], parent: number[] = [];
    const visit = (n: TransformNode): number => {
      const known = index.get(n);
      if (known !== undefined) return known;
      if (n.billboardMode !== 0 || n.infiniteDistance || !n.getPivotMatrix().isIdentity() || n.scalingDeterminant !== 1) {
        throw new Error(`thin enemy part under ${n.name}: rig nodes must be plain TransformNodes (no pivot / billboard / infinite distance)`);
      }
      let p = -1;
      if (n !== this.root) {
        const up = n.parent;
        if (!(up instanceof TransformNode)) throw new Error(`thin enemy part node ${n.name} is not under its rig root ${this.root.name}`);
        p = visit(up);
      }
      const i = chain.length;
      chain.push(n);
      parent.push(p);
      index.set(n, i);
      return i;
    };
    for (const s of this.slots) s.at = visit(s.node);
    for (const g of this.glows) {
      if (g.own.billboardMode !== 0 || !g.own.getPivotMatrix().isIdentity()) throw new Error(`glow part ${g.own.name}: no pivot / billboard`);
      g.at = visit(g.own.parent as TransformNode);
    }
    this.chain = chain;
    this.parent = parent;
    this.world = chain.map(() => new Matrix());
    this.shown = chain.map(() => false);
    this.dirty = false;
  }

  /** Composes the chain's world matrices (local TRS x parent, as Babylon does) and pushes each shown part. */
  emit(): void {
    if (this.dirty) this.prepare();
    const chain = this.chain, parent = this.parent, world = this.world, shown = this.shown;
    const up = this.root.parent as TransformNode | null;
    const rootParent = up ? up.getWorldMatrix() : IDENTITY;
    for (let i = 0; i < chain.length; i++) {
      const n = chain[i]!, p = parent[i]!;
      const on = n.isEnabled(false) && (p < 0 || shown[p]!);
      shown[i] = on;
      if (!on) continue;
      const q = n.rotationQuaternion ?? Quaternion.RotationYawPitchRollToRef(n.rotation.y, n.rotation.x, n.rotation.z, TQ);
      Matrix.ComposeToRef(n.scaling, q, n.position, TM);
      TM.multiplyToRef(p < 0 ? rootParent : world[p]!, world[i]!);
    }
    for (const s of this.slots) if (shown[s.at]) s.src.push(world[s.at]!, this.flash);
    for (const g of this.glows) {
      // under a hidden node (the brute's ripped-off shield) Babylon hides the rig's mesh with it; nothing to share
      if (!shown[g.at]) continue;
      const e = g.mat.emissiveColor, b = g.base;
      if (e.r === b.r && e.g === b.g && e.b === b.b && g.mat.alpha === g.alpha) {
        const n = g.own;
        if (n.isEnabled(false)) n.setEnabled(false);
        const q = n.rotationQuaternion ?? Quaternion.RotationYawPitchRollToRef(n.rotation.y, n.rotation.x, n.rotation.z, TQ);
        Matrix.ComposeToRef(n.scaling, q, n.position, TM);
        TM.multiplyToRef(world[g.at]!, g.world);
        g.src.push(g.world, null);
      } else if (!g.own.isEnabled(false)) g.own.setEnabled(true);
    }
  }
}

/** A look's thin enemy parts: the sources by kind part, the rigs, and the per-frame flush before the scene renders. */
export class ThinCrowd {
  readonly sources = new Map<string, ThinSource>();
  private readonly rigs: ThinRig[] = [];
  private readonly observer: Observer<Scene>;

  constructor(scene: Scene, holder: TransformNode) {
    this.observer = scene.onBeforeRenderObservable.add(() => this.flush());
    holder.onDisposeObservable.addOnce(() => scene.onBeforeRenderObservable.remove(this.observer));
  }

  rig(root: TransformNode): ThinRig {
    const r = new ThinRig(root);
    this.rigs.push(r);
    return r;
  }

  /** Every shown rig's parts into the sources' buffers (runs before each render of the scene). */
  flush(): void {
    for (const s of this.sources.values()) s.begin();
    for (const r of this.rigs) if (r.root.isEnabled(false)) r.emit();
    for (const s of this.sources.values()) s.end();
  }
}
