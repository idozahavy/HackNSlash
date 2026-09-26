import { Color3, Constants, DirectionalLight, Mesh, MeshBuilder, PointLight, StandardMaterial, Vector3, VertexData, type DynamicTexture } from "@babylonjs/core";
import { Rng } from "../core/rng";
import { FIELD_SOLIDS, FieldGround, type Solid } from "../sim/ground";
import { FIELD_BOUNDS, heightAt, riverbedDepth, TOWER, ZONES } from "../sim/terrain";
import type { World } from "../sim/world";
import { buildSky, buildWeather } from "./environment";
import { barrierTexture, fbm, groundDetailTexture, heightfieldMesh, scatter, sigilTexture, stoneBox, stoneTexture, valueNoise, type Scatter } from "./fieldArt";
import type { LookName } from "./looks";
import { hex, type Stage } from "./stage";

/**
 * Field palette per look: the Twilight presets have no ground colours of their own, so the field owns a
 * small set tuned against each look's sky, fog and accent. `hemi` scales the look's sky light (the
 * neon and eclipse looks were tuned for a lamp-lit plaza; an open field under them was near black).
 */
const FIELD: Record<LookName, { grass: string; grass2: string; dirt: string; wet: string; sand: string; rock: string; bark: string; leaf: string; hemi: number; bounce: number; wallLift: number; lamps: "none" | "neon" | "braziers" }> = {
  plaza: { grass: "#5f8a4c", grass2: "#94985a", dirt: "#a07652", wet: "#5a4a5a", sand: "#c79a72", rock: "#6e5a70", bark: "#4a3040", leaf: "#5a7a48", hemi: 1.15, bounce: 0.15, wallLift: 1.25, lamps: "none" },
  neon: { grass: "#3a5a66", grass2: "#46507a", dirt: "#5a4e66", wet: "#1e2a40", sand: "#626484", rock: "#44446a", bark: "#2a2038", leaf: "#345a6a", hemi: 3.4, bounce: 0.45, wallLift: 1.9, lamps: "neon" },
  golden: { grass: "#a8b066", grass2: "#c2b86a", dirt: "#cc9f66", wet: "#8a8a8a", sand: "#e8c890", rock: "#b89a8a", bark: "#7a5a4a", leaf: "#9aaa5a", hemi: 1, bounce: 0, wallLift: 1.1, lamps: "none" },
  eclipse: { grass: "#6a3848", grass2: "#7a4440", dirt: "#8a5646", wet: "#2a1428", sand: "#9a6652", rock: "#5a3444", bark: "#2a1418", leaf: "#5a2a38", hemi: 3.8, bounce: 0.55, wallLift: 3.2, lamps: "braziers" },
};

type RGB = [number, number, number];
const rgb = (h: string): RGB => { const c = hex(h); return [c.r, c.g, c.b]; };
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const sat = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Worn dirt paths between the landmarks (spawn, the ruins, every zone, the tower). */
const PATHS: [number, number][][] = [
  [[0, 12], [5, 3], [10, -8], [6, -24], [0, -38]],
  [[0, 12], [12, 16], [26, 24]],
  [[10, -8], [22, -18], [30, -26], [40, -27]],
  [[0, 12], [-10, 15], [-22, 17], [-35, 18]],
  [[5, 3], [-6, -8], [-18, -18], [-28, -28]],
];

/** The view terrain extends past the play bound into a rising rim (the bowl's walls hide the square edge). */
const RIM0 = FIELD_BOUNDS + 1;
function viewHeight(x: number, z: number): number {
  const h = heightAt(x, z);
  const r = Math.hypot(x, z);
  if (r <= RIM0) return h;
  const d = r - RIM0;
  const a = Math.atan2(z, x);
  const ridge = fbm(Math.cos(a) * 3 + 11, Math.sin(a) * 3 - 4, 21);
  return h + Math.pow(d, 1.3) * 0.12 * (0.7 + ridge * 0.9) + smooth(0, 30, d) * ridge * 6;
}

