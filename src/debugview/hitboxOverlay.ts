import { GlowLayer, LinesMesh, VertexBuffer, type Scene } from "@babylonjs/core";
import { PLAYER_ID, type Vec3 } from "../combat/types";
import { registerDebug } from "../debug/debugApi";
import type { DebugShapes } from "../sim/debugShapes";
import { buildHitboxLines, LineBuffer, type ShapeOffsets } from "./hitboxGeometry";

/** Top default rendering group: Babylon clears depth before each group, so the lines show through bodies and walls. */
const OVERLAY_GROUP = 3;

interface Moving {
  readonly id: number;
  readonly pos: Vec3;
  readonly prevPos: Vec3;
}

/** What the overlay reads from the World (read-only; the World satisfies it structurally). */
export interface HitboxWorld {
  readonly frame: number;
  setDebugShapes(on: boolean): void;
  debugShapes(): DebugShapes | null;
  readonly player: { readonly pos: Vec3; readonly prevPos: Vec3 };
  readonly targets: readonly Moving[];
  readonly projectiles: readonly Moving[];
}

/**
 * Hitbox / frame-data view, 3D half (decision 4b): the World's debug shapes as unlit wire lines in one
 * LinesMesh on the top rendering group. The line buffers are rebuilt only when the sim stepped or the
 * interpolation factor moved (a paused game rebuilds nothing) and the GPU buffers are reused; only
 * the used range is uploaded. Shapes are drawn where the view draws their owners (prevPos -> pos by
 * alpha), so arcs and capsules sit on the rigs instead of a step ahead of them. Read-only on the sim.
 * Disabled, it costs nothing: no mesh in the scene until first enabled, and update() returns at once.
 */
export class HitboxOverlay {
  /** The CPU-side line list of the last rebuild (tools / tests). */
  readonly lines = new LineBuffer();
  /** Line rebuilds so far: stays put while the game is paused (perf checks). */
  rebuilds = 0;
  private mesh: LinesMesh | null = null;
  private meshVersion = -1;
  private enabled = false;
  private dirty = true;
  private builtFrame = -1;
  private builtAlpha = -1;
  /** 1 - alpha of the current rebuild: how far back toward prevPos an owner is drawn. */
  private back = 0;
  private readonly offsets: ShapeOffsets = {
    actor: (id, out) => this.lerpBack(id === PLAYER_ID ? this.world.player : find(this.world.targets, id), out),
    shot: (id, out) => this.lerpBack(find(this.world.projectiles, id), out),
  };

  constructor(private readonly scene: Scene, private readonly world: HitboxWorld) {}

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Segments drawn by the last rebuild (tools / tests). */
  get segments(): number {
    return this.enabled && this.mesh?.isVisible ? this.lines.count : 0;
  }

