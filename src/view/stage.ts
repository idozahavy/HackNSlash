import {
  Color3, Color4, DefaultRenderingPipeline, DirectionalLight, DynamicTexture, Engine, FresnelParameters, GlowLayer, HemisphericLight,
  ImageProcessingConfiguration, Scene, ShadowGenerator, StandardMaterial, TransformNode, UniversalCamera, Vector3,
  type AbstractMesh, type Effect, type Material,
} from "@babylonjs/core";
import { FLAT_GROUND, type Ground } from "../sim/ground";
import { CharacterLight } from "./charLight";
import { InkOutline } from "./inkOutline";
import { LOOKS, type Look, type LookName } from "./looks";
import { NO_MODELS, type ModelSet } from "./models/modelSet";
import { lightAxes, SHADOW_MAP_SIZE, shadowBoxEye, type ShadowBoxSpec, type Vec3 } from "./shadowBox";
import { dotTexture } from "./textures";

export const hex = (h: string): Color3 => Color3.FromHexString(h);
export const hex4 = (h: string, a = 1): Color4 => { const c = hex(h); return new Color4(c.r, c.g, c.b, a); };

/**
 * Babylon keeps compiled shaders on the engine and shares them between scenes, and each one keeps the code hook of the
 * material that compiled it first: for the plugin materials (character light, flash) that closure reaches the material
 * and through it the whole scene, so a disposed scene stayed in memory as long as its shaders were in use. The hook only
 * runs while a shader compiles; ready ones drop it.
 */
function releaseCompileHooks(engine: Engine): void {
  const cache = (engine as unknown as { _compiledEffects: Record<string, Effect> })._compiledEffects;
  for (const effect of Object.values(cache)) {
    if (!effect.isReady()) continue;
    const hooks = effect as unknown as { _processCodeAfterIncludes?: unknown; _processFinalCode?: unknown };
    hooks._processCodeAfterIncludes = undefined;
    hooks._processFinalCode = null;
  }
}

/**
 * Rendering setup shared by every view module: engine, scene, lights, shadows, glow,
 * post-processing and the material helpers that give the Twilight cel + rim look.
 */