function distToPaths(x: number, z: number): number {
  let best = Infinity;
  for (const p of PATHS) {
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, az] = p[i]!, [bx, bz] = p[i + 1]!;
      const dx = bx - ax, dz = bz - az;
      const t = sat(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}

/** Distance from (x, z) to the nearest ruin footprint (for ambient-occlusion darkening at wall feet). */
function distToSolids(x: number, z: number): number {
  let best = Infinity;
  for (const sd of FIELD_SOLIDS) {
    const dx = x - sd.x, dz = z - sd.z;
    if (dx * dx + dz * dz > (sd.r + 3) * (sd.r + 3)) continue;
    const lx = Math.abs(dx * sd.c - dz * sd.s) - sd.hx, lz = Math.abs(dx * sd.s + dz * sd.c) - sd.hz;
    best = Math.min(best, Math.hypot(Math.max(0, lx), Math.max(0, lz)));
  }
  return best;
}

/**
 * The field scene (round 9 phase 10, art pass by Opus): rolling terrain with mottled grass, worn paths,
 * a dry riverbed with wet banks and a sandy bed, ambient occlusion at wall feet, a rising rim and a
 * mountain horizon; ruins in coursed masonry with coping, rubble, a stepped stair and a wall walk; the
 * climbing tower with its shelves, chimney shell and a brazier beacon on the roof; rocks, grass tufts
 * and trees scattered as thin instances; KH-style encounter sigils, menhirs and a light-wall barrier.
 * Pure visuals; collision lives in sim/fieldColliders.ts and sim/ground.ts, built from the same data
 * (FIELD_SOLIDS), so nothing here can float or clip through what the hero walks on. Returns a per-frame
 * ambient updater (zone sigils and barrier, brazier flicker), like view/arena.ts.
 */
export function buildField(stage: Stage, world: World): (t: number) => void {
  const { scene, look } = stage;
  const root = stage.root;
  const P = <T extends Mesh>(m: T): T => { m.parent = root; m.isPickable = false; return m; };
  const ambient: Array<(t: number) => void> = [];
  const pal = FIELD[stage.lookName];
  const rng = new Rng(7);
  const ground = new FieldGround();

  buildSky(stage);
  buildHorizon(stage, P);
  if (look.weather !== "none") buildWeather(stage, look.weather, { x: 0, z: 12 }, true);
  stage.hemi.intensity = look.hemi.intensity * pal.hemi;

  // ---------------------------------------------------------------- terrain
  const grassA = rgb(pal.grass), grassB = rgb(pal.grass2), dirt = rgb(pal.dirt), wet = rgb(pal.wet), sand = rgb(pal.sand), rock = rgb(pal.rock);
  const accent = rgb(look.accent);
  const terrain = P(heightfieldMesh("fieldGroundVisual", scene, -170, -170, 340, 220, viewHeight, (x, z, h, slope) => {
    const r = Math.hypot(x, z);
    const n1 = fbm(x * 0.045, z * 0.045, 3), n2 = valueNoise(x * 0.35, z * 0.35, 9);
    let c = scale(mix(grassA, grassB, smooth(0.3, 0.75, n1)), 0.9 + 0.2 * n2);
    c = mix(c, dirt, smooth(0.16, 0.34, slope) * 0.8);
    const path = distToPaths(x, z) + (valueNoise(x * 0.5, z * 0.5, 4) - 0.5) * 1.4;
    c = mix(c, scale(dirt, 1.05 + 0.1 * n2), (1 - smooth(0.7, 1.8, path)) * 0.85);
    const bed = riverbedDepth(x, z);
    c = mix(c, wet, smooth(0.35, 1.2, bed) * 0.85);
    c = mix(c, scale(sand, 0.9 + 0.2 * n2), smooth(1.55, 2.2, bed));
    for (const zn of ZONES) {
      const d = Math.hypot(x - zn.x, z - zn.z);
      if (d < zn.radius + 1.5) c = mix(scale(c, 0.85), accent, 0.06 * (1 - smooth(zn.radius - 1, zn.radius + 1.5, d)));
    }
    const ao = distToSolids(x, z);
    if (ao < 3) c = scale(c, 0.62 + 0.38 * smooth(0, 3, ao));
    if (r > RIM0 - 4) c = mix(c, scale(rock, 0.85 + 0.3 * n1), smooth(RIM0 - 4, RIM0 + 24, r) * (0.6 + 0.4 * smooth(0.2, 0.6, slope)));
    void h;
    return c;
  }, 3));
  const groundM = stage.mat("fieldGroundM", "#ffffff", { spec: 0.02, power: 20, rim: false });
  groundM.diffuseTexture = groundDetailTexture(scene);
  terrain.material = groundM;
  terrain.receiveShadows = true;
  stage.noGlow(terrain);

  // ---------------------------------------------------------------- ruins (same boxes as the colliders)
  const stoneTex = stoneTexture(scene, 11);
  const stoneM = (name: string, color: string, k = 1): StandardMaterial => {
    const m = stage.mat(name, color, { spec: look.specular * 0.6 });
    m.diffuseTexture = stoneTex;
    m.diffuseColor = hex(color).scale(k);
    return m;
  };
  const wallMats = look.walls.map((c, i) => stoneM(`fieldWall${i}`, c, pal.wallLift));
  const copeMats = look.walls.map((c, i) => stoneM(`fieldCope${i}`, c, pal.wallLift * 1.25));
  const box = (sd: Solid, name: string, mat: StandardMaterial, cast: boolean): Mesh => {
    const m = P(stoneBox(name, sd.hx * 2, sd.y1 - sd.y0, sd.hz * 2, scene));
    m.position.set(sd.x, (sd.y0 + sd.y1) / 2, sd.z);
    m.rotation.y = sd.yaw;
    m.material = mat;
    m.receiveShadows = true;
    stage.outline(m);
    if (cast) stage.caster(m);
    return m;
  };
  /** A lighter capstone course flush with the top, overhanging a little: the wall reads as built, not extruded. */
  const coping = (sd: Solid, mat: StandardMaterial): void => {
    const m = P(stoneBox("coping", sd.hx * 2 + 0.12, 0.16, sd.hz * 2 + 0.12, scene));
    m.position.set(sd.x, sd.y1 - 0.08, sd.z);
    m.rotation.y = sd.yaw;
    m.material = mat;
    stage.outline(m);
  };
  const rubble: Scatter[] = [];
  const addRubble = (sd: Solid, n: number, color: string): void => {
    const base = hex(color);
    for (let i = 0; i < n; i++) {
      const along = (rng.next() * 2 - 1) * (sd.hx + 0.6), side = (rng.next() < 0.5 ? -1 : 1) * (sd.hz + 0.25 + rng.next() * 1.1);
      const x = sd.x + along * sd.c + side * sd.s, z = sd.z - along * sd.s + side * sd.c;
      const s = 0.18 + rng.next() * 0.32;
      const k = 0.85 + rng.next() * 0.35;
      rubble.push({ x, y: heightAt(x, z) + s * 0.3, z, yaw: rng.next() * 6.28, tilt: (rng.next() - 0.5) * 0.9, sx: s * (1 + rng.next()), sy: s, sz: s * (0.8 + rng.next() * 0.6), color: base.scale(k * 1.2) });
    }
  };
  let wi = 0;
  for (const sd of FIELD_SOLIDS) {
    const mi = wi % wallMats.length;
    if (sd.kind === "wall") {
      box(sd, "ruinWall", wallMats[mi]!, sd.y1 - sd.y0 > 3.2);
      coping(sd, copeMats[mi]!);
      addRubble(sd, 5 + Math.round(sd.hx * 1.5), look.walls[mi]!);
      wi++;
    } else if (sd.kind === "walk") {
      box(sd, "wallWalk", copeMats[1 % copeMats.length]!, false);
    } else if (sd.kind === "pillar") {
      buildPillar(stage, P, sd, wallMats[2 % wallMats.length]!, copeMats[2 % copeMats.length]!);
    } else if (sd.kind === "tower" || sd.kind === "shell") {
      box(sd, sd.kind, wallMats[4 % wallMats.length]!, true);
      if (sd.kind === "shell") coping(sd, copeMats[4 % copeMats.length]!);
    } else if (sd.kind === "shelf" || sd.kind === "roof") {
      box(sd, sd.kind, copeMats[4 % copeMats.length]!, true);
    }
  }
  buildStair(stage, P, stoneM("fieldStairM", look.walls[1] ?? look.walls[0]!, pal.wallLift * 1.05));
  // fallen column drums by the colonnade, rubble at the tower foot
  for (let i = 0; i < 3; i++) {
    const x = -4 + i * 8.5 + rng.next(), z = -26.2 - rng.next() * 1.5;
    const drum = P(MeshBuilder.CreateCylinder("drum", { diameter: 1.05, height: 1.2 + rng.next() * 0.6, tessellation: 12 }, scene));
    drum.position.set(x, heightAt(x, z) + 0.42, z);
    drum.rotation.set(Math.PI / 2, rng.next() * 3, 0);
    drum.material = wallMats[2 % wallMats.length]!;
    stage.outline(drum);
  }
  const towerSolid = FIELD_SOLIDS.find((s) => s.kind === "tower")!;
  addRubble({ ...towerSolid, hx: towerSolid.hx + 0.6, hz: towerSolid.hz + 0.6 }, 22, look.walls[4 % look.walls.length]!);
  const rubbleMesh = P(MeshBuilder.CreateBox("rubble", { size: 1 }, scene));
  const rubbleM = stage.mat("rubbleM", "#ffffff", { spec: 0.02 });
  rubbleM.diffuseTexture = stoneTex;
  scatter(rubbleMesh, rubble, rubbleM);
  stage.outline(rubbleMesh);
  rubbleMesh.receiveShadows = true;

  // the tower's brazier beacon: a landmark visible from anywhere on the field
  const towerTop = heightAt(TOWER.x, TOWER.z) + TOWER.height + TOWER.topThick / 2;
  const bowl = P(MeshBuilder.CreateCylinder("brazier", { diameterTop: 1.4, diameterBottom: 0.7, height: 0.7, tessellation: 10 }, scene));
  bowl.position.set(TOWER.x + 1.6, towerTop + 0.35, TOWER.z + 1.6);
  bowl.material = stage.mat("brazierM", look.walls[0]!, { spec: 0.1 });
  stage.outline(bowl);
  const flameM = stage.emissive("flameM", look.accent, 2.2);
  const flame = P(MeshBuilder.CreateCylinder("flame", { diameterTop: 0, diameterBottom: 1.1, height: 1.6, tessellation: 7 }, scene));
  flame.position.set(bowl.position.x, towerTop + 1.4, bowl.position.z);
  flame.material = flameM;
  const beacon = new PointLight("towerBeacon", new Vector3(bowl.position.x, towerTop + 2.2, bowl.position.z), scene);
  beacon.diffuse = hex(look.accent);
  beacon.intensity = 14;
  beacon.range = 22;
  beacon.parent = root;
  ambient.push((t) => {
    const f = 1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.06;
    flame.scaling.set(1, f, 1);
    beacon.intensity = 14 * f;
  });

  // ---------------------------------------------------------------- props: rocks, grass, trees
  const scatterRng = new Rng(23);
  const free = (x: number, z: number, clear: number): boolean => {
    if (Math.hypot(x, z) > FIELD_BOUNDS - 2 && Math.hypot(x, z) < RIM0 + 2) return true; // the rim foot is fine
    if (distToSolids(x, z) < clear) return false;
    for (const zn of ZONES) if (Math.hypot(x - zn.x, z - zn.z) < zn.radius + 1.2) return false;
    if (Math.hypot(x - TOWER.x, z - TOWER.z) < 9) return false; // keep the climb start clear
    return true;
  };
  const rocks: Scatter[] = [];
  const rockBase = hex(pal.rock);
  for (let i = 0; i < 900 && rocks.length < 170; i++) {
    const a = scatterRng.next() * Math.PI * 2, r = 6 + Math.sqrt(scatterRng.next()) * 112;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!free(x, z, 1.2) || distToPaths(x, z) < 1.6) continue;
    const big = scatterRng.next() < 0.12 || r > FIELD_BOUNDS;
    const s = big ? 0.9 + scatterRng.next() * 1.8 : 0.2 + scatterRng.next() * 0.45;
    rocks.push({ x, y: viewHeight(x, z) + s * 0.15, z, yaw: scatterRng.next() * 6.28, tilt: (scatterRng.next() - 0.5) * 0.5, sx: s * (1 + scatterRng.next() * 0.6), sy: s * (0.55 + scatterRng.next() * 0.4), sz: s, color: rockBase.scale(0.8 + scatterRng.next() * 0.5) });
  }
  const rockMesh = P(MeshBuilder.CreateIcoSphere("rock", { radius: 1, subdivisions: 1, flat: true }, scene));
  scatter(rockMesh, rocks, stage.mat("rockM", "#ffffff", { spec: 0.04 }));
  stage.outline(rockMesh);
  rockMesh.receiveShadows = true;

  const tufts: Scatter[] = [];
  const gA = hex(pal.grass), gB = hex(pal.grass2);
  for (let i = 0; i < 14000 && tufts.length < 4000; i++) {
    const a = scatterRng.next() * Math.PI * 2, r = Math.sqrt(scatterRng.next()) * (FIELD_BOUNDS - 1);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (fbm(x * 0.06, z * 0.06, 12) < 0.42 || riverbedDepth(x, z) > 1.2 || distToPaths(x, z) < 1.4 || !free(x, z, 0.6)) continue;
    const s = 0.75 + scatterRng.next() * 0.7;
    tufts.push({ x, y: heightAt(x, z) - 0.02, z, yaw: scatterRng.next() * 6.28, tilt: 0, sx: s, sy: s * (0.8 + scatterRng.next() * 0.7), sz: s, color: Color3.Lerp(gA, gB, scatterRng.next()).scale(0.95 + scatterRng.next() * 0.35) });
  }
  const tuft = P(tuftMesh(stage));
  scatter(tuft, tufts, stage.mat("tuftM", "#ffffff", { spec: 0, rim: false }));

  const trunks: Scatter[] = [], crowns: Scatter[] = [];
  const bark = hex(pal.bark), leaf = hex(pal.leaf);
  for (let i = 0; i < 400 && trunks.length < 26; i++) {
    const a = scatterRng.next() * Math.PI * 2, r = 14 + Math.sqrt(scatterRng.next()) * 72;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!free(x, z, 4) || distToPaths(x, z) < 3 || riverbedDepth(x, z) > 0.8) continue;
    const s = 0.8 + scatterRng.next() * 0.7, y = heightAt(x, z) - 0.1, yaw = scatterRng.next() * 6.28, lean = (scatterRng.next() - 0.5) * 0.18;
    trunks.push({ x, y, z, yaw, tilt: lean, sx: s, sy: s, sz: s, color: bark.scale(0.9 + scatterRng.next() * 0.3) });
    crowns.push({ x, y, z, yaw, tilt: lean, sx: s, sy: s, sz: s, color: leaf.scale(0.8 + scatterRng.next() * 0.45) });
  }
  const [trunkMesh, crownMesh] = treeMeshes(stage);
  P(trunkMesh);
  P(crownMesh);
  scatter(trunkMesh, trunks, stage.mat("trunkM", "#ffffff", { spec: 0 }));
  scatter(crownMesh, crowns, stage.mat("crownM", "#ffffff", { spec: 0.02 }));
  for (const m of [trunkMesh, crownMesh]) {
    stage.outline(m);
    stage.caster(m);
    m.receiveShadows = true;
  }

  // ---------------------------------------------------------------- lights per look
  // no pooled fill light at spawn (it read as a stage spotlight on open ground); the dark looks get a
  // lifted sky light and a less black ground bounce instead, plus their own lamps / braziers
  if (pal.bounce > 0) stage.hemi.groundColor = Color3.Lerp(hex(look.hemi.ground), hex(look.hemi.sky), pal.bounce);
  if (pal.lamps !== "none") buildLamps(stage, P, pal.lamps);
  if (stage.lookName === "neon") buildNeonStrips(stage, P);
  // sky fill from opposite the sun (no shadows): walls turned away from the sun were flat black voids
  const sd = stage.sun.direction;
  const skyFill = new DirectionalLight("fieldSkyFill", new Vector3(-sd.x, sd.y * 0.6, -sd.z), scene);
  skyFill.diffuse = hex(look.hemi.sky);
  skyFill.specular = Color3.Black();
  skyFill.intensity = 0.32 * pal.hemi;
  skyFill.parent = root;

  // ---------------------------------------------------------------- encounter zones
  // one sigil / barrier texture per zone: each spins at its own state's speed (a cloned DynamicTexture never reports ready)
  const zoneViews = ZONES.map((zn) => buildZone(stage, P, ground, zn, sigilTexture(scene), barrierTexture(scene), rng, pal.wallLift));
  ambient.push((t) => {
    for (let i = 0; i < ZONES.length; i++) zoneViews[i]!(t, world.zones.zones[i]!.state);
  });

  return (t) => { for (const f of ambient) f(t); };
}

