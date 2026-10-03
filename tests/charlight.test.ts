import "./helpers/viewShims";
import { MeshBuilder, NullEngine, PointLight, StandardMaterial, Vector3, type AbstractMesh, type Light, type Node } from "@babylonjs/core";
import { defaultPixelShader } from "@babylonjs/core/Shaders/default.fragment";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import type { World } from "../src/sim/world";
import { CHAR_LAYER, FINAL_DIFFUSE_RE, type CharLightPlugin } from "../src/view/charLight";
import { LOOK_NAMES, LOOKS } from "../src/view/looks";
import { NO_MODELS } from "../src/view/models/modelSet";
import { FRESNEL_RE } from "../src/view/rig/enemy/instanceFlash";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { fixtureModels } from "./helpers/fixtureModels";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Per-look character light (round 10, src/view/charLight.ts): characters are lit by their own lights only, the
 * environment keeps its lights, and every lit character material carries the character shading with its look's
 * numbers. The colours themselves are measured in the browser: `npm run charlight-check`.
 */

describe("shader injection points (fails when a Babylon upgrade moves them)", () => {
  const src = defaultPixelShader.shader;
  test("the StandardMaterial composition line the character light replaces is there, once", () => {
    expect(src.match(new RegExp(FINAL_DIFFUSE_RE, "g"))?.length).toBe(1);
    expect(src).toContain("#define CUSTOM_FRAGMENT_BEFORE_FOG");
  });
  test("the emissive fresnel line the enemy flash replaces is there, once", () => {
    expect(src.match(new RegExp(FRESNEL_RE.slice(1), "g"))?.length).toBe(1);
  });
});

describe.each(LOOK_NAMES)("%s look: character light numbers", (name) => {
  const c = LOOKS[name].character;
  test("colours are hex, intensities and exposures positive, lift and guard in range", () => {
    for (const h of [c.hemi.sky, c.hemi.ground, c.key.color, c.sun.color]) expect(h).toMatch(/^#[0-9a-f]{6}$/i);
    for (const v of [c.hemi.intensity, c.key.intensity, c.sun.intensity, c.exposure.hero, c.exposure.enemy, c.exposure.prop, c.rim]) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(4);
    }
    for (const v of [c.lift.hero, c.lift.enemy, c.lift.prop]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0.4);
    }
    // below 1: the guard's cap must stay under the bloom threshold, or bright designed colours bloom again
    expect(c.bloomGuard).toBeGreaterThan(0.5);
    expect(c.bloomGuard).toBeLessThan(1);
  });
});

/** Roots whose meshes are characters (rigs by kind, the hero, the enemy part sources, thrown weapons, the lash). */
const CHAR_ROOT = /^(hero|imp|wisp|brute|gunner|dummy|enemyPartSources|enemyThinParts|thrownBlade\d+|thrownScythe\d+|whipLash|whipLink|whipPopper)$/;
const isCharacter = (m: Node): boolean => {
  for (let n: Node | null = m; n; n = n.parent) if (CHAR_ROOT.test(n.name)) return true;
  return false;
};
const OWN = new Set(["charHemi", "charSun", "charKey"]);

