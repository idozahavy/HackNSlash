import { Material, OutlineRenderer, SceneComponentConstants, type AbstractMesh, type Mesh, type Scene, type SubMesh } from "@babylonjs/core";

/**
 * The hull's width over the look's outline width (playtest 2 #16 review: "the line got thinner"). Measured with the
 * turntable's ID renders at the game's pixel density (720 px high, the game camera's fov), per silhouette pixel:
 * the ring past the silhouette is exactly as wide as Babylon's at 1 (1.59 / 3.34 / 6.53 px for the hero at 6.4 / 3 /
 * 1.3 m: both inflate by the same 14 mm). Babylon's line only looked wider because it also inked the hero's layered
 * surfaces next to his edges (coat edge over the lining, sleeves, straps): ring + ink inside within one line width
 * of the edge was 2.09 px at 6.4 m and 4.23 px at 3 m against the hull's 1.80 / 3.80. At 1.15 the hull's line is
 * 2.06 / 4.33 px: the hero's line reads as before (close-up 8.8 vs 7.9 px); enemies and dummies, whose old line had little
 * such ink, get 9-19% bolder lines. (`line` per view in qa/turntable/report.json at --tile 720.)
 */
export const INK_HULL_SCALE = 1.15;

type Step = (mesh: Mesh, subMesh: SubMesh, batch: unknown) => void;
/** Babylon's own two outline steps (private in its typings): "babylon" mode runs them unchanged. */
const BABYLON_STEPS = OutlineRenderer.prototype as unknown as { _beforeRenderingMesh: Step; _afterRenderingMesh: Step };

/**
 * The ink outline (playtest 2, item 16): an inverted hull. Every mesh with `renderOutline` draws, right after
 * itself, its copy inflated by `outlineWidth` along the normals in `outlineColor`, BACK FACES ONLY (front faces
 * culled), with the normal depth test and depth write. Width, colour and the meshes that carry it are unchanged
 * (`Stage.outline`, `Look.outline`); only how the hull is drawn changed.
 *
 * Why not Babylon's own OutlineRenderer as shipped: it draws the hull's FRONT faces before the mesh without writing
 * depth, then writes the hull's depth after the mesh (its "step 2", so later meshes cannot overdraw the ring).
 * Opaque meshes draw in material-creation order, so any surface lying within outlineWidth (0.014 m) of an outlined
 * mesh was inked over when drawn before it and failed the depth test when drawn after it: the hero's hair over his
 * skull, the irises and eye whites on the face, the coat lining, the bracer glow seams, the soles (measured with
 * `npm run model-turntable`); in the field, a coping whose top lies on its wall's top flickered navy, and doorway
 * jambs drew full-height lines.
 *
 * The back faces of the hull lie behind the mesh's own front surface and behind anything layered on top of it, so
 * the depth test leaves them visible only past a silhouette: around the outside of the model and where a part stands
 * in front of something farther away. That holds whatever the draw order, it needs one draw per outlined mesh instead
 * of two, and the draw comes after the mesh, so the GPU rejects most of its pixels early. It needs what the old one
 * needed: outward normals and closed shells (design/models/README.md rule 9); an inside-out closed mesh gets its hull
 * drawn over itself (tests/ink-outline.test.ts checks every outlined primitive), an open single-sided shell shows the
 * hull's ink through its opening instead of the background.
 *
 * It IS the scene's outline renderer (a subclass installed before Babylon would make its own), so the rest of
 * Babylon keeps working with it: `enabled` (render targets switch it with ObjectRenderer.enableOutlineRendering),
 * `render()` (instances, thin instances, bones, morph targets, alpha test). `mode = "babylon"` runs Babylon's own
 * two steps instead, for before / after comparisons only (`npm run model-turntable -- --outline babylon`,
 * `__game.outline("babylon")`, `npm run perf -- --ab inkhull`).
 */
export class InkOutline extends OutlineRenderer {
  /**
   * The hull is inflated by the mesh's `outlineWidth` (the look's width) times this. Measured, not a taste: see
   * INK_HULL_SCALE.
   */
  widthScale = INK_HULL_SCALE;
  private readonly inkPass: number;
  private current: "ink" | "babylon" = "ink";

  /** Makes the ink outline the scene's outline renderer; call before anything sets `renderOutline`. */
  static install(scene: Scene): InkOutline {
    const ink = new InkOutline(scene);
    scene._outlineRenderer = ink;
    return ink;
  }

