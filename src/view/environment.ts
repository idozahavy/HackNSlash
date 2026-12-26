import { Mesh, MeshBuilder, ParticleSystem, Vector3 } from "@babylonjs/core";
import { hex4, type Stage } from "./stage";
import { skyTexture, starTexture } from "./textures";

/**
 * Sky dome, stars and sun disc / eclipse corona: the part of a scene's look that has nothing to do with
 * its ground layout, so both the plaza (view/arena.ts) and the field (view/field.ts) share it.
 */
export function buildSky(stage: Stage): void {
  const { scene, look } = stage;
  const root = stage.root;
  const P = <T extends Mesh>(m: T): T => { m.parent = root; m.isPickable = false; return m; };

  const dome = P(MeshBuilder.CreateSphere("sky", { diameter: 900, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene));
  // emissive colour is added to the emissive texture, so it must be black for texture-only glow
  const skyM = stage.emissive("skyM", "#000000", 0);
  const skyTex = skyTexture(look, scene);
  skyTex.vScale = -1;
  skyTex.vOffset = 1; // v' = 1 - v stays in 0..1 under the clamp (textures.ts skyTexture)
  skyM.emissiveTexture = skyTex;
  skyM.fogEnabled = false;
  skyM.backFaceCulling = false;
  dome.material = skyM;
  dome.infiniteDistance = true;
  stage.noGlow(dome);
  if (look.stars) {
    const s = P(MeshBuilder.CreateSphere("stars", { diameter: 880, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene));
    const sm = stage.emissive("starsM", "#000000", 0);
    const st = starTexture(scene, look.stars === "breaks");
    if (look.stars === "breaks") st.level = 1.4; // brighter than the clear-sky field: they must read between the rain streaks
    st.vScale = -1;
    st.uScale = 3;
    sm.emissiveTexture = st;
    sm.opacityTexture = st;
    sm.fogEnabled = false;
    sm.backFaceCulling = false;
    s.material = sm;
    s.infiniteDistance = true;
    stage.noGlow(s);
  }
  if (look.sunDisc) {
    const sd = P(MeshBuilder.CreateDisc("sunDisc", { radius: 26, tessellation: 48 }, scene));
    sd.material = stage.emissive("sunM", look.sunDisc, 1.4);
    sd.material.fogEnabled = false;
    sd.position.set(-150, 22, 230);
    sd.billboardMode = Mesh.BILLBOARDMODE_ALL;
  }
  if (look.eclipse) {
    const pos = new Vector3(-60, 70, 230);
    const corona = P(MeshBuilder.CreateDisc("corona", { radius: 30, tessellation: 64 }, scene));
    corona.material = stage.emissive("coronaM", "#ff2a4a", 1.6);
    corona.material.fogEnabled = false;
    corona.position = pos;
    corona.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const disc = P(MeshBuilder.CreateDisc("blackSun", { radius: 26, tessellation: 64 }, scene));
    disc.material = stage.emissive("blackSunM", "#000000", 0);
    disc.material.fogEnabled = false;
    disc.position = pos.add(new Vector3(0, 0, -2));
    disc.billboardMode = Mesh.BILLBOARDMODE_ALL; // stays in the glow pass to black out the corona's centre
  }
}

/**
 * Rain (neon) or ember (eclipse) weather, centred a little ahead of the hero's usual spot. `follow`
 * (the free-roam field, Opus pass): the volume is centred on where the camera looks and rides with it
 * over the terrain, instead of hanging over one spot of a 200 m map; it stays smaller than the orbit
 * distance so the camera is always outside it (a drop passing the lens is a screen-wide streak, which
 * is what the wide field shots showed), and the drops fall from above the local ground.
 */
export function buildWeather(stage: Stage, kind: "rain" | "embers", center: { x: number; z: number } = { x: 0, z: 2 }, follow = false): void {
  const ps = new ParticleSystem(kind, kind === "rain" ? 3000 : 500, stage.scene);
  ps.particleTexture = stage.dot;
  if (kind === "rain") {
    ps.emitter = new Vector3(center.x, 16, center.z);
    // keep drops out of the camera's lap, where one streak would fill the screen
    ps.minEmitBox = follow ? new Vector3(-9, 0, -9) : new Vector3(-18, 0, -5);
    ps.maxEmitBox = follow ? new Vector3(9, 0, 9) : new Vector3(18, 0, 22);
    ps.direction1 = new Vector3(-0.35, -1, 0.15);
    ps.direction2 = new Vector3(-0.25, -1, 0.25);
    ps.minEmitPower = 20; ps.maxEmitPower = 24;
    ps.minLifeTime = 0.65; ps.maxLifeTime = 0.85;
    ps.emitRate = 4000;
    ps.minSize = 0.05; ps.maxSize = 0.07;
    ps.minScaleY = 10; ps.maxScaleY = 14;
    ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    ps.color1 = hex4("#d8e8ff", 0.5); ps.color2 = hex4("#a8c4ff", 0.35); ps.colorDead = hex4("#a8c4ff", 0);
    ps.preWarmCycles = 60;
    if (follow) {
      // wide field shots: finer, fainter streaks (the plaza's drops were sized for a 6 m orbit)
      ps.minSize = 0.03; ps.maxSize = 0.045;
      ps.minScaleY = 7; ps.maxScaleY = 10;
      ps.emitRate = 3200;
      ps.color1 = hex4("#d8e8ff", 0.32); ps.color2 = hex4("#a8c4ff", 0.22);
    }
  } else {
    ps.emitter = new Vector3(center.x, 0.2, center.z);
    ps.minEmitBox = new Vector3(-16, 0, -12);
    ps.maxEmitBox = new Vector3(16, 0, 18);
    ps.direction1 = new Vector3(-0.4, 1, -0.2);
    ps.direction2 = new Vector3(0.4, 1, 0.3);
    ps.minEmitPower = 0.6; ps.maxEmitPower = 1.6;
    ps.minLifeTime = 3; ps.maxLifeTime = 6;
    ps.emitRate = 240;
    ps.minSize = 0.08; ps.maxSize = 0.16;
    ps.color1 = hex4("#ffb070"); ps.color2 = hex4("#ff2a4a"); ps.colorDead = hex4("#400010", 0);
    ps.preWarmCycles = 200;
  }
  ps.blendMode = ParticleSystem.BLENDMODE_ADD;
  ps.start();
  if (follow) {
    const at = ps.emitter as Vector3;
    const rise = kind === "rain" ? 14 : -1.2;
    const obs = stage.scene.onBeforeRenderObservable.add(() => {
      const t = stage.camera.getTarget();
      at.set(t.x, t.y + rise, t.z);
    });
    stage.root.onDisposeObservable.add(() => stage.scene.onBeforeRenderObservable.remove(obs));
  }
  stage.root.onDisposeObservable.add(() => ps.dispose(false)); // the dot is the stage's, shared by every look: never disposed with the weather
}