type Parent = <T extends Mesh>(m: T) => T;

/** Two mountain ridges far outside the play area, fog-free silhouettes graded toward the horizon sky. */
function buildHorizon(stage: Stage, P: Parent): void {
  const { scene, look } = stage;
  const fog = rgb(look.fog), sky = rgb(look.sky[2]), deep = rgb(look.sky[1]);
  const ridge = (name: string, radius: number, lo: number, hi: number, seed: number, tint: number) => {
    const seg = 220;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const n = fbm(Math.cos(a) * 4 + seed, Math.sin(a) * 4 - seed, seed);
      const peak = Math.pow(n, 1.7);
      const h = lo + (hi - lo) * peak;
      const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
      const top = scale(mix(fog, deep, 0.35 - tint * 0.3), 0.72 + tint * 0.2);
      const bot = mix(fog, sky, tint * 0.35);
      pos.push(x, -30, z, x, h, z);
      col.push(...bot, 1, ...scale(top, 0.8 + 0.2 * peak), 1);
      if (i < seg) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const vd = new VertexData();
    vd.positions = pos;
    vd.colors = col;
    vd.indices = idx;
    vd.normals = pos.map((_, k) => (k % 3 === 1 ? 1 : 0)); // unlit: any normal will do
    const m = P(new Mesh(name, scene));
    vd.applyToMesh(m, false);
    const mat = new StandardMaterial(name + "M", scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.fogEnabled = false;
    mat.backFaceCulling = false;
    m.material = mat;
    stage.noGlow(m);
  };
  ridge("ridgeFar", 420, 6, 26, 3, 0.55);
  ridge("ridgeNear", 330, 2, 14, 8, 0.25);
}

/** A column: shaft, plinth, capital (the collider is the square box of the same height). */
function buildPillar(stage: Stage, P: Parent, sd: Solid, mat: StandardMaterial, cap: StandardMaterial): void {
  const { scene } = stage;
  const h = sd.y1 - sd.y0;
  const shaft = P(MeshBuilder.CreateCylinder("pillar", { diameterTop: sd.hx * 1.75, diameterBottom: sd.hx * 2, height: h, tessellation: 12 }, scene));
  shaft.position.set(sd.x, sd.y0 + h / 2, sd.z);
  shaft.material = mat;
  stage.outline(shaft);
  stage.caster(shaft);
  shaft.receiveShadows = true;
  for (const [y, w, th] of [[sd.y0 + 0.2, 2.5, 0.45], [sd.y1 + 0.14, 2.7, 0.28]] as const) {
    const b = P(MeshBuilder.CreateBox("pillarCap", { width: sd.hx * w, height: th, depth: sd.hx * w }, scene));
    b.position.set(sd.x, y, sd.z);
    b.material = cap;
    stage.outline(b);
  }
}

/**
 * The collapsed stair: one tread per step, each only as wide as the gap to the next one (the collider
 * steps overlap; drawing them whole put their coplanar side faces on top of each other: z-fighting).
 */
function buildStair(stage: Stage, P: Parent, mat: StandardMaterial): void {
  const steps = FIELD_SOLIDS.filter((s) => s.kind === "step");
  steps.forEach((sd, i) => {
    const next = steps[i + 1];
    const x0 = sd.x - sd.hx, x1 = next ? next.x - next.hx : sd.x + sd.hx;
    const w = x1 - x0;
    const m = P(stoneBox("stair", w, sd.y1 - sd.y0, sd.hz * 2, stage.scene));
    m.position.set(x0 + w / 2, (sd.y0 + sd.y1) / 2, sd.z);
    m.material = mat;
    m.receiveShadows = true;
    stage.outline(m);
  });
}

/** A grass tuft: a few thin blades, merged into one mesh (thin-instanced a few thousand times). */
function tuftMesh(stage: Stage): Mesh {
  const parts: Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const b = MeshBuilder.CreateCylinder("blade", { diameterTop: 0, diameterBottom: 0.07, height: 0.42 + (i % 3) * 0.1, tessellation: 3 }, stage.scene);
    const a = (i / 5) * Math.PI * 2;
    b.position.set(Math.cos(a) * 0.07, 0.2, Math.sin(a) * 0.07);
    b.rotation.set(Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35);
    parts.push(b);
  }
  return Mesh.MergeMeshes(parts, true)!;
}

