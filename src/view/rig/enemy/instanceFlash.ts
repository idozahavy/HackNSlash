import { MaterialPluginBase, type AbstractMesh, type Material, type MaterialDefines } from "@babylonjs/core";

/**
 * Per-instance vec4 each enemy part carries: x = hit flash, yzw = flat tint (Ice slow). A thin-instance attribute
 * of the kind part's mesh in the game (thinParts.ts), an instanced buffer of the source's InstancedMeshes in tools.
 */
export const FLASH_BUFFER = "flash";

/** The emissive fresnel line of Babylon's default.fragment the plugin replaces ("!" = a regex injection point). */
export const FRESNEL_RE =
  "!emissiveColor\\s*\\*=\\s*emissiveLeftColor\\.rgb\\s*\\*\\s*\\(1\\.0\\s*-\\s*emissiveFresnelTerm\\)\\s*\\+\\s*emissiveFresnelTerm\\s*\\*\\s*emissiveRightColor\\.rgb\\s*;";

/**
 * Hit flash and tint per instance for the shared enemy skin (perf PERF-007: enemies of a kind draw their
 * parts as instances of one mesh set with one material, so the flash can no longer live in a per-rig
 * material).
 *
 * The skin's rim look is Babylon's emissive fresnel: emission = emissiveColor (white) x mix(left, right, F)
 * with left = the rim colour and right = black. HitReact used to flash a rig by writing left = rim + k and
 * right = (k, 0.95k, 0.9k) + tint into that rig's material; this plugin adds the same terms from the
 * instance's vec4 inside the shader, so every rig flashes and tints on its own and looks as before.
 */
export class InstanceFlashPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, "InstanceFlash", 200, { FLASHINST: false });
    this._enable(true);
  }

  override getClassName(): string {
    return "InstanceFlashPlugin";
  }

  override prepareDefines(defines: MaterialDefines, _scene: unknown, mesh: AbstractMesh): void {
    defines["FLASHINST"] = hasFlash(mesh);
  }

  override getAttributes(attributes: string[], _scene: unknown, mesh: AbstractMesh): void {
    if (hasFlash(mesh)) attributes.push(FLASH_BUFFER);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === "vertex") {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `#ifdef FLASHINST\nattribute vec4 ${FLASH_BUFFER};\nvarying vec4 vFlash;\n#endif`,
        CUSTOM_VERTEX_MAIN_END: `#ifdef FLASHINST\nvFlash = ${FLASH_BUFFER};\n#endif`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: "#ifdef FLASHINST\nvarying vec4 vFlash;\n#endif",
      // The fresnel mix of Babylon's standard fragment shader, with the instance's flash and tint added. The flash
      // part is kept apart in flashEmit: the character light (charLight.ts) holds the rim under the bloom guard
      // but adds hits and tints after it; without that plugin it simply joins the emission again.
      [FRESNEL_RE]:
        "\n#ifdef FLASHINST\n" +
        "vec3 flashEmit=emissiveColor*(vec3(vFlash.x)*(1.0-emissiveFresnelTerm)+emissiveFresnelTerm*(vFlash.x*vec3(1.0,0.95,0.9)+vFlash.yzw));\n" +
        "emissiveColor*=emissiveLeftColor.rgb*(1.0-emissiveFresnelTerm)+emissiveFresnelTerm*emissiveRightColor.rgb;\n" +
        "#ifndef CHARLIGHT\n" +
        "emissiveColor+=flashEmit;\n" +
        "#endif\n" +
        "#else\n" +
        "emissiveColor*=emissiveLeftColor.rgb*(1.0-emissiveFresnelTerm)+emissiveFresnelTerm*emissiveRightColor.rgb;\n" +
        "#endif\n",
    };
  }
}

function hasFlash(mesh: AbstractMesh | undefined): boolean {
  const m = mesh as { instancedBuffers?: Record<string, unknown>; _userThinInstanceBuffersStorage?: { data: Record<string, unknown> } } | undefined;
  const b = m?.instancedBuffers;
  return (!!b && FLASH_BUFFER in b) || !!m?._userThinInstanceBuffersStorage?.data[FLASH_BUFFER];
}
