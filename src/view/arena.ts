import { Mesh, MeshBuilder, ParticleSystem, PointLight, Vector3 } from "@babylonjs/core";
import { Rng } from "../core/rng";
import { ARENA_RADIUS } from "../sim/arenaColliders";
import { hex, hex4, type Stage } from "./stage";
import { cobbleTexture, skyTexture, starTexture } from "./textures";

/**
 * The Twilight plaza: sky, cobbled floor, a ring of houses, clock tower, lamps, weather.
 * Pure visuals; collision lives in sim/arenaColliders.ts. Returns a per-frame ambient updater.
 */
export function buildArena(stage: Stage): (t: number) => void {
  const { scene, look } = stage;
  const root = stage.root;
  const P = <T extends Mesh>(m: T): T => { m.parent = root; m.isPickable = false; return m; };
  const ambient: Array<(t: number) => void> = [];
  const r = new Rng(99);

  // sky
  const dome = P(MeshBuilder.CreateSphere("sky", { diameter: 900, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene));
  // emissive colour is added to the emissive texture, so it must be black for texture-only glow
  const skyM = stage.emissive("skyM", "#000000", 0);
  const skyTex = skyTexture(look, scene);
  skyTex.vScale = -1;
  skyM.emissiveTexture = skyTex;
  skyM.fogEnabled = false;
  skyM.backFaceCulling = false;
  dome.material = skyM;
  dome.infiniteDistance = true;
  stage.noGlow(dome);
  if (look.stars) {
    const s = P(MeshBuilder.CreateSphere("stars", { diameter: 880, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene));
    const sm = stage.emissive("starsM", "#000000", 0);
    const st = starTexture(scene);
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

  // floor
  const floor = P(MeshBuilder.CreateDisc("floor", { radius: ARENA_RADIUS + 2.5, tessellation: 96 }, scene));
  floor.rotation.x = Math.PI / 2;
  const fm = stage.mat("floorM", "#ffffff", { spec: look.specular, power: 90, rim: false });
  fm.diffuseTexture = cobbleTexture(look, scene);
  floor.material = fm;
  floor.receiveShadows = true;
  stage.noGlow(floor);
  const rim = P(MeshBuilder.CreateCylinder("rim", { diameter: (ARENA_RADIUS + 2.5) * 2 + 0.4, height: 1.4, tessellation: 96 }, scene));
  rim.position.y = -0.72;
  rim.material = stage.mat("rimM", "#3c2438", { rim: false });

  // houses around the plaza
  const walls = look.walls.map((h, i) => stage.mat("wall" + i, h));
  const roof = stage.mat("roofM", "#2a1636");
  const winA = stage.emissive("winA", look.windows[0], look.windowGlow);
  const winB = stage.emissive("winB", look.windows[1], look.windowGlow * 0.8);
  const neon = look.neonSigns ? [stage.emissive("neonA", "#ff3d9a", 2.2), stage.emissive("neonB", "#4de8ff", 2.2)] : null;
  for (let i = 0; i < 30; i++) {
    const a = Math.PI * (-0.15 + r.next() * 1.3) + (i % 2 ? Math.PI : 0);
    const R = 38 + r.next() * 36;
    const x = Math.cos(a) * R, z = Math.sin(a) * R;
    const w = 7 + r.next() * 7, h = 8 + r.next() * 18, dep = 7 + r.next() * 5;
    const b = P(MeshBuilder.CreateBox("house", { width: w, height: h, depth: dep }, scene));
    b.position.set(x, h / 2, z);
    b.rotation.y = -a + Math.PI / 2;
    b.material = walls[i % walls.length]!;
    stage.outline(b);
    const rf = P(MeshBuilder.CreateCylinder("roof", { diameter: dep * 1.25, height: w * 1.02, tessellation: 3 }, scene));
    rf.rotation.set(0, -a + Math.PI / 2, Math.PI / 2);
    rf.position.set(x, h + dep * 0.18, z);
    rf.material = roof;
    const face = new Vector3(-Math.cos(a), 0, -Math.sin(a));
    const side = new Vector3(Math.sin(a), 0, -Math.cos(a));
    if (neon && i % 3 !== 2) {
      const vertical = i % 2 === 0;
      const n = P(MeshBuilder.CreateBox("neon", { width: vertical ? 0.35 : w * 0.6, height: vertical ? h * 0.5 : 0.35, depth: 0.1 }, scene));
      n.position = new Vector3(x, vertical ? h * 0.55 : h - 1.5, z).add(face.scale(dep / 2 + 0.15)).add(side.scale(vertical ? w * 0.35 : 0));
      n.rotation.y = -a + Math.PI / 2;
      n.material = neon[i % 2]!;
    }
    for (let k = 0; k < 6; k++) {
      if (r.next() < 0.35) continue;
      const wi = P(MeshBuilder.CreatePlane("window", { width: 1.1, height: 1.5 }, scene));
      wi.position = new Vector3(x, 3 + Math.floor(k / 3) * 4, z).add(face.scale(dep / 2 + 0.05)).add(side.scale(((k % 3) - 1) * w * 0.28));
      wi.lookAt(wi.position.add(face));
      wi.rotation.y += Math.PI;
      wi.material = r.next() < 0.2 ? winB : winA;
      stage.noGlow(wi); // small windows read as windows only without a glow halo
    }
  }

  // clock tower
  const tower = P(MeshBuilder.CreateBox("clock", { width: 9, height: 46, depth: 9 }, scene));
  tower.position.set(14, 23, 60);
  tower.material = walls[3]!;
  stage.outline(tower);
  const cap = P(MeshBuilder.CreateCylinder("clockCap", { diameterTop: 0, diameterBottom: 13, height: 12, tessellation: 4 }, scene));
  cap.position.set(14, 52, 60);
  cap.rotation.y = Math.PI / 4;
  cap.material = roof;
  const face = P(MeshBuilder.CreateDisc("clockFace", { radius: 3.4, tessellation: 40 }, scene));
  face.position.set(14, 38, 55.4);
  face.rotation.y = Math.PI;
  face.material = stage.emissive("faceM", "#ffe7b0", 1.1);
  const hand = P(MeshBuilder.CreateBox("clockHand", { width: 0.25, height: 2.8, depth: 0.1 }, scene));
  hand.position.set(14, 38, 55.2);
  hand.material = stage.emissive("handM", "#2a1636", 1);
  hand.setPivotPoint(new Vector3(0, -1.2, 0));
  ambient.push((t) => { hand.rotation.z = -t * 0.3; });

  // lamps on the plaza edge (their posts are colliders in the sim)
  const lampM = stage.mat("lampM", "#15101c", { rim: false, spec: 0.3 });
  const bulb = stage.emissive("bulbM", "#ffcf7a", 1.4);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8, x = Math.cos(a) * (ARENA_RADIUS + 1.2), z = Math.sin(a) * (ARENA_RADIUS + 1.2);
    const pole = P(MeshBuilder.CreateCylinder("pole", { diameter: 0.22, height: 4.6 }, scene));
    pole.position.set(x, 2.3, z);
    pole.material = lampM;
    stage.caster(pole);
    const b = P(MeshBuilder.CreateSphere("bulb", { diameter: 0.7, segments: 12 }, scene));
    b.position.set(x, 4.8, z);
    b.material = bulb;
  }
  // Point-light specular on the glossy cobbles makes a hot spot between the light and the camera,
  // which (since the camera follows the hero) always sat right under the hero. Neon keeps a
  // faint coloured reflection for the wet-street look; the plaza light has none.
  for (const [col, p] of look.neonLights) {
    const l = new PointLight("neonL", new Vector3(...p), scene);
    l.diffuse = hex(col);
    l.specular = hex(col).scale(0.25);
    l.intensity = 22;
    l.range = 14;
    l.parent = root;
  }
  if (!look.neonLights.length) {
    const pl = new PointLight("plazaL", new Vector3(0, 5, 10), scene);
    pl.diffuse = hex(look.accent);
    pl.specular = hex("#000000");
    pl.intensity = look.plazaLight;
    pl.range = 26;
    pl.parent = root;
  }
  if (look.weather !== "none") weather(stage, look.weather);
  return (t) => { for (const f of ambient) f(t); };
}

function weather(stage: Stage, kind: "rain" | "embers"): void {
  const ps = new ParticleSystem(kind, kind === "rain" ? 3000 : 500, stage.scene);
  ps.particleTexture = stage.dot;
  if (kind === "rain") {
    ps.emitter = new Vector3(0, 16, 2);
    // keep drops out of the camera's lap, where one streak would fill the screen
    ps.minEmitBox = new Vector3(-18, 0, -5);
    ps.maxEmitBox = new Vector3(18, 0, 22);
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
  } else {
    ps.emitter = new Vector3(0, 0.2, 2);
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
  stage.root.onDisposeObservable.add(() => ps.dispose());
}