/** A stylised low tree: a leaning trunk with two limbs, and a crown of three faceted blobs. */
function treeMeshes(stage: Stage): [Mesh, Mesh] {
  const { scene } = stage;
  const trunk: Mesh[] = [];
  const t = MeshBuilder.CreateCylinder("trunk", { diameterTop: 0.22, diameterBottom: 0.42, height: 3.2, tessellation: 6 }, scene);
  t.position.y = 1.6;
  trunk.push(t);
  for (const [a, y] of [[0.8, 2.3], [-2.2, 2.7]] as const) {
    const l = MeshBuilder.CreateCylinder("limb", { diameterTop: 0.08, diameterBottom: 0.16, height: 1.3, tessellation: 5 }, scene);
    l.position.set(Math.cos(a) * 0.35, y, Math.sin(a) * 0.35);
    l.rotation.set(Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8);
    trunk.push(l);
  }
  const crown: Mesh[] = [];
  for (const [x, y, z, r] of [[0, 3.7, 0, 1.25], [0.8, 3.1, 0.3, 0.85], [-0.6, 3.3, -0.5, 0.9]] as const) {
    const c = MeshBuilder.CreateIcoSphere("crown", { radius: r, subdivisions: 1, flat: true }, scene);
    c.position.set(x, y, z);
    c.scaling.y = 0.85;
    crown.push(c);
  }
  return [Mesh.MergeMeshes(trunk, true)!, Mesh.MergeMeshes(crown, true)!];
}

