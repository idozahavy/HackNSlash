/**
 * The model turntable page (tools/model-turntable.html), driven by tools/model-turntable.mjs (`npm run model-turntable`).
 *
 * Loads the model files through the game's own code (src/view/models: the contract check and the re-basing), builds
 * each one the way its rig does (materials, glow parts, which parts carry the ink outline, enemy skins as instances
 * in the look's palette, the character light) in the file's rest pose, and photographs it from the 24 views of
 * audit.mjs onto one labelled contact sheet:
 *   neutral   flat neutral light, no post, no outline; back faces are drawn magenta (inside-out faces, holes)
 *   <look>    the game's Stage in that look: character light, rim, ink outline, glow, bloom, tone mapping (grain off)
 * Per view it measures what the report holds: magenta pixels (neutral) and, per part, the pixels the ink outline
 * hides (looks: an ID render with the outline as the game draws it vs. none, unlit, no MSAA).
 */
import {
  Color3, Color4, Effect, RenderTargetTexture, ShaderMaterial, TransformNode, Vector3, VertexBuffer,
  type AbstractMesh, type InstancedMesh, type Material, type Mesh, type StandardMaterial,
} from "@babylonjs/core";
import type { LookName } from "../../src/view/looks";
import { finishOpts, meshFromParts, modelMaterials, nodeMeshes, partNodes } from "../../src/view/models/modelMeshes";
import { CONTRACT, preloadModels, type ModelId, type ModelSet } from "../../src/view/models/modelSet";
import type { ModelData, ModelMaterial } from "../../src/view/models/rebase";
import { beginRig, sharedSkin } from "../../src/view/rig/enemy/kit";
import { buildEnemyModel } from "../../src/view/rig/enemy/modelParts";
import { gunColor } from "../../src/view/rig/heroGear";
import { heroOutlined } from "../../src/view/rig/heroRig";
import { hex, Stage } from "../../src/view/stage";
import {
  cameraPosition, classify, closeLayers, countCoverage, countDiff, countMagenta, fitDistance, hiddenByOutline, idPalette,
  sheetLayout, shellCheck, silhouetteInk, viewLabel, views,
} from "./audit.mjs";

type Mode = "neutral" | LookName;
/** One contact sheet: a model, a mode and what to frame (the whole model, the hero's head, or one root part). */
interface Job {
  id: ModelId;
  mode: Mode;
  focus: string;
  tile: number;
  cols?: number;
  /** Camera distance in metres instead of framing the model (e.g. the game camera's 6.4 m with a 720 px tile). */
  distance?: number;
  /** Only these views (default: the 24 of audit.mjs views()). */
  views?: { az: number; el: number }[];
  /** Also return the first view's two ID renders (with / without the outline) as images. */
  debug?: boolean;
}
interface Piece {
  mesh: AbstractMesh;
  /** The mesh holding the material (an instance's source). */
  holder: Mesh;
  /** Contract node it hangs from. */
  node: string;
  /** Report class: the material for per-material meshes, the node for an enemy's merged skin. */
  cls: string;
}

const NEUTRAL_BG = [43, 46, 54] as const;
/**
 * World matrix of a plain mesh or of a hardware instance (Babylon defines INSTANCES and feeds world0..3): written
 * out instead of Babylon's shader includes, whose deep imports would make the dev server re-bundle its deps.
 */
const INSTANCES_DECL = `#ifdef INSTANCES
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;
#else
uniform mat4 world;
#endif`;
const INSTANCES_WORLD = `#ifdef INSTANCES
mat4 finalWorld = mat4(world0, world1, world2, world3);
#else
mat4 finalWorld = world;
#endif`;
const FOV = 0.9; // the game camera's (src/view/stage.ts)

