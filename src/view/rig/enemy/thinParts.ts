import { Matrix, Quaternion, TransformNode, Vector3, type Mesh, type Observer, type Scene } from "@babylonjs/core";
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
 * Bounding margin over a part's own radius: the rig's squash (x 1.28), the spawn pop's overshoot (x 1.1) and the
 * hit tilt stretch a part past its rest size. The box only decides frustum culling and the arena's shadow fit.
 */
const BOUNDS_MARGIN = 1.6;

/** One kind part in one look: the mesh drawn with every shown rig's copy of the part as a thin instance. */
export class ThinSource {
  /** The part's own transform under its node (null = identity, the merged parts), applied before the node's. */
  private readonly local: Matrix | null;
  /** Radius round the node's origin that holds the part's geometry (m, before the node's scale). */
  private readonly radius: number;
  private matrices = new Float32Array(0);
  private flashes = new Float32Array(0);
  private count = 0;
  private readonly min = new Vector3();
  private readonly max = new Vector3();

  constructor(readonly mesh: Mesh) {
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
    this.radius = r * BOUNDS_MARGIN;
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
  push(world: Matrix, flash: Float32Array): void {
    if (this.count * 16 >= this.matrices.length) this.grow(this.count * 2);
    const i = this.count++;
    if (this.local) this.local.multiplyToArray(world, this.matrices, i * 16);
    else world.copyToArray(this.matrices, i * 16);
    this.flashes.set(flash, i * 4);
    const m = world.m;
    this.min.minimizeInPlaceFromFloats(m[12]!, m[13]!, m[14]!);
    this.max.maximizeInPlaceFromFloats(m[12]!, m[13]!, m[14]!);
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
    mesh.thinInstanceBufferUpdated(FLASH_BUFFER);
    // the box: every part's node origin, grown by the part's (scaled) radius; the mesh's own world matrix is identity
    const r = this.radius;
    this.min.subtractFromFloatsToRef(r, r, r, this.min);
    this.max.addInPlaceFromFloats(r, r, r);
    mesh.getBoundingInfo().reConstruct(this.min, this.max, IDENTITY);
    if (!mesh.isEnabled(false)) mesh.setEnabled(true);
  }

  /** Room for `n` instances (fresh buffers: Babylon re-creates its GPU buffers for the new size). */
  private grow(n: number): void {
    const cap = Math.max(32, n);
    const m = new Float32Array(cap * 16);
    m.set(this.matrices);
    const f = new Float32Array(cap * 4);
    f.set(this.flashes);
    this.matrices = m;
    this.flashes = f;
    this.mesh.thinInstanceSetBuffer("matrix", m, 16, false);
    this.mesh.thinInstanceSetBuffer(FLASH_BUFFER, f, 4, false);
    this.mesh.thinInstanceCount = 0;
  }
}

interface Slot {
  readonly src: ThinSource;
  readonly node: TransformNode;
  /** Index of `node` in the rig's chain (set by prepare). */
  at: number;
}

/** One rig's thin parts: the nodes they hang from, their world matrices this frame, the rig's hit flash. */
export class ThinRig {
  /** x = hit flash, yzw = flat tint: written by the rig every frame (RigSkin.setFlash), copied into each part. */
  readonly flash = new Float32Array(4);
  private readonly slots: Slot[] = [];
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