describe.each([["primitive rigs", () => NO_MODELS], ["fixture models", fixtureModels]] as const)("character light in the View (%s)", (_name, models) => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  // the game renders the scene after the view update (game.ts); the character light syncs its lights before it
  const draw = () => {
    view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
    stage.scene.render();
  };

  beforeAll(async () => {
    h = await headlessWorld(1);
    world = h.world;
    stage = new Stage(new NullEngine() as never);
    stage.models = models();
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    for (const kind of ["imp", "wisp", "brute", "gunner"] as const) world.spawn(kind, 1, { x: 0, z: 3 });
    draw();
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  const lights = () => stage.scene.lights;
  const own = () => lights().filter((l) => OWN.has(l.name));

  test("characters have their own three lights; every other light leaves them alone", () => {
    expect(own().map((l) => l.name).sort()).toEqual(["charHemi", "charKey", "charSun"]);
    for (const l of lights()) {
      if (OWN.has(l.name)) {
        expect(l.includeOnlyWithLayerMask, l.name).toBe(CHAR_LAYER);
        expect(l.excludeWithLayerMask, l.name).toBe(0);
      } else expect(l.excludeWithLayerMask & CHAR_LAYER, l.name).toBe(CHAR_LAYER);
    }
    expect(lights().some((l) => l.name === "heroKey")).toBe(false);
  });

  test("character meshes, and only they, carry the character layer", () => {
    const meshes = stage.scene.meshes;
    const chars = meshes.filter(isCharacter);
    expect(chars.some((m) => m.name.startsWith("hero"))).toBe(true);
    for (const m of meshes) expect((m.layerMask & CHAR_LAYER) !== 0, m.name).toBe(isCharacter(m));
  });

  test("every lit character material has the character shading with the look's numbers; no environment material does", () => {
    const c = LOOKS.plaza.character, post = LOOKS.plaza.post;
    const cap = (c.bloomGuard * post.bloomThreshold) / post.exposure;
    const plugin = (mat: StandardMaterial) => mat.pluginManager?.getPlugin<CharLightPlugin>("CharLight") ?? null;
    let heroMats = 0;
    for (const m of stage.scene.meshes) {
      const mat = m.material;
      if (!(mat instanceof StandardMaterial) || mat.disableLighting) continue;
      const p = plugin(mat);
      if (!isCharacter(m)) {
        expect(p, `${m.name} (${mat.name})`).toBeNull();
        continue;
      }
      expect(p, `${m.name} (${mat.name})`).not.toBeNull();
      const group = /^(imp|wisp|brute|gunner)/.test(mat.name) ? "enemy" : dummyOf(m) ? "prop" : "hero";
      expect(p!.values.x, mat.name).toBe(c.exposure[group]);
      expect(p!.values.w, mat.name).toBe(c.lift[group]);
      expect(p!.values.y, mat.name).toBeCloseTo(cap, 6);
      if (group === "hero") heroMats++;
    }
    expect(heroMats).toBeGreaterThan(3);
  });

  test("light reach follows the layer: the character key lights the hero, not the floor; the arena's lamp the reverse", () => {
    const key = own().find((l) => l.name === "charKey")!;
    const plazaLamp = lights().find((l) => l.name === "plazaL")!;
    const hero = stage.scene.meshes.find((m) => isCharacter(m) && m.name.startsWith("hero") && m.material)!;
    const env = stage.scene.meshes.find((m) => !isCharacter(m) && m.material instanceof StandardMaterial && !(m.material as StandardMaterial).disableLighting)!;
    expect(key.canAffectMesh(hero)).toBe(true);
    expect(key.canAffectMesh(env)).toBe(false);
    expect(plazaLamp.canAffectMesh(hero)).toBe(false);
    expect(plazaLamp.canAffectMesh(env)).toBe(true);
  });

  test("a light added later (a spell, a new lamp) skips the characters from the next frame on", () => {
    const l: Light = new PointLight("later", new Vector3(0, 2, 0), stage.scene);
    const probe: AbstractMesh = MeshBuilder.CreateBox("probe", {}, stage.scene);
    probe.layerMask |= CHAR_LAYER;
    try {
      draw();
      expect(l.canAffectMesh(probe)).toBe(false);
    } finally {
      l.dispose();
      probe.dispose();
    }
  });

  test("a look switch builds the new look's character lights and re-lights the rigs", () => {
    view.setLook("eclipse");
    draw();
    expect(own().map((l) => l.name).sort()).toEqual(["charHemi", "charKey", "charSun"]);
    const key = own().find((l) => l.name === "charKey")!;
    expect(key.diffuse.toHexString().toLowerCase()).toBe(LOOKS.eclipse.character.key.color);
    for (const m of stage.scene.meshes) expect((m.layerMask & CHAR_LAYER) !== 0, m.name).toBe(isCharacter(m));
  });
});

function dummyOf(m: Node): boolean {
  for (let n: Node | null = m; n; n = n.parent) if (n.name === "dummy") return true;
  return false;
}
