import "./helpers/viewShims";
import { MeshBuilder, NullEngine, OutlineRenderer, VertexBuffer, type Mesh, type SubMesh } from "@babylonjs/core";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { INK_HULL_SCALE, InkOutline } from "../src/view/inkOutline";
import { LOOKS } from "../src/view/looks";
import { NO_MODELS } from "../src/view/models/modelSet";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { shellCheck } from "../tools/model-turntable/audit.mjs";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * The ink outline (src/view/inkOutline.ts) as an inverted hull: Babylon's own two-step outline (front faces before
 * the mesh, then the hull's depth after it) inked or hid every surface within the outline width of an outlined mesh.
 * What it looks like is measured in the browser (`npm run model-turntable`); here: the draw state it asks for.
 */

describe("ink outline", () => {
  let stage: Stage | null = null;
  afterEach(() => {
    stage?.scene.dispose();
    stage?.engine.dispose();
    stage = null;
  });

  /** A stage with a few meshes; records every outline draw with the cull / depth state requested just before it. */
  function setup() {
    stage = new Stage(new NullEngine());
    const { scene, engine } = stage;
    stage.applyLook("plaza");
    const draws: { mesh: string; pass: number; overlay: boolean; state: unknown[]; depthWrite: boolean; width: number }[] = [];
    let state: unknown[] = [];
    let depthWrite = true;
    const setState = engine.setState.bind(engine);
    vi.spyOn(engine, "setState").mockImplementation((...a: Parameters<typeof engine.setState>) => { state = a; setState(...a); });
    const setDepthWrite = engine.setDepthWrite.bind(engine);
    vi.spyOn(engine, "setDepthWrite").mockImplementation((v: boolean) => { depthWrite = v; setDepthWrite(v); });
    vi.spyOn(stage.ink, "render").mockImplementation((sm: SubMesh, _b, overlay = false, pass?: number) => {
      draws.push({ mesh: sm.getMesh().name, pass: pass ?? -1, overlay, state, depthWrite, width: sm.getRenderingMesh().outlineWidth });
    });
    const mk = (name: string, outline: boolean) => {
      const m = MeshBuilder.CreateBox(name, { size: 1 }, scene);
      m.material = stage!.mat(name + "M", "#808080");
      if (outline) stage!.outline(m);
      return m;
    };
    return { scene, draws, mk };
  }

  test("the ink outline is the scene's one outline renderer; Babylon's own steps are not registered", async () => {
    const { scene } = setup();
    expect(stage!.ink).toBeInstanceOf(InkOutline);
    expect(scene.getOutlineRenderer()).toBe(stage!.ink);
    expect(stage!.ink.enabled).toBe(true);
    // scene components register on the first frame or readiness check
    await scene.whenReadyAsync();
    const outline = (s: { component: unknown }[]) => s.filter((x) => x.component instanceof OutlineRenderer);
    expect(outline(scene._afterRenderingMeshStage).map((s) => s.component)).toEqual([stage!.ink]);
    expect(outline(scene._beforeRenderingMeshStage).map((s) => s.component)).toEqual([stage!.ink]);
    expect(scene._isReadyForMeshStage.some((s) => s.component === stage!.ink)).toBe(true);
  });

  test("render targets switch it like Babylon's (ObjectRenderer.enableOutlineRendering): disabled = no hull", async () => {
    const { scene, draws, mk } = setup();
    mk("inked", true);
    stage!.ink.enabled = false;
    await scene.whenReadyAsync();
    scene.render();
    expect(draws).toEqual([]);
  });

  test("one hull per outlined mesh, after it: culling on, FRONT faces culled, depth written; none for the others", async () => {
    const { scene, draws, mk } = setup();
    mk("plain", false);
    mk("inked", true);
    const twoSided = mk("twoSided", true);
    twoSided.material!.backFaceCulling = false;
    const mirrored = mk("mirrored", true);
    mirrored.scaling.x = -1;
    await scene.whenReadyAsync();
    scene.render();
    expect(draws.map((d) => d.mesh).sort()).toEqual(["inked", "mirrored", "twoSided"]);
    for (const d of draws) {
      expect(d.overlay, d.mesh).toBe(false);
      expect(d.depthWrite, d.mesh).toBe(true);
      const [culling, zOffset, , reverse, cullBackFaces] = d.state as [boolean, number, boolean, boolean, boolean];
      expect(culling, `${d.mesh} culling`).toBe(true); // also for a double-sided material: the hull's front faces never draw
      expect(cullBackFaces, `${d.mesh} culls back faces`).toBe(false);
      expect(zOffset, d.mesh).toBe(0);
      // inflated by the look width x the measured hull scale, only for this draw
      expect(d.width, d.mesh).toBeCloseTo(LOOKS.plaza.outline.width * INK_HULL_SCALE, 9);
      expect(scene.getMeshByName(d.mesh)!.outlineWidth, d.mesh).toBe(LOOKS.plaza.outline.width);
      // the winding follows the mesh: a mirrored world matrix turns which faces are front
      expect(reverse, `${d.mesh} reverse`).toBe(d.mesh === "mirrored");
    }
  });

  test("a mirrored instance (drawn on its own as a regular mesh) gets its own winding, not its source's", async () => {
    const { scene, draws, mk } = setup();
    const src = mk("src", true) as Mesh;
    src.createInstance("plainInst").position.x = 2;
    const mirrored = src.createInstance("mirroredInst");
    mirrored.position.x = -2;
    mirrored.scaling.x = -1;
    await scene.whenReadyAsync();
    scene.render();
    const reverse = (name: string) => draws.filter((d) => d.mesh === name).map((d) => (d.state as unknown[])[3]);
    // the source's batch (itself + the plain instance) keeps the source's winding; the mirrored one is flipped
    expect(reverse("src")).toEqual([false]);
    expect(reverse("mirroredInst")).toEqual([true]);
  });

  test("instances draw their hull once per batch, from the source", async () => {
    const { scene, draws, mk } = setup();
    const src = mk("src", true) as Mesh;
    for (let i = 0; i < 3; i++) src.createInstance("inst" + i).position.x = i * 2;
    await scene.whenReadyAsync();
    scene.render();
    expect(draws.filter((d) => d.mesh === "src")).toHaveLength(1);
  });

  test('mode "babylon" (comparisons only) brings back Babylon\'s two steps and skips the hull', async () => {
    const { scene, draws, mk } = setup();
    mk("inked", true);
    await scene.whenReadyAsync();
    scene.render();
    expect(draws).toHaveLength(1);
    stage!.ink.mode = "babylon";
    const r = scene.getOutlineRenderer();
    expect([r.enabled, r.zOffset, r.zOffsetUnits]).toEqual([true, 1, 4]);
    draws.length = 0;
    await scene.whenReadyAsync();
    scene.render();
    // step 1 (the hull's front faces before the mesh) and step 2 (its depth after it), none on the ink pass
    expect(draws).toHaveLength(2);
    expect(new Set(draws.map((d) => d.pass)).size).toBe(2);
    stage!.ink.mode = "ink";
    expect([r.enabled, r.zOffset, r.zOffsetUnits]).toEqual([true, 0, 0]);
  });

  test("renderOutline = false (perf ablation, the dodge ghost) leaves the mesh without a hull", async () => {
    const { scene, draws, mk } = setup();
    const m = mk("inked", true);
    m.renderOutline = false;
    await scene.whenReadyAsync();
    scene.render();
    expect(draws).toEqual([]);
  });
});

