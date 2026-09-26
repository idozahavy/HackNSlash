import {
  AbstractMesh, Color3, DirectionalLight, HemisphericLight, MaterialPluginBase, StandardMaterial, Vector3, Vector4,
  type Camera, type Light, type Material, type MaterialDefines, type Node, type Scene, type TransformNode, type UniformBuffer,
} from "@babylonjs/core";
import type { Look } from "./looks";

/**
 * Per-look character light (round 10 decision): the characters (the hero and his weapons, enemies, training
 * dummies) are lit by their own three lights per look (an ambient hemi, a sun along the world sun's direction and a
 * key that follows the camera), never by the world's hemi / sun or the arena's local lamps, and their lit colour is
 * scaled per look and held under the look's bloom threshold. The model files' designed colours then read the same
 * in every look and from every side; the environment's lighting is untouched (the character lights reach only
 * meshes with CHAR_LAYER, the environment lights skip them).
 *
 * The numbers live in `Look.character` (looks.ts); `npm run charlight-check` measures the result per material.
 */

/** Layer bit every character mesh carries (lights include / exclude by it; cameras still see the mesh). */
export const CHAR_LAYER = 0x10000000;

/** Exposure group of a character material: the hero and his weapons, enemy skins, props (training dummies). */
export type CharGroup = "hero" | "enemy" | "prop";

/** Knee of the bloom guard's soft shoulder, as a share of the cap: lit colours below it are left alone. */
const KNEE = 0.55;
/** The most the lift raises a dark lit colour (deep shade would otherwise wash out). */
const MAX_LIFT = 2;

/**
 * Where the camera-side key comes from, in camera space: up and to the left of the view, so a character's
 * visible side is lit with some modelling (the side toward the light is brighter).
 */
const KEY_RIGHT = 0.45, KEY_DOWN = 0.6;

const LUM = "vec3(0.2126, 0.7152, 0.0722)";
/** The StandardMaterial composition line the plugin replaces (Babylon's default.fragment, default branch). */
export const FINAL_DIFFUSE_RE =
  "vec3\\s*finalDiffuse\\s*=\\s*clamp\\(\\s*diffuseBase\\s*\\*\\s*diffuseColor\\s*\\+\\s*emissiveColor\\s*\\+\\s*vAmbientColor\\s*,\\s*0\\.0\\s*,\\s*1\\.0\\s*\\)\\s*\\*\\s*baseColor\\.rgb\\s*;";

/**
 * Character shading on top of Babylon's StandardMaterial:
 * - the lit colour (diffuse, no longer clamped to the material colour: a dark palette can be lifted) is scaled by
 *   the group's exposure;
 * - its saturation is pulled back (bright colours less): the look's ACES tone map and contrast push saturation up,
 *   a cobalt coat came out royal blue;
 * - dark lit colours are lifted a little more than bright ones (the post contrast and ACES toe crush them first; the
 *   lift scales by luminance, so hues stay);
 * - lit colour + specular (+ the enemy rim, which is designed light too) pass a soft shoulder that keeps their linear
 *   luminance (what the bloom pass compares with its threshold) under the cap, so bright designed colours (silver
 *   hair, pale skin, steel, cyan horns) never bloom;
 * - events are added after the shoulder, as bright as before: hit flashes, the hero's hurt / surge / dodge rim, enemy
 *   tints (InstanceFlashPlugin's flashEmit), the whip lash's glow.
 */
export class CharLightPlugin extends MaterialPluginBase {
  /**
   * x = exposure, y = cap (linear luminance; the shoulder starts at KNEE of it), z = saturation kept (1 = all),
   * w = lift (dark lit colours rise by up to MAX_LIFT).
   */
  readonly values = new Vector4(1, 1e6, 1, 0);

  constructor(material: Material) {
    super(material, "CharLight", 210, { CHARLIGHT: false });
    this._enable(true);
  }

  override getClassName(): string {
    return "CharLightPlugin";
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines["CHARLIGHT"] = true;
  }

  override getUniforms(): { ubo: Array<{ name: string; size: number; type: string }>; fragment: string } {
    return { ubo: [{ name: "charLight", size: 4, type: "vec4" }], fragment: "#ifdef CHARLIGHT\nuniform vec4 charLight;\n#endif" };
  }

  override bindForSubMesh(ubo: UniformBuffer): void {
    ubo.updateVector4("charLight", this.values);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      ["!" + FINAL_DIFFUSE_RE]:
        "\n#ifdef CHARLIGHT\n" +
        "vec3 charEmit=clamp(emissiveColor+vAmbientColor,0.0,1.0)*baseColor.rgb;\n" +
        "vec3 finalDiffuse=diffuseBase*diffuseColor*baseColor.rgb*charLight.x;\n" +
        `float chY=dot(finalDiffuse,${LUM});\n` +
        "float chS=min(chY,1.0);\n" +
        "finalDiffuse=mix(vec3(chY),finalDiffuse,charLight.z+(1.0-charLight.z)*chS*chS);\n" +
        `finalDiffuse*=min(${MAX_LIFT.toFixed(1)},pow(max(chY,1e-3),-charLight.w));\n` +
        "#else\n" +
        "vec3 finalDiffuse=clamp(diffuseBase*diffuseColor+emissiveColor+vAmbientColor,0.0,1.0)*baseColor.rgb;\n" +
        "#endif\n",
      CUSTOM_FRAGMENT_BEFORE_FOG:
        "#if defined(CHARLIGHT) && !defined(EMISSIVEASILLUMINATION) && !defined(LINKEMISSIVEWITHDIFFUSE)\n" +
        "{\n" +
        "#if defined(FLASHINST) && defined(EMISSIVEFRESNEL)\n" +
        "color.rgb+=charEmit;\n" + // enemy skin: this is the rim (its flash is in flashEmit)
        "#endif\n" +
        // color.rgb is gamma space here (the material converts to linear for the post chain right after)
        `float chL=dot(pow(max(color.rgb,vec3(0.0)),vec3(2.2)),${LUM});\n` +
        `float chK=charLight.y*${KNEE.toFixed(2)};\n` +
        "if(chL>chK){\n" +
        "float chR=max(charLight.y-chK,1e-4);\n" +
        "float chT=chK+chR*(1.0-exp(-(chL-chK)/chR));\n" +
        "color.rgb*=pow(chT/chL,1.0/2.2);\n" +
        "}\n" +
        "#if defined(FLASHINST) && defined(EMISSIVEFRESNEL)\n" +
        // half white: on the lifted body a flash in the body's own colour would barely read
        "color.rgb+=flashEmit*mix(baseColor.rgb,vec3(1.0),0.5);\n" +
        "#else\n" +
        "color.rgb+=charEmit;\n" +
        "#endif\n" +
        "}\n" +
        "#endif\n",
    };
  }
}