Effect.ShadersStore["ttNeutralVertexShader"] = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
${INSTANCES_DECL}
uniform mat4 viewProjection;
varying vec3 vN;
void main(void) {
${INSTANCES_WORLD}
  vN = mat3(finalWorld) * normal;
  gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
}`;
Effect.ShadersStore["ttNeutralFragmentShader"] = `
precision highp float;
uniform vec3 albedo;
uniform vec3 lightDir;
varying vec3 vN;
void main(void) {
  if (!gl_FrontFacing) { gl_FragColor = vec4(1.0, 0.0, 1.0, 1.0); return; }
  float d = max(dot(normalize(vN), lightDir), 0.0);
  gl_FragColor = vec4(albedo * (0.4 + 0.6 * d), 1.0);
}`;
Effect.ShadersStore["ttIdVertexShader"] = `
precision highp float;
attribute vec3 position;
${INSTANCES_DECL}
uniform mat4 viewProjection;
void main(void) {
${INSTANCES_WORLD}
  gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
}`;
Effect.ShadersStore["ttIdFragmentShader"] = `
precision highp float;
uniform vec3 idColor;
void main(void) { gl_FragColor = vec4(idColor, 1.0); }`;

const canvas = document.getElementById("view") as HTMLCanvasElement;
const stage = Stage.create(canvas);
const scene = stage.scene;
const params = new URLSearchParams(location.search);
const source = params.get("models") === "fixtures" ? "fixtures" : "on";
// "babylon": Babylon's own outline as the game drew it before playtest 2 (before / after comparisons)
const outlineMode = params.get("outline") === "babylon" ? "babylon" : "ink";
stage.ink.mode = outlineMode;
const models: ModelSet = await preloadModels(source);

function contractOf(id: string) {
  const c = CONTRACT.models.find((m) => m.id === id);
  if (!c) throw new Error(`no contract model ${id}`);
  return c;
}

/** The contract's nodes at the file's rest translations, under the look root (a look change disposes them). */
function buildTree(model: ModelData): Map<string, TransformNode> {
  const nodes = new Map<string, TransformNode>();
  for (const n of contractOf(model.id).nodes) {
    const t = new TransformNode(`tt_${n.name}`, scene);
    t.parent = n.parent ? nodes.get(n.parent)! : stage.root;
    t.position.set(...(model.local.get(n.name) ?? [0, 0, 0]));
    nodes.set(n.name, t);
  }
  return nodes;
}

/** The root part a node belongs to (blade: sword / scabbard; gauntlets: gauntletR / gauntletL). */
function rootOf(id: string, node: string): string {
  const byName = new Map(contractOf(id).nodes.map((n) => [n.name, n]));
  let n = byName.get(node);
  while (n?.parent) n = byName.get(n.parent);
  return n?.name ?? node;
}

const ENEMIES = new Set(["imp", "wisp", "brute", "gunner"]);
const GUNS: Record<string, "pistols" | "shotgun" | "rocket" | "spread"> = { pistol: "pistols", shotgun: "shotgun", rocket: "rocket", spread: "spread" };

/** The model as its rig builds it in the current look: materials, glow parts, outline flags, character light. */
function buildLook(model: ModelData, nodes: Map<string, TransformNode>, keep: (node: string) => boolean): Piece[] {
  const look = stage.look, id = model.id;
  const out: Piece[] = [];
  const perMaterial = (prefix: string, mats: Map<string, StandardMaterial>, node: string, outline?: (m: ModelMaterial) => boolean) => {
    for (const mesh of nodeMeshes(stage, model, node, nodes.get(node)!, prefix, mats, outline ? { outline } : {})) {
      out.push({ mesh, holder: mesh as Mesh, node, cls: mesh.name.slice(prefix.length + 1) });
    }
  };
  const root = nodes.get(contractOf(id).nodes[0]!.name)!;
  if (ENEMIES.has(id)) {
    const e = look.enemy;
    const skin = sharedSkin(stage, id, hex(look.rim.color).scale(look.character.rim));
    beginRig(stage, id, skin);
    const glow = stage.emissive(id + "Glow", e.eye, e.eyeGlow);
    const halo = stage.emissive("wispHaloM", e.horn, 1.3);
    const emblem = stage.emissive("bruteEmblemM", e.eye, 0.9);
    const byNode = buildEnemyModel(stage, model, {
      nodes: Object.fromEntries(nodes),
      glow: (n, mat) => (id === "wisp" && mat === "halo" ? halo : id === "brute" && n === "bruteShield" ? emblem : glow),
    });
    for (const [node, list] of byNode) {
      for (const mesh of list) {
        const inst = mesh as InstancedMesh;
        const isInstance = mesh.getClassName() === "InstancedMesh";
        out.push({ mesh, holder: isInstance ? inst.sourceMesh : (mesh as Mesh), node, cls: isInstance ? node : mesh.name.slice(node.length + 1) });
      }
    }
    stage.chars.tag(root, "enemy");
    return out;
  }
  // materials as the rig makes them: its glow material first, then the model's lit ones, once per model (blade: per
  // part, the sword and the scabbard are separate gear); the same creation order keeps the game's draw order
  const glowOf = (name: string, color: string, k: number) => { const m = stage.emissive(name, color, k); return () => m; };
  const matsFor = new Map<string, Map<string, StandardMaterial>>();
  const mats = (node: string): Map<string, StandardMaterial> => {
    const key = id === "blade" ? node : id;
    let m = matsFor.get(key);
    if (m) return m;
    if (id === "hero") m = modelMaterials(stage, "hero", model, glowOf("heroGlowM", look.hero.glow, 0.25));
    else if (id === "blade") m = modelMaterials(stage, node, model, glowOf(node === "sword" ? "edgeM" : "scabbardGlowM", look.hero.glow, 0.25), [node]);
    else if (id === "gauntlets") m = modelMaterials(stage, "gauntlets", model, glowOf("gauntGlowM", look.hero.glow, 0.6));
    else if (id === "whip") m = modelMaterials(stage, "whip", model, glowOf("whipHandleGlowM", look.hero.glow, 0.3));
    else if (id === "scythe") m = modelMaterials(stage, "scythe", model, glowOf("scytheEdgeM", look.hero.glow, 0.25));
    else if (GUNS[id]) m = modelMaterials(stage, id, model, glowOf("gunGlowM_" + id, gunColor(look, GUNS[id]!), 0.8));
    else if (id === "dummy") {
      m = modelMaterials(stage, "dummy", model, glowOf("dummyBull", look.accent, 0.8));
      const sash = model.materials.get("sash");
      if (sash && m.has("sash")) m.set("sash", stage.mat("dummy_sash", look.accent, finishOpts(sash.finish)));
    } else throw new Error(`no look builder for ${id}`);
    matsFor.set(key, m);
    return m;
  };
  for (const node of partNodes(model)) {
    if (!keep(node) || !nodes.has(node)) continue;
    if (id === "hero") perMaterial("hero_" + node, mats(node), node, heroOutlined);
    else perMaterial(node, mats(node), node);
  }
  stage.chars.tag(root, id === "dummy" ? "prop" : "hero");
  return out;
}

/** Neutral build: one plain mesh per part (joint x material) in its file colour, two-sided, no outline. */
function buildNeutral(model: ModelData, nodes: Map<string, TransformNode>, keep: (node: string) => boolean): Piece[] {
  const mats = new Map<string, ShaderMaterial>();
  const out: Piece[] = [];
  for (const p of model.parts) {
    if (!keep(p.node) || !nodes.has(p.node)) continue;
    let mat = mats.get(p.material);
    if (!mat) {
      mat = new ShaderMaterial(`ttNeutral_${p.material}`, scene, "ttNeutral", { attributes: ["position", "normal"], uniforms: ["world", "viewProjection", "albedo", "lightDir"] });
      mat.backFaceCulling = false;
      const c = model.materials.get(p.material)!.color;
      mat.setColor3("albedo", new Color3(c[0], c[1], c[2]));
      mats.set(p.material, mat);
    }
    const mesh = meshFromParts(scene, `${p.node}_${p.material}`, [p]);
    mesh.parent = nodes.get(p.node)!;
    mesh.material = mat;
    out.push({ mesh, holder: mesh, node: p.node, cls: p.material });
  }
  return out;
}

function setMode(mode: Mode): void {
  stage.applyLook(mode === "neutral" ? "plaza" : mode);
  const neutral = mode === "neutral";
  scene.postProcessesEnabled = !neutral;
  stage.glow.isEnabled = !neutral;
  scene.fogEnabled = !neutral;
  stage.pipeline.grainEnabled = false; // animated noise: sheets must be repeatable
  if (neutral) scene.clearColor = new Color4(NEUTRAL_BG[0] / 255, NEUTRAL_BG[1] / 255, NEUTRAL_BG[2] / 255, 1);
}

/** Centre and radius of the meshes' world bounds. */
function bounds(meshes: readonly AbstractMesh[]): { center: Vector3; radius: number } {
  const lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const m of meshes) {
    m.computeWorldMatrix(true);
    const b = m.getBoundingInfo().boundingBox;
    lo.minimizeInPlace(b.minimumWorld);
    hi.maximizeInPlace(b.maximumWorld);
  }
  if (!Number.isFinite(lo.x)) return { center: Vector3.Zero(), radius: 1 };
  return { center: lo.add(hi).scale(0.5), radius: Math.max(0.05, hi.subtract(lo).length() / 2) };
}

function placeCamera(center: Vector3, distance: number, view: { az: number; el: number }): void {
  const p = cameraPosition([center.x, center.y, center.z], distance, view);
  stage.camera.fov = FOV;
  // only the model is in the scene: a tight near / far keeps the depth precision of the ID render target high
  stage.camera.minZ = Math.max(0.02, distance * 0.05);
  stage.camera.maxZ = distance * 6;
  stage.camera.position.set(p[0]!, p[1]!, p[2]!);
  stage.camera.setTarget(center);
  stage.camera.getViewMatrix(true);
}

const raf = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * One frame on a cleared canvas. The DefaultRenderingPipeline sets `scene.autoClear = false` (its first post process
 * clears instead), so with the post chain off (neutral) nothing cleared the canvas colour and the views piled onto
 * each other (each tile showed every earlier view, and the previous sheet's model). Every frame is cleared
 * explicitly (colour, depth, stencil) before it is drawn, in every mode; the empty-frame guard in run() checks it.
 */
function renderFrame(): void {
  const engine = stage.engine;
  engine.restoreDefaultFramebuffer();
  engine.clear(scene.clearColor, true, true, true);
  scene.render();
}

/** Waits until every material and outline shader is compiled: two renders in a row read the same. */
async function settle(probe: () => Uint8ClampedArray): Promise<void> {
  await scene.whenReadyAsync();
  let last = "";
  for (let i = 0; i < 30; i++) {
    renderFrame();
    await raf();
    const px = probe();
    let h = 0;
    for (let k = 0; k < px.length; k += 97) h = (h * 31 + px[k]!) | 0;
    const sig = String(h);
    if (sig === last && i >= 3) return;
    last = sig;
  }
}

function readCanvas(ctx: CanvasRenderingContext2D): Uint8ClampedArray {
  ctx.drawImage(canvas, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

function sizeCanvas(tile: number): void {
  if (canvas.width === tile && canvas.height === tile) return;
  canvas.width = canvas.height = tile;
  canvas.style.width = canvas.style.height = `${tile}px`;
  stage.engine.resize();
}

/**
 * A frame with nothing in view, from where every model stands (built at the origin): the check that a sheet starts
 * on a clean canvas and leaves nothing behind. Any pixel of an earlier view or model shows up in it.
 */
function emptyFrame(ctx: CanvasRenderingContext2D): Uint8ClampedArray {
  placeCamera(new Vector3(0, 0.9, 0), 3.4, { az: 30, el: 10 });
  renderFrame();
  return readCanvas(ctx);
}

/**
 * The empty frame of every mode at the run's tile size, rendered before any model was built: what a clean empty
 * frame of that mode looks like (looks: sky colour, vignette, bloom of nothing; neutral: the flat background).
 */
const cleanEmpty = new Map<string, Uint8ClampedArray>();
async function cleanReference(mode: Mode, tile: number, ctx: CanvasRenderingContext2D): Promise<Uint8ClampedArray> {
  const key = `${mode}@${tile}`;
  let ref = cleanEmpty.get(key);
  if (!ref) {
    sizeCanvas(tile);
    setMode(mode);
    await scene.whenReadyAsync();
    emptyFrame(ctx);
    ref = emptyFrame(ctx);
    cleanEmpty.set(key, ref);
  }
  return ref;
}

interface ViewOut {
  az: number;
  el: number;
  /** Pixels of the model (not background). */
  coverage: number;
  /** neutral: back-face pixels. */
  magenta?: number;
  /** looks: per class [visible with the outline off, hidden by the outline]. */
  ink?: Record<string, [number, number]>;
  /** looks: the ink along the silhouette (audit.mjs silhouetteInk): ring width = outer / perimeter px. */
  line?: { perimeter: number; outer: number; inner: number[] };
}

interface RunResult {
  png: string;
  views: ViewOut[];
  meshes: number;
  outlined: number;
  distance: number;
  debug: { on?: string; off?: string } | null;
  /** Pixels of the empty frame that differ from a clean one, before the model is built and after it is hidden (must be 0). */
  stale: { before: number; after: number };
}

async function run(job: Job): Promise<RunResult> {
  const model = models.get(job.id);
  if (!model) throw new Error(`${job.id}: not loaded (${models.status.find((s) => s.id === job.id)?.status ?? "unknown"})`);
  const scratch = document.createElement("canvas");
  scratch.width = scratch.height = job.tile;
  const sc = scratch.getContext("2d", { willReadFrequently: true })!;
  const clean = await cleanReference(job.mode, job.tile, sc);
  sizeCanvas(job.tile);
  setMode(job.mode);
  // the canvas must hold nothing of the previous sheet (its views or its model)
  const before = countDiff(emptyFrame(sc), clean);
  const nodes = buildTree(model);
  const part = job.focus !== "model" && job.focus !== "head" ? job.focus : null;
  const keep = (node: string) => !part || rootOf(job.id, node) === part;
  const pieces = job.mode === "neutral" ? buildNeutral(model, nodes, keep) : buildLook(model, nodes, keep);
  if (!pieces.length) throw new Error(`${job.id}: nothing to draw for focus ${job.focus}`);
  const framed = job.focus === "head" ? pieces.filter((p) => p.node === "head") : pieces;
  if (!framed.length) throw new Error(`${job.id}: no parts on the head node`);
  const { center, radius } = bounds(framed.map((p) => p.mesh));
  const distance = job.distance ?? fitDistance(radius, FOV, job.focus === "head" ? 1.18 : 1.08);
  const list = job.views ?? views();
  const cols = job.cols ?? 8;
  const layout = sheetLayout(list.length, job.tile, cols);
  const sheet = document.createElement("canvas");
  sheet.width = layout.width;
  sheet.height = layout.height;
  const g = sheet.getContext("2d")!;
  g.fillStyle = "#15171c";
  g.fillRect(0, 0, sheet.width, sheet.height);
  const neutral = job.mode === "neutral";
  const lightDir = new Vector3();
  const neutralLight = () => {
    if (!neutral) return;
    // a headlight from up and left of the view: every visible side is lit with some modelling
    const f = stage.camera.getDirection(Vector3.Forward()), r = stage.camera.getDirection(Vector3.Right()), u = stage.camera.getDirection(Vector3.Up());
    lightDir.copyFrom(f.scale(-1).add(r.scale(-0.45)).add(u.scale(0.6))).normalize();
    for (const p of pieces) (p.holder.material as ShaderMaterial).setVector3("lightDir", lightDir);
  };
  placeCamera(center, distance, list[0]!);
  neutralLight();
  await settle(() => readCanvas(sc));
  const out: ViewOut[] = [];
  for (const [i, v] of list.entries()) {
    placeCamera(center, distance, v);
    neutralLight();
    renderFrame();
    const o: ViewOut = { az: v.az, el: v.el, coverage: 0 };
    if (neutral) {
      const px = readCanvas(sc);
      o.coverage = countCoverage(px, NEUTRAL_BG);
      o.magenta = countMagenta(px);
    }
    out.push(o);
    const t = layout.tiles[i]!;
    g.drawImage(canvas, t.x, t.y);
    g.font = "bold 15px Consolas, monospace";
    const label = viewLabel(v);
    g.fillStyle = "rgba(0,0,0,0.62)";
    g.fillRect(t.x, t.y, g.measureText(label).width + 12, 22);
    g.fillStyle = v.el > 0 ? "#9fe0ff" : v.el < 0 ? "#ffd27a" : "#ffffff";
    g.textBaseline = "middle";
    g.fillText(label, t.x + 6, t.y + 11);
    if (neutral && o.magenta) {
      const m = `back faces ${o.magenta} px`;
      g.fillStyle = "rgba(0,0,0,0.62)";
      g.fillRect(t.x, t.y + job.tile - 22, g.measureText(m).width + 12, 22);
      g.fillStyle = "#ff6bff";
      g.fillText(m, t.x + 6, t.y + job.tile - 11);
    }
  }
  const debug = job.debug && !neutral ? {} : null;
  if (!neutral) await inkPasses(pieces, center, distance, list, out, job.tile, debug);
  // with the model hidden the frame must be clean again
  for (const n of nodes.values()) if (!n.parent || n.parent === stage.root) n.setEnabled(false);
  const after = countDiff(emptyFrame(sc), clean);
  // header
  const what = job.focus === "model" ? "whole model" : job.focus === "head" ? "head close-up (whole model in place)" : `part: ${job.focus}`;
  const how = neutral
    ? "neutral: flat light, no post, no outline, BACK FACES MAGENTA"
    : `look ${job.mode}: the game's character light, rim, ${outlineMode === "ink" ? "ink outline" : "OLD Babylon outline"}, glow, bloom (grain off)`;
  g.fillStyle = "#f2f2f2";
  g.textBaseline = "middle";
  g.font = "bold 17px Segoe UI, Arial, sans-serif";
  g.fillText(`${job.id}  |  ${what}  |  ${how}  |  models: ${source}  |  file rest pose`, 8, 14);
  g.font = "14px Segoe UI, Arial, sans-serif";
  g.fillStyle = "#b9bfca";
  g.fillText(`az = where the camera stands: 0 front (+z), 90 the model's right (+x), 180 back, 270 left  |  el = camera height in deg (blue above, amber below; -14 = the game camera's lowest)  |  distance ${distance.toFixed(2)} m, fov ${FOV}`, 8, 34);
  return {
    png: sheet.toDataURL("image/png"),
    views: out,
    meshes: pieces.length,
    outlined: pieces.filter((p) => p.holder.renderOutline).length,
    distance,
    debug,
    stale: { before, after },
  };
}