  /** Shows or hides the overlay. The World's shape collection is switched separately (see installHitboxOverlay). */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) {
      const m = this.ensureMesh();
      m.setEnabled(true);
      this.dirty = true;
    } else {
      this.mesh?.setEnabled(false);
    }
  }

  /** Once per render, before scene.render(); alpha is the loop's interpolation factor (0..1). */
  update(alpha: number): void {
    if (!this.enabled || !this.mesh) return;
    const d = this.world.debugShapes();
    if (!d) {
      this.mesh.isVisible = false;
      this.dirty = true;
      return;
    }
    const a = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 0;
    if (!this.dirty && this.world.frame === this.builtFrame && a === this.builtAlpha) return;
    this.dirty = false;
    this.builtFrame = this.world.frame;
    this.builtAlpha = a;
    this.back = 1 - a;
    this.rebuilds++;
    buildHitboxLines(this.lines, d, this.offsets);
    this.upload();
  }

  dispose(): void {
    this.mesh?.dispose();
    this.mesh = null;
    this.enabled = false;
  }

  private ensureMesh(): LinesMesh {
    if (this.mesh) {
      this.excludeFromGlow(this.mesh);
      return this.mesh;
    }
    // Vertex colours, no vertex alpha: opaque lines, no sorting. The line shader is unlit by nature.
    const m = new LinesMesh("debug.hitboxes", this.scene, null, null, false, true, false);
    m.renderingGroupId = OVERLAY_GROUP;
    m.isPickable = false;
    m.doNotSyncBoundingInfo = true;
    // Its bounds are never refreshed (a zero box at the origin), so frustum culling must not judge it.
    m.alwaysSelectAsActiveMesh = true;
    m.isVisible = false;
    this.excludeFromGlow(m);
    // The dynamic buffers come back empty after a lost WebGL context: refill on the next update.
    // The engine outlives the scene (scene switch): the observer goes with the mesh.
    const restored = this.scene.getEngine().onContextRestoredObservable;
    const refill = restored.add(() => (this.dirty = true));
    m.onDisposeObservable.addOnce(() => restored.remove(refill));
    this.mesh = m;
    return m;
  }

  /** The glow layer would re-render the lines into its emissive pass (as black occluders); keep them out. */
  private excludeFromGlow(m: LinesMesh): void {
    for (const layer of this.scene.effectLayers ?? []) if (layer instanceof GlowLayer) layer.addExcludedMesh(m);
  }

  private upload(): void {
    const m = this.mesh!;
    const b = this.lines;
    if (this.meshVersion !== b.version) {
      // First use or the buffer grew: (re)create GPU buffers at full capacity with explicit strides,
      // which the partial updates below need. Index i -> vertex i; draws are limited by indexCount.
      const engine = this.scene.getEngine();
      m.setVerticesBuffer(new VertexBuffer(engine, b.pos, VertexBuffer.PositionKind, { updatable: true, stride: 3 }));
      m.setVerticesBuffer(new VertexBuffer(engine, b.col, VertexBuffer.ColorKind, { updatable: true, stride: 4 }));
      const verts = b.capacity * 2;
      const idx = verts <= 65536 ? new Uint16Array(verts) : new Uint32Array(verts);
      for (let i = 0; i < verts; i++) idx[i] = i;
      m.setIndices(idx, verts);
      this.meshVersion = b.version;
    }
    const n = b.count;
    if (n > 0) {
      m.getVertexBuffer(VertexBuffer.PositionKind)?.getWrapperBuffer().updateDirectly(b.pos, 0, n * 2);
      m.getVertexBuffer(VertexBuffer.ColorKind)?.getWrapperBuffer().updateDirectly(b.col, 0, n * 2);
    }
    const sub = m.subMeshes?.[0];
    if (sub) sub.indexCount = n * 2;
    m.isVisible = n > 0 && !!sub;
  }

  private lerpBack(o: { readonly pos: Vec3; readonly prevPos: Vec3 } | null, out: Vec3): void {
    const k = o ? this.back : 0;
    out.x = o ? (o.prevPos.x - o.pos.x) * k : 0;
    out.y = o ? (o.prevPos.y - o.pos.y) * k : 0;
    out.z = o ? (o.prevPos.z - o.pos.z) * k : 0;
  }
}

function find(list: readonly Moving[], id: number): Moving | null {
  for (const o of list) if (o.id === id) return o;
  return null;
}

/** The per-render hook installHitboxOverlay hands back to the game loop. */
export interface HitboxOverlayHook {
  readonly overlay: HitboxOverlay;
  update(alpha: number): void;
}

/**
 * Creates the overlay and registers `window.__game.hitboxes(on?)`: true / false switches both the
 * World's shape collection and the overlay; no argument reports the state. Returns the render hook.
 */
export function installHitboxOverlay(game: { stage: { scene: Scene }; world: HitboxWorld }): HitboxOverlayHook {
  const overlay = new HitboxOverlay(game.stage.scene, game.world);
  registerDebug("hitboxes", (on?: unknown) => {
    if (on !== undefined) {
      if (typeof on !== "boolean") throw new Error("hitboxes(on?) takes true or false");
      game.world.setDebugShapes(on);
      overlay.setEnabled(on);
    }
    return { on: overlay.isEnabled, segments: overlay.segments, rebuilds: overlay.rebuilds };
  });
  return { overlay, update: (alpha) => overlay.update(alpha) };
}