  private constructor(scene: Scene) {
    super(scene);
    this.inkPass = scene.getEngine().createRenderPassId("Ink outline");
    this.mode = "ink";
  }

  /** "ink" (the game's) or "babylon" (Babylon's own outline as it was before playtest 2: comparisons only). */
  get mode(): "ink" | "babylon" {
    return this.current;
  }

  set mode(m: "ink" | "babylon") {
    this.current = m;
    // render() applies -zOffset / -zOffsetUnits as a polygon offset (Babylon's defaults 1 / 4, meant for its
    // overlay): the hull needs none
    const babylon = m === "babylon";
    this.zOffset = babylon ? 1 : 0;
    this.zOffsetUnits = babylon ? 4 : 0;
  }

  override register(): void {
    this.scene._beforeRenderingMeshStage.registerStep(SceneComponentConstants.STEP_BEFORERENDERINGMESH_OUTLINE, this, this.beforeMesh);
    this.scene._afterRenderingMeshStage.registerStep(SceneComponentConstants.STEP_AFTERRENDERINGMESH_OUTLINE, this, this.afterMesh);
    // scene.isReady() / whenReadyAsync() also wait for the hull's shader (captures must not miss the first outline)
    this.scene._isReadyForMeshStage.registerStep(SceneComponentConstants.STEP_ISREADYFORMESH_DEPTHRENDERER + 1, this, this.isReadyForMesh);
  }

  override dispose(): void {
    super.dispose();
    this.scene.getEngine().releaseRenderPassId(this.inkPass);
  }

  private beforeMesh(mesh: Mesh, subMesh: SubMesh, batch: unknown): void {
    if (this.current === "babylon") BABYLON_STEPS._beforeRenderingMesh.call(this, mesh, subMesh, batch);
  }

  /**
   * The hull of one submesh, right after the submesh itself was drawn.
   * Not carried over from Babylon's steps (nothing in the game uses them; add them here if that changes):
   * `renderOverlay`, the stencil guard for alpha-blended outlined meshes, the MRT colour-attachment check of
   * geometry / prepass rendering.
   */
  private afterMesh(mesh: Mesh, subMesh: SubMesh, batch: unknown): void {
    if (this.current === "babylon") return BABYLON_STEPS._afterRenderingMesh.call(this, mesh, subMesh, batch);
    if (!this.enabled || !mesh.renderOutline) return;
    const material = subMesh.getMaterial();
    if (!material) return;
    const engine = this.scene.getEngine();
    // the winding the mesh itself was drawn with (Mesh.render: the material's or the mesh's orientation, flipped by a
    // mirroring world matrix), so "front" means the faces it drew as front. The matrix is the one drawn: an instance
    // whose determinant sign differs from its source is drawn on its own as a regular mesh (the replacement mesh);
    // a hardware-instanced batch shares its source's sign.
    const drawn = subMesh.getReplacementMesh() ?? mesh;
    let orientation = material.sideOrientation ?? mesh.sideOrientation;
    if (drawn._getWorldMatrixDeterminant() < 0) {
      orientation = orientation === Material.ClockWiseSideOrientation ? Material.CounterClockWiseSideOrientation : Material.ClockWiseSideOrientation;
    }
    const depthWrite = engine.getDepthWrite();
    // culling on whatever the material says (a double-sided mesh too), front faces culled: the back faces remain
    // (a mirrored render target flips which side that is, as in Material._preBind)
    engine.setState(true, 0, false, orientation === Material.ClockWiseSideOrientation, !!this.scene._mirroredCameraPosition);
    // the ring keeps its depth like the mesh does: later meshes behind it do not overdraw it
    engine.setDepthWrite(depthWrite && !material.disableDepthWrite);
    // render() inflates by the rendering mesh's outlineWidth: scaled for this one draw
    const source = subMesh.getRenderingMesh(), width = source.outlineWidth;
    source.outlineWidth = width * this.widthScale;
    this.render(subMesh, batch as Parameters<OutlineRenderer["render"]>[1], false, this.inkPass);
    source.outlineWidth = width;
    engine.setDepthWrite(depthWrite);
  }

  private isReadyForMesh(mesh: AbstractMesh, hardwareInstancing: boolean): boolean {
    if (this.current !== "ink" || !mesh.renderOutline || !mesh.subMeshes) return true;
    let ready = true;
    for (const sm of mesh.subMeshes) if (!this.isReady(sm, hardwareInstancing, this.inkPass)) ready = false;
    return ready;
  }
}