/** The clean empty frames of every mode at the run's tile size, before any model is built (the CLI calls it first). */
async function prepare(tile: number): Promise<void> {
  const scratch = document.createElement("canvas");
  scratch.width = scratch.height = tile;
  const sc = scratch.getContext("2d", { willReadFrequently: true })!;
  for (const mode of ["neutral", "plaza", "neon", "golden", "eclipse"] as const) await cleanReference(mode, tile, sc);
}

/**
 * What the ink outline hides, per class and view: the same views rendered unlit into a render target without MSAA,
 * each class in its own flat colour, once with the outline exactly as the game draws it and once with none.
 * ID materials are made in the order of the game materials they stand in for: opaque meshes draw in material
 * order, and the old outline's damage depended on it.
 */
async function inkPasses(pieces: Piece[], center: Vector3, distance: number, list: { az: number; el: number }[], out: ViewOut[], size: number, debug: { on?: string; off?: string } | null): Promise<void> {
  const classes = [...new Set(pieces.map((p) => p.cls))];
  const inkColor = pieces.find((p) => p.holder.renderOutline)?.holder.outlineColor ?? hex(stage.look.outline.color);
  const ink = [Math.round(inkColor.r * 255), Math.round(inkColor.g * 255), Math.round(inkColor.b * 255)];
  const palette = idPalette(classes.length, [ink]);
  const saved = new Map<Mesh, Material | null>();
  const holders = [...new Set(pieces.map((p) => p.holder))].sort((a, b) => (a.material?.uniqueId ?? 0) - (b.material?.uniqueId ?? 0) || a.uniqueId - b.uniqueId);
  const idMats = new Map<string, ShaderMaterial>();
  for (const h of holders) {
    const cls = pieces.find((p) => p.holder === h)!.cls;
    let m = idMats.get(cls);
    if (!m) {
      m = new ShaderMaterial(`ttId_${cls}`, scene, "ttId", { attributes: ["position"], uniforms: ["world", "viewProjection", "idColor"] });
      const c = palette[classes.indexOf(cls)]!;
      m.setColor3("idColor", new Color3(c[0] / 255, c[1] / 255, c[2] / 255));
      idMats.set(cls, m);
    }
    saved.set(h, h.material);
    h.material = m;
  }
  const rtt = new RenderTargetTexture("ttIds", { width: size, height: size }, scene, { generateMipMaps: false, generateDepthBuffer: true, samples: 1 });
  rtt.renderList = pieces.map((p) => p.mesh);
  rtt.activeCamera = stage.camera;
  rtt.clearColor = new Color4(1, 1, 1, 1);
  const outlined = pieces.filter((p) => p.holder.renderOutline).map((p) => p.holder);
  await scene.whenReadyAsync();
  let raw: Uint8Array = new Uint8Array(0);
  const grab = async (): Promise<Int16Array> => {
    rtt.render();
    raw = (await rtt.readPixels()) as Uint8Array;
    return classify(raw, palette, ink, 8);
  };
  for (const [i, v] of list.entries()) {
    placeCamera(center, distance, v);
    scene.updateTransformMatrix(true);
    // twice the first time: the ID shaders and the outline compile on first use
    if (i === 0) { rtt.render(); await raf(); }
    const on = await grab();
    if (i === 0 && debug) debug.on = idImage(raw, size);
    for (const h of outlined) h.renderOutline = false;
    const off = await grab();
    if (i === 0 && debug) debug.off = idImage(raw, size);
    for (const h of outlined) h.renderOutline = true;
    const { visible, hidden } = hiddenByOutline(off, on, classes.length);
    const byClass: Record<string, [number, number]> = {};
    classes.forEach((c, k) => { if (visible[k]! > 0) byClass[c] = [visible[k]!, hidden[k]!]; });
    out[i]!.ink = byClass;
    out[i]!.line = silhouetteInk(off, on, size, size);
    out[i]!.coverage = visible.reduce((s: number, x: number) => s + x, 0);
  }
  rtt.dispose();
  for (const [h, m] of saved) h.material = m;
  for (const m of idMats.values()) m.dispose();
}