export class Stage {
  readonly scene: Scene;
  readonly camera: UniversalCamera;
  readonly hemi: HemisphericLight;
  readonly sun: DirectionalLight;
  readonly shadows: ShadowGenerator;
  readonly glow: GlowLayer;
  /** Meshes drawn black into the glow layer: they never glow, but they hide glow behind them. */
  private readonly glowOccluders = new Set<number>();
  readonly pipeline: DefaultRenderingPipeline;
  readonly dot: DynamicTexture;
  look: Look = LOOKS.plaza;
  lookName: LookName = "plaza";
  /** Root for everything that depends on the current look; rebuilt on look change. */
  root: TransformNode;
  /**
   * The world's floor API (sim/ground.ts, read-only here): shadows, ground rings and decals ask it where
   * the floor is instead of assuming y = 0. The View sets it from the world; flat until then.
   */
  ground: Ground = FLAT_GROUND;
  /**
   * External 3D models (design/models/README.md), loaded before the View is built (game.ts; tests set it
   * directly). Scene-independent data: every look builds its rigs from it; a model that is absent keeps its
   * rig on the built-in primitives.
   */
  models: ModelSet = NO_MODELS;
  /**
   * Per-look character light (charLight.ts): characters take only their own hemi, sun and camera-side key, never
   * the world hemi / sun or the arena's lamps. Rigs call `chars.tag(root, group)` once built.
   */
  readonly chars: CharacterLight;
  /** The ink outline of every `outline()`d mesh (inkOutline.ts: an inverted hull, so it never inks layered parts). */
  readonly ink: InkOutline;
  /** The sun's shadow box while it follows the hero (the field; shadowBox.ts), null while it fits every caster (the arena). */
  private shadowBox: ShadowBoxSpec | null = null;
  private readonly shadowAxes = lightAxes({ x: 0, y: -1, z: 0 });
  private readonly shadowEye: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(readonly engine: Engine) {
    const scene = (this.scene = new Scene(engine));
    // Input is ours (src/input). Babylon's scene pointer handling would preventDefault every
    // pointerdown, which makes the browser drop mousedown/mousemove/mouseup while a button is held.
    scene.detachControl();
    scene.physicsEnabled = false; // physics is stepped by the fixed-step sim, not by rendering
    // the scene's outline renderer, before any mesh asks for Babylon's own (renderOutline makes one on first use)
    this.ink = InkOutline.install(scene);
    this.camera = new UniversalCamera("cam", new Vector3(0, 3, -10), scene);
    this.camera.fov = 0.9;
    this.camera.minZ = 0.1;
    this.camera.maxZ = 700;
    this.camera.inputs.clear();
    this.hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.5), scene);
    this.shadows = new ShadowGenerator(SHADOW_MAP_SIZE, this.sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.useShadowBox(null);
    this.glow = new GlowLayer("glow", scene, { mainTextureSamples: 2, blurKernelSize: 40 });
    this.glow.intensity = 0.55;
    this.glow.customEmissiveColorSelector = (mesh, _sub, mat, out) => {
      if (this.glowOccluders.has(mesh.uniqueId)) return void out.set(0, 0, 0, 1);
      // Babylon's default selection (thinGlowLayer._setEmissiveTextureAndColor)
      const m = mat as StandardMaterial;
      if (!m.emissiveColor) return void out.set(0, 0, 0, 0);
      const k = (m.emissiveTexture?.level ?? 1) * ((m as { emissiveIntensity?: number }).emissiveIntensity ?? 1);
      out.set(m.emissiveColor.r * k, m.emissiveColor.g * k, m.emissiveColor.b * k, m.alpha);
    };
    const p = (this.pipeline = new DefaultRenderingPipeline("pp", true, scene, [this.camera]));
    p.samples = 4;
    p.fxaaEnabled = true;
    p.bloomEnabled = true;
    p.bloomKernel = 64;
    p.bloomScale = 0.5;
    p.imageProcessingEnabled = true;
    p.chromaticAberrationEnabled = true;
    p.chromaticAberration.aberrationAmount = 0;
    p.grainEnabled = true;
    this.dot = dotTexture(scene);
    this.root = new TransformNode("lookRoot", scene);
    this.chars = new CharacterLight(this);
  }

  static createEngine(canvas: HTMLCanvasElement): Engine {
    return new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: true, antialias: true }, true);
  }

  static create(canvas: HTMLCanvasElement): Stage {
    return new Stage(Stage.createEngine(canvas));
  }

  /**
   * Disposes the Babylon scene with everything in it; the engine and its canvas stay for the next Stage. Physics must
   * be gone already (World.dispose).
   */
  dispose(): void {
    this.scene.dispose();
    releaseCompileHooks(this.engine);
  }

  /** Applies lights, fog and post settings for a look. Callers rebuild their look-dependent meshes. */
  applyLook(name: LookName): void {
    const look = (this.look = LOOKS[name]);
    this.lookName = name;
    this.root.dispose(false, true);
    this.root = new TransformNode("lookRoot", this.scene);
    this.shadows.getShadowMap()!.renderList!.length = 0;
    const s = this.scene;
    s.clearColor = hex4(look.sky[1]);
    s.fogMode = Scene.FOGMODE_EXP2;
    s.fogColor = hex(look.fog);
    s.fogDensity = look.fogDensity;
    s.ambientColor = hex(look.hemi.ground).scale(0.6);
    this.hemi.diffuse = hex(look.hemi.sky);
    this.hemi.groundColor = hex(look.hemi.ground);
    this.hemi.intensity = look.hemi.intensity;
    this.hemi.specular = Color3.Black();
    const d = new Vector3(...look.sun.dir).normalize();
    this.sun.direction = d;
    this.sun.position = d.scale(-34);
    this.useShadowBox(null); // a scene whose shadows follow the hero sets its box again (field.ts)
    this.sun.diffuse = hex(look.sun.color);
    this.sun.intensity = look.sun.intensity;
    this.sun.specular = hex(look.sun.color).scale(0.6);
    this.chars.applyLook();
    const ip = this.pipeline.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.contrast = look.post.contrast;
    ip.exposure = look.post.exposure;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = look.post.vignette;
    ip.vignetteColor = hex4(look.post.vignetteColor, 0);
    ip.vignetteStretch = 0.3;
    this.pipeline.bloomThreshold = look.post.bloomThreshold;
    this.pipeline.bloomWeight = look.post.bloomWeight;
    this.pipeline.grainEnabled = look.post.grain > 0;
    this.pipeline.grain.intensity = look.post.grain;
    this.pipeline.grain.animated = true;
  }

  /**
   * How the sun's shadow map is framed. null (the arena): Babylon fits it to every caster each frame inside a
   * 1-90 m depth slab from the sun 34 m up-sun of the centre, which holds the 17.5 m arena. A box (the field,
   * playtest 2 #10; shadowBox.ts): a fixed-size box that `followShadows` keeps on the hero, through Babylon's
   * fixed-frustum path (shadowFrustumSize: a square ortho box round the light, no per-frame caster fit).
   */
  useShadowBox(box: ShadowBoxSpec | null): void {
    this.shadowBox = box;
    const sun = this.sun;
    sun.autoUpdateExtends = !box;
    sun.shadowFrustumSize = box ? box.half * 2 : 0;
    sun.shadowMinZ = box ? 0 : 1;
    sun.shadowMaxZ = box ? box.depth : 90;
    this.shadows.bias = box ? box.bias : 0.0015;
    this.shadows.frustumEdgeFalloff = box ? box.falloff : 0;
  }

  /** Once per frame before the scene renders (View.render): centres a following shadow box on `focus` (the hero). */
  followShadows(focus: Readonly<Vec3>): void {
    const box = this.shadowBox;
    if (!box) return;
    const e = shadowBoxEye(lightAxes(this.sun.direction, this.shadowAxes), focus, box, this.shadowEye);
    this.sun.position.set(e.x, e.y, e.z);
  }

  /** Lit material with the look's rim light (cel-ish shading comes from zero specular + strong rim). */
  mat(name: string, color: string, o: { spec?: number; power?: number; rim?: boolean; rimScale?: number } = {}): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = hex(color);
    const s = o.spec ?? 0;
    m.specularColor = new Color3(s, s, s);
    m.specularPower = o.power ?? 48;
    if (o.rim !== false) {
      const f = new FresnelParameters();
      f.leftColor = hex(this.look.rim.color).scale(o.rimScale ?? 0.8);
      f.rightColor = Color3.Black();
      f.power = this.look.rim.power;
      f.bias = this.look.rim.bias;
      m.emissiveFresnelParameters = f;
    }
    m.maxSimultaneousLights = 8;
    return m;
  }

  /** Unlit glowing material (eyes, windows, magic). */
  emissive(name: string, color: string, strength = 1): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.disableLighting = true;
    m.emissiveColor = hex(color).scale(strength);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    return m;
  }

  /** The ink outline (drawn by `ink`): the look's colour and width, along the mesh's normals in its own units. */
  outline<T extends AbstractMesh>(mesh: T): T {
    mesh.renderOutline = true;
    mesh.outlineColor = hex(this.look.outline.color);
    mesh.outlineWidth = this.look.outline.width;
    return mesh;
  }

  caster<T extends AbstractMesh>(mesh: T): T {
    this.shadows.addShadowCaster(mesh, false);
    return mesh;
  }

  /** Keeps a mesh out of the glow layer (bloom already lifts it; the halo would smear it). */
  noGlow<T extends AbstractMesh>(mesh: T): T {
    this.glow.addExcludedMesh(mesh as never);
    mesh.onDisposeObservable.add(() => this.glow.removeExcludedMesh(mesh as never));
    return mesh;
  }

  /**
   * Opaque bodies that must not glow (raw emissive would bloom them: hurt flashes, rim skins) but must hide
   * glow behind them. `noGlow` leaves a mesh out of the glow pass entirely, so a glowing ring behind the
   * hero bled through his body (playtest 1).
   */
  glowOccluder<T extends AbstractMesh>(mesh: T): T {
    this.glowOccluders.add(mesh.uniqueId);
    mesh.onDisposeObservable.add(() => this.glowOccluders.delete(mesh.uniqueId));
    return mesh;
  }

  disposeMaterial(m: Material | null): void {
    m?.dispose(false, true);
  }
}