/** Neon lamp posts (neon look) or fire braziers (eclipse) at the ruin clusters: the field's own light pools. */
function buildLamps(stage: Stage, P: Parent, kind: "neon" | "braziers"): void {
  const { scene, look } = stage;
  const spots: [number, number][] = kind === "neon"
    ? [[3.5, 9.5], [23, 20.5], [-15.5, 18.5], [6, -25], [36, -24.5]]
    : [[9.5, 1.5], [-15.5, 18.5], [36, -24.5], [-25, -24]];
  const colors = kind === "neon" ? ["#ff3d9a", "#4de8ff"] : [look.accent];
  const postM = stage.mat("lampPostM", look.walls[1] ?? look.walls[0]!, { spec: 0.2 });
  spots.forEach(([x, z], i) => {
    const y = heightAt(x, z);
    const col = colors[i % colors.length]!;
    const post = P(MeshBuilder.CreateCylinder("lampPost", { diameter: kind === "neon" ? 0.14 : 0.5, height: kind === "neon" ? 3.4 : 0.9, tessellation: 8 }, scene));
    post.position.set(x, y + (kind === "neon" ? 1.7 : 0.45), z);
    post.material = postM;
    stage.outline(post);
    const head = P(kind === "neon"
      ? MeshBuilder.CreateBox("lampHead", { width: 0.9, height: 0.12, depth: 0.12 }, scene)
      : MeshBuilder.CreateCylinder("brazierFire", { diameterTop: 0, diameterBottom: 0.7, height: 1, tessellation: 7 }, scene));
    head.position.set(x, y + (kind === "neon" ? 3.4 : 1.35), z);
    head.material = stage.emissive("lampHeadM" + i, col, 2.4);
    const l = new PointLight("fieldLamp" + i, new Vector3(x, y + 3, z), scene);
    l.diffuse = hex(col);
    l.specular = hex(col).scale(0.4);
    l.intensity = kind === "neon" ? 14 : 9;
    l.range = 22;
    l.parent = stage.root;
  });
}