/** An ID render (bottom-up RGBA) as a PNG data URL, for --debug-ids. */
function idImage(px: Uint8Array, size: number): string {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

/** Geometry checks of a model as the game builds it (one layer per draw): open shells and close layers. */
function audit(id: ModelId) {
  const model = models.get(id);
  if (!model) throw new Error(`${id}: not loaded`);
  setMode("plaza");
  const nodes = buildTree(model);
  const pieces = buildLook(model, nodes, () => true);
  const layers = pieces.map((p) => {
    p.mesh.computeWorldMatrix(true);
    const w = p.mesh.getWorldMatrix();
    const P = p.holder.getVerticesData(VertexBuffer.PositionKind)!, N = p.holder.getVerticesData(VertexBuffer.NormalKind)!;
    const I = p.holder.getIndices()!;
    const positions = new Float32Array(P.length), normals = new Float32Array(N.length);
    const v = new Vector3(), n = new Vector3();
    for (let k = 0; k < P.length; k += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(P[k]!, P[k + 1]!, P[k + 2]!, w, v);
      Vector3.TransformNormalFromFloatsToRef(N[k]!, N[k + 1]!, N[k + 2]!, w, n);
      positions[k] = v.x; positions[k + 1] = v.y; positions[k + 2] = v.z;
      normals[k] = n.x; normals[k + 1] = n.y; normals[k + 2] = n.z;
    }
    return { name: `${p.node}/${p.cls}`, node: p.node, outlined: !!p.holder.renderOutline, positions, normals, indices: Array.from(I), local: { P, I } };
  });
  const width = stage.look.outline.width;
  const shells = layers.map((l) => ({ layer: l.name, node: l.node, root: rootOf(id, l.node), outlined: l.outlined, ...shellCheck(l.local.P, l.local.I) }));
  const close = closeLayers(layers, width);
  return { id, width, triangles: model.triangles, shells, close };
}

declare global {
  interface Window {
    turntable?: {
      ready: boolean;
      source: string;
      outline: string;
      status: typeof models.status;
      prepare: typeof prepare;
      run: typeof run;
      audit: typeof audit;
      /** The page's Stage (scripts that inspect the last build). */
      stage: Stage;
    };
  }
}
window.turntable = { ready: true, source, outline: outlineMode, status: models.status, prepare, run, audit, stage };