/** Signed volume of a closed triangle mesh: its sign says which way the winding turns (Babylon's outward = a box's). */
function signedVolume(P: ArrayLike<number>, I: ArrayLike<number>): number {
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t]! * 3, b = I[t + 1]! * 3, c = I[t + 2]! * 3;
    v += P[a]! * (P[b + 1]! * P[c + 2]! - P[b + 2]! * P[c + 1]!) - P[a + 1]! * (P[b]! * P[c + 2]! - P[b + 2]! * P[c]!) + P[a + 2]! * (P[b]! * P[c + 1]! - P[b + 1]! * P[c]!);
  }
  return v / 6;
}

describe.each([["arena"], ["field"]] as const)("outlined meshes face outward (%s, primitive rigs)", (kind) => {
  // the hull is the mesh pushed along its normals and drawn with its back faces: an inside-out closed mesh gets its
  // hull drawn over its own visible side (the primitive scythe blade was built inside out)
  test("every closed outlined mesh winds like Babylon's own box", async () => {
    const h = await headlessWorld(1, kind);
    const stage = new Stage(new NullEngine() as never);
    stage.models = NO_MODELS;
    try {
      new View(stage, h.world, "plaza", { ...DEFAULT_SETTINGS });
      const ref = MeshBuilder.CreateBox("ref", { size: 1 }, stage.scene);
      const outward = Math.sign(signedVolume(ref.getVerticesData(VertexBuffer.PositionKind)!, ref.getIndices()!));
      const wrong: string[] = [];
      let closed = 0;
      for (const m of stage.scene.meshes) {
        if (!m.renderOutline || m.getClassName() !== "Mesh" || !m.getTotalVertices()) continue;
        const P = m.getVerticesData(VertexBuffer.PositionKind)!, I = m.getIndices()!;
        if (!shellCheck(P, I).closed) continue; // open bowls, double-sided sheets, discs: see inkOutline.ts
        closed++;
        const v = signedVolume(P, I);
        if (Math.abs(v) > 1e-9 && Math.sign(v) !== outward) wrong.push(m.name);
      }
      expect(closed).toBeGreaterThan(20);
      expect([...new Set(wrong)]).toEqual([]);
    } finally {
      stage.scene.dispose();
      stage.engine.dispose();
      h.dispose();
    }
  }, 120_000);
});