/**
 * Neon look: glowing strips along every wall under its coping (both faces, magenta / cyan in turn), the
 * field's version of the plaza's neon signs; the ruins read as lit shapes in the rain instead of black.
 */
function buildNeonStrips(stage: Stage, P: Parent): void {
  const mats = [stage.emissive("neonStripA", "#ff3d9a", 2.2), stage.emissive("neonStripB", "#4de8ff", 2.2)];
  let i = 0;
  for (const sd of FIELD_SOLIDS) {
    if (sd.kind !== "wall" && sd.kind !== "tower" && sd.kind !== "shell") continue;
    const y = sd.y1 - 0.34;
    for (const side of [-1, 1]) {
      const s = P(MeshBuilder.CreateBox("neonStrip", { width: sd.hx * 2 - 0.3, height: 0.07, depth: 0.04 }, stage.scene));
      const off = side * (sd.hz + 0.03);
      s.position.set(sd.x + off * sd.s, y, sd.z + off * sd.c);
      s.rotation.y = sd.yaw;
      s.material = mats[i % 2]!;
    }
    i++;
  }
}

/**
 * One encounter zone: a sigil laid on the terrain (a disc mesh that follows the ground, so it never
 * clips into a slope), six menhirs with rune strips facing in, and the barrier: a ring of light rising
 * from the ground, additive and fading upward (the translucent cylinder it replaces tinted the whole
 * screen from inside). Returns its per-frame updater.
 */