/** What the character light needs from the Stage (a structural type: stage.ts owns this module's instance). */
interface CharStage {
  readonly scene: Scene;
  readonly camera: Camera;
  readonly look: Look;
  readonly root: TransformNode;
}

const hex = (h: string): Color3 => Color3.FromHexString(h);
const AX = new Vector3(1, 0, 0), AY = new Vector3(0, 1, 0), AZ = new Vector3(0, 0, 1);

/**
 * Owns the character lights of the current look and marks character meshes and materials. The Stage makes one;
 * `applyLook` after each look change, `tag` after a rig is built.
 */
export class CharacterLight {
  private readonly own = new Set<Light>();
  private key: DirectionalLight | null = null;
  private readonly f = new Vector3();
  private readonly r = new Vector3();
  private readonly u = new Vector3();

  constructor(private readonly stage: CharStage) {
    stage.scene.onBeforeRenderObservable.add(() => {
      this.sync();
      this.aim();
    });
  }

  /**
   * Every light but the character lights (the world hemi and sun, arena lamps, neon signs, field braziers, lights
   * added later) skips the characters. Runs before every frame (a few lights to look at), because Babylon announces
   * new lights only on the next tick (onNewLightAddedObservable), after they may already have drawn a frame.
   */
  sync(): void {
    for (const l of this.stage.scene.lights) {
      if (!this.own.has(l) && (l.excludeWithLayerMask & CHAR_LAYER) === 0) l.excludeWithLayerMask |= CHAR_LAYER;
    }
  }

  /** The look's character ambient, sun and key, under the look root (a look change disposes them with it). */
  applyLook(): void {
    const { scene, look, root } = this.stage;
    const c = look.character;
    this.own.clear();
    const own = <T extends HemisphericLight | DirectionalLight>(l: T, color: string, intensity: number, spec: number): T => {
      l.parent = root;
      l.diffuse = hex(color);
      l.specular = hex(color).scale(spec);
      l.intensity = intensity;
      l.includeOnlyWithLayerMask = CHAR_LAYER;
      this.own.add(l);
      return l;
    };
    const hemi = own(new HemisphericLight("charHemi", new Vector3(0, 1, 0), scene), c.hemi.sky, c.hemi.intensity, 0);
    hemi.groundColor = hex(c.hemi.ground);
    own(new DirectionalLight("charSun", new Vector3(...look.sun.dir).normalize(), scene), c.sun.color, c.sun.intensity, 0.6);
    // a sheen only: the key sits near the view axis, so its highlights would cover whole camera-facing metal plates
    this.key = own(new DirectionalLight("charKey", new Vector3(0, -1, 1), scene), c.key.color, c.key.intensity, 0.2);
    this.sync();
    this.aim();
  }

  /**
   * Marks everything under `root` as a character of `group`: meshes get CHAR_LAYER (lit by the character lights
   * only), lit StandardMaterials get the character shading with the group's exposure. Call after the rig is built.
   */
  tag(root: Node, group: CharGroup): void {
    const meshes = root.getChildMeshes(false);
    if (root instanceof AbstractMesh) meshes.push(root);
    for (const m of meshes) {
      this.mark(m);
      const mat = m.material;
      if (mat instanceof StandardMaterial && !mat.disableLighting) this.shade(mat, group);
    }
  }

  /** CHAR_LAYER on one mesh (instanced enemy parts: their hidden source decides which lights reach them). */
  mark(mesh: AbstractMesh): void {
    mesh.layerMask |= CHAR_LAYER;
  }

  /** The character shading on one material (idempotent: a shared material keeps one plugin). */
  shade(mat: StandardMaterial, group: CharGroup): void {
    const p = mat.pluginManager?.getPlugin<CharLightPlugin>("CharLight") ?? new CharLightPlugin(mat);
    const { character: c, post } = this.stage.look;
    const cap = (c.bloomGuard * post.bloomThreshold) / post.exposure;
    p.values.set(c.exposure[group], cap, c.saturation, c.lift[group]);
  }

  /** The key follows the camera: from up and left of the view toward what it looks at. */
  private aim(): void {
    const key = this.key;
    if (!key) return;
    const cam = this.stage.camera;
    cam.getDirectionToRef(AZ, this.f);
    cam.getDirectionToRef(AX, this.r);
    cam.getDirectionToRef(AY, this.u);
    key.direction.copyFrom(this.f).addInPlace(this.r.scaleInPlace(KEY_RIGHT)).subtractInPlace(this.u.scaleInPlace(KEY_DOWN)).normalize();
  }
}