function buildZone(
  stage: Stage, P: Parent, ground: FieldGround, zn: (typeof ZONES)[number], sigilTex: DynamicTexture, barrierTex: DynamicTexture, rng: Rng, lift: number,
): (t: number, state: "idle" | "active" | "cleared") => void {
  const { scene, look } = stage;
  // sigil: a polar grid on the terrain
  const R = zn.radius + 0.4, rings = 10, seg = 72;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
  const n = { x: 0, y: 1, z: 0 };
  pos.push(zn.x, heightAt(zn.x, zn.z) + 0.05, zn.z);
  uv.push(0.5, 0.5);
  ground.normalAt(zn.x, zn.z, n);
  nor.push(n.x, n.y, n.z);
  for (let k = 1; k <= rings; k++) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, r = (k / rings) * R;
      const x = zn.x + Math.cos(a) * r, z = zn.z + Math.sin(a) * r;
      pos.push(x, heightAt(x, z) + 0.05, z);
      uv.push(0.5 + (Math.cos(a) * r) / (2 * R), 0.5 + (Math.sin(a) * r) / (2 * R));
      ground.normalAt(x, z, n);
      nor.push(n.x, n.y, n.z);
    }
  }
  for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i);
  for (let k = 1; k < rings; k++) {
    const a0 = 1 + (k - 1) * seg, b0 = 1 + k * seg;
    for (let i = 0; i < seg; i++) {
      const i1 = (i + 1) % seg;
      idx.push(a0 + i, a0 + i1, b0 + i, a0 + i1, b0 + i1, b0 + i);
    }
  }
  const sigil = P(new Mesh(`zoneSigil_${zn.id}`, scene));
  const vd = new VertexData();
  vd.positions = pos;
  vd.uvs = uv;
  vd.indices = idx;
  vd.normals = nor;
  vd.applyToMesh(sigil, false);
  const sigilM = new StandardMaterial(`zoneSigilM_${zn.id}`, scene);
  const tex = sigilTex;
  // colour from emissiveColor, shape from the texture's alpha only (an emissive texture is ADDED to the
  // emissive colour: white lines came out white-hot whatever the state)
  sigilM.opacityTexture = tex;
  sigilM.diffuseColor = Color3.Black();
  sigilM.specularColor = Color3.Black();
  sigilM.disableLighting = true;
  sigilM.alphaMode = Constants.ALPHA_ADD;
  sigilM.disableDepthWrite = true;
  sigilM.backFaceCulling = false;
  sigil.material = sigilM;
  const accent = hex(look.accent);
  const cleared = hex("#9fb8a8");

  // menhirs
  const stoneM = stage.mat(`menhirM_${zn.id}`, look.walls[3] ?? look.walls[0]!, { spec: look.specular });
  stoneM.diffuseColor = stoneM.diffuseColor.scale(lift);
  const runeM = stage.emissive(`runeM_${zn.id}`, look.accent, 0.6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    const x = zn.x + Math.cos(a) * (zn.radius + 0.9), z = zn.z + Math.sin(a) * (zn.radius + 0.9);
    const h = 1.7 + rng.next() * 0.8;
    const y = heightAt(x, z) - 0.25;
    const st = P(MeshBuilder.CreateCylinder(`menhir_${zn.id}_${i}`, { diameterTop: 0.34, diameterBottom: 0.78, height: h, tessellation: 4 }, scene));
    st.position.set(x, y + h / 2, z);
    st.rotation.set((rng.next() - 0.5) * 0.12, -a + Math.PI / 4, (rng.next() - 0.5) * 0.12);
    st.material = stoneM;
    stage.outline(st);
    stage.caster(st);
    const rune = P(MeshBuilder.CreateBox(`rune_${zn.id}_${i}`, { width: 0.1, height: h * 0.55, depth: 0.04 }, scene));
    const ix = zn.x + Math.cos(a) * (zn.radius + 0.62), iz = zn.z + Math.sin(a) * (zn.radius + 0.62);
    rune.position.set(ix, y + h * 0.5, iz);
    rune.rotation.y = -a + Math.PI / 2;
    rune.material = runeM;
  }

  // barrier: a ribbon of light standing on the terrain round the edge
  const bpos: number[] = [], buv: number[] = [], bidx: number[] = [];
  const bseg = 96, H = 3.4;
  for (let i = 0; i <= bseg; i++) {
    const a = (i / bseg) * Math.PI * 2;
    const x = zn.x + Math.cos(a) * zn.radius, z = zn.z + Math.sin(a) * zn.radius;
    const y = heightAt(x, z) - 0.05;
    bpos.push(x, y, z, x, y + H, z);
    buv.push((i / bseg) * 8, 0, (i / bseg) * 8, 1);
    if (i < bseg) { const b = i * 2; bidx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  const barrier = P(new Mesh(`zoneBarrier_${zn.id}`, scene));
  const bvd = new VertexData();
  bvd.positions = bpos;
  bvd.uvs = buv;
  bvd.indices = bidx;
  bvd.normals = bpos.map((_, k) => (k % 3 === 1 ? 1 : 0));
  bvd.applyToMesh(barrier, false);
  const bm = new StandardMaterial(`zoneBarrierM_${zn.id}`, scene);
  const btex = barrierTex;
  bm.opacityTexture = btex;
  bm.emissiveColor = accent.scale(1.4);
  bm.diffuseColor = Color3.Black();
  bm.specularColor = Color3.Black();
  bm.disableLighting = true;
  bm.alphaMode = Constants.ALPHA_ADD;
  bm.disableDepthWrite = true;
  bm.backFaceCulling = false;
  barrier.material = bm;
  barrier.setEnabled(false);
  stage.noGlow(barrier);

  let rise = 0;
  let last = -1;
  return (t, state) => {
    const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last));
    last = t;
    const active = state === "active";
    tex.wAng = t * (active ? 0.5 : 0.08);
    const pulse = active ? 0.5 + Math.sin(t * 5) * 0.12 : 0.28 + Math.sin(t * 1.3) * 0.04;
    sigilM.emissiveColor = state === "cleared" ? cleared.scale(0.28) : accent.scale(pulse);
    runeM.emissiveColor = state === "cleared" ? cleared.scale(0.4) : accent.scale(active ? 2.2 : 0.7);
    rise = Math.max(0, Math.min(1, rise + (active ? dt * 3 : -dt * 2)));
    barrier.setEnabled(rise > 0.001);
    barrier.scaling.y = 1;
    bm.alpha = rise;
    btex.uOffset = t * 0.12;
    bm.emissiveColor = accent.scale(3.2 * rise);
  };
}
