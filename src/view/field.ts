import { Color3, DirectionalLight, Mesh, MeshBuilder, PointLight, StandardMaterial, Vector3, VertexData } from "@babylonjs/core";
import { Rng } from "../core/rng";
import { clearOfRamps, distToPaths, doorOutside, DOORS, MOON_PATH, PATHS, PROP_IGNORES, PROP_SEED, propFree, rampDistance, solidClearance, TREE } from "../sim/fieldProps";
import { FIELD_SEALS, FIELD_SOLIDS, FIELD_TREES, FieldGround, type SealSolid, type Solid, type SolidKind } from "../sim/ground";
import { BRIDGE, COURT, COURT_TRIM, designHeight, FIELD_HALF, heightAt, insideZone, MOON_GATE, RAMP_LINES, RAMPS, RIM, RIM_FAR, RIM_RISE, rimDistance, riverbedDepth, SWORD, TOWER, ZONES } from "../sim/terrain";
import type { World } from "../sim/world";
import { buildSky, buildWeather } from "./environment";
import { fbm, groundDetailTexture, heightfield, heightfieldMesh, scatter, stoneBox, stoneTexture, valueNoise, type Heightfield, type Scatter } from "./fieldArt";
import type { LookName } from "./looks";
import { FIELD_SHADOW_BOX } from "./shadowBox";
import { hex, type Stage } from "./stage";

/**
 * Field palette per look: the Twilight presets have no ground colours of their own, so the field owns a
 * small set tuned against each look's sky, fog and accent. `hemi` scales the look's sky light (the
 * neon and eclipse looks were tuned for a lamp-lit plaza; an open field under them was near black).
 * `metal` / `brass` dress the Giant Sword, `iron` the courtyard gates.
 */
const FIELD: Record<LookName, {
  grass: string; grass2: string; dirt: string; wet: string; sand: string; rock: string; bark: string; leaf: string;
  metal: string; brass: string; iron: string; hemi: number; bounce: number; wallLift: number; lamps: "none" | "neon" | "braziers";
  /**
   * Field-only distance haze and key light (round 11 review): the looks' fog was tuned for a 30 m plaza (at 0.02-0.03
   * EXP2 density and a near-black colour everything past ~40 m turned into black cut-outs). The field fogs thinner,
   * toward a lit haze near the horizon colour, and the sun / moon is stronger in the dark looks so relief reads.
   */
  fog: string; fogDensity: number; sun: number;
  /** Optional field tints for the sky light and the sun / moon (neon: its saturated blue flooded the whole field). */
  skyTint?: string; sunTint?: string;
  /**
   * The tower's own red stone and its brightness (round 11 leftovers): it used to take the look's lightest wall
   * tone, which read khaki in golden, blue-violet in neon and magenta in eclipse; the landmark stays a red tower.
   */
  tower: string; towerLift: number;
  /**
   * Optional warm-up of the ruin stone (walls, copes, stair) for a look whose sun clips it (user decision "Golden
   * field stone"): `tint` multiplies the stone colour per channel (a warmer base), `sun` scales only its diffuse
   * (the sun and sky light it takes) while the ambient fill keeps the tinted colour, so shaded faces stay lit.
   */
  stone?: { tint: [number, number, number]; sun: number };
}> = {
  plaza: { grass: "#5f8a4c", grass2: "#94985a", dirt: "#a07652", wet: "#5a4a5a", sand: "#c79a72", rock: "#6e5a70", bark: "#4a3040", leaf: "#5a7a48", metal: "#b9c3d6", brass: "#c08a3e", iron: "#3a3440", hemi: 1.15, bounce: 0.15, wallLift: 1.25, lamps: "none", fog: "#7a3a66", fogDensity: 0.0085, sun: 1.1, tower: "#9a5a48", towerLift: 1.44 },
  neon: { grass: "#3e6a6e", grass2: "#4e5a86", dirt: "#6a5a76", wet: "#1e2a40", sand: "#626484", rock: "#44446a", bark: "#2a2038", leaf: "#345a6a", metal: "#8a9cc8", brass: "#9a6aa8", iron: "#262238", hemi: 3.4, bounce: 0.45, wallLift: 2.5, lamps: "neon", fog: "#3a3a78", fogDensity: 0.0095, sun: 2.8, skyTint: "#8088c8", sunTint: "#b0b8ff", tower: "#9a2a28", towerLift: 2.2 },
  golden: { grass: "#a8b066", grass2: "#c2b86a", dirt: "#cc9f66", wet: "#8a8a8a", sand: "#e8c890", rock: "#b89a8a", bark: "#7a5a4a", leaf: "#9aaa5a", metal: "#e2dccc", brass: "#d8a040", iron: "#4a3a30", hemi: 1, bounce: 0, wallLift: 1.1, lamps: "none", fog: "#f0b890", fogDensity: 0.0065, sun: 1, tower: "#8a4038", towerLift: 1.265, stone: { tint: [1, 0.7, 0.55], sun: 0.3 } },
  eclipse: { grass: "#5a4450", grass2: "#6e5a44", dirt: "#9a6040", wet: "#2a1428", sand: "#9a6652", rock: "#5a3444", bark: "#2a1418", leaf: "#5a2a38", metal: "#a08a98", brass: "#a86a3a", iron: "#2a1a22", hemi: 3.8, bounce: 0.55, wallLift: 3.2, lamps: "braziers", fog: "#5a2038", fogDensity: 0.007, sun: 2.6, tower: "#7a3a38", towerLift: 2 },
};

type RGB = [number, number, number];
const rgb = (h: string): RGB => { const c = hex(h); return [c.r, c.g, c.b]; };
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const sat = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** The ramp kerbs' grey (lit, before the tone map) and their ambient share (keeps their shaded faces off black). */
const KERB_GREY = 0.5;
const KERB_AMBIENT = 0.3;

/**
 * The light (per channel) on an upward stone face: the sky light, the directional `lights` from above, and the
 * field's ambient fill times `ambient` (a material whose ambientColor is that share of its diffuse). A colour divided
 * by it renders as that colour, whatever the look's light tint.
 */
function lightOnStone(stage: Stage, lights: readonly DirectionalLight[], ambient: number): Color3 {
  const out = stage.hemi.diffuse.scale(stage.hemi.intensity).add(stage.scene.ambientColor.scale(ambient));
  for (const l of lights) {
    const d = l.direction, len = Math.hypot(d.x, d.y, d.z) || 1;
    out.addInPlace(l.diffuse.scale(l.intensity * Math.max(0, -d.y / len)));
  }
  out.r = Math.max(out.r, 0.05);
  out.g = Math.max(out.g, 0.05);
  out.b = Math.max(out.b, 0.05);
  return out;
}

/** The capstone course on every wall top (terrain.ts COURT_TRIM): its height (the wall is drawn this short) and overhang. */
const COPE = COURT_TRIM.coping;
const COPE_OVER = COURT_TRIM.copingOver;

/**
 * The dirt the ground shows (round 12): the paths, with the one to the Moon Gate now up moonward's north ramp
 * (it ran through the courtyard's wall and up a 60 degree bank), and a worn track up every doorway ramp.
 */
const DIRT_PATHS: (readonly (readonly [number, number])[])[] = (() => {
  const moonRamp = RAMP_LINES[RAMPS.findIndex((r) => r.zone === "moonward" && r.side === "n")]!;
  const out: (readonly (readonly [number, number])[])[] = PATHS.slice();
  out[MOON_PATH] = [[moonRamp[2], moonRamp[3]], [MOON_GATE.x + 10, MOON_GATE.z - 2.5], [MOON_GATE.x, MOON_GATE.z - 3]];
  for (const [x0, z0, x1, z1] of RAMP_LINES) out.push([[x0, z0], [x1, z1]]);
  return out;
})();

/**
 * The visible ground: the sim's height grid inside the field square (so what the hero stands on is what
 * is drawn), the authored shapes past it with extra ridges as the mountains climb away from the rim.
 */
function viewHeight(x: number, z: number): number {
  if (Math.abs(x) <= FIELD_HALF && Math.abs(z) <= FIELD_HALF) return heightAt(x, z);
  const out = smooth(FIELD_HALF, FIELD_HALF + 30, Math.max(Math.abs(x), Math.abs(z)));
  const a = Math.atan2(z, x);
  const ridge = fbm(Math.cos(a) * 3 + 11, Math.sin(a) * 3 - 4, 21);
  const rim = Math.hypot(x, z) > RIM_FAR ? -RIM_RISE : rimDistance(x, z);
  return designHeight(x, z, rim) + out * (ridge * 22 + fbm(x * 0.03, z * 0.03, 5) * 8);
}

/** The drawn ground's look-independent half: its geometry and, per vertex, what the colours are mixed by. */
interface DrawnTerrain {
  hf: Heightfield;
  /** Distance to the rim; past the field square's edge just -30 (deep in the mountains). */
  rim: Float64Array;
  /** Colour noise: broad patches of turf, fine speckle. */
  broad: Float64Array;
  fine: Float64Array;
  /** Inside the rim only (0 past it): distance to the nearest dirt path (ragged edge), riverbed depth, distance to the nearest solid's foot. */
  path: Float64Array;
  bed: Float64Array;
  ao: Float64Array;
}
let drawn: DrawnTerrain | null = null;

/**
 * Computed once per page and kept: it was 84% of every field build (entering the field, changing its Area), and a
 * look only recolours it. 1 m vertices inside the field square: exactly the collider's grid. `ground` = the solids'
 * hash padded to SOLID_NEAR.
 */
function drawnTerrain(ground: FieldGround): DrawnTerrain {
  if (drawn) return drawn;
  const half = 170, hf = heightfield(-half, -half, 1, half * 2, viewHeight, 3);
  const per = () => new Float64Array(hf.n * hf.n);
  const out: DrawnTerrain = { hf, rim: per().fill(-30), broad: per(), fine: per(), path: per(), bed: per(), ao: per() };
  for (let k = 0; k < out.rim.length; k++) {
    const x = hf.positions[k * 3]!, z = hf.positions[k * 3 + 2]!;
    out.broad[k] = fbm(x * 0.045, z * 0.045, 3);
    out.fine[k] = valueNoise(x * 0.35, z * 0.35, 9);
    if (Math.abs(x) <= FIELD_HALF + 2 && Math.abs(z) <= FIELD_HALF + 2) out.rim[k] = rimDistance(x, z);
    if (out.rim[k]! < -2) continue;
    out.path[k] = distToPaths(x, z, DIRT_PATHS) + (valueNoise(x * 0.5, z * 0.5, 4) - 0.5) * 1.4;
    out.bed[k] = riverbedDepth(x, z);
    out.ao[k] = solidClearance(ground.near(x, z), x, z, SOLID_NEAR, AO_IGNORES);
  }
  return (drawn = out);
}

/** (x, z) is within `r` m of any courtyard doorway's outside approach (props stay off the way in). */
function nearDoor(x: number, z: number, r: number): boolean {
  for (const door of DOORS) {
    const [dx, dz] = doorOutside(door, r * 0.5);
    if (Math.hypot(x - dx, z - dz) < r) return true;
  }
  return false;
}

/**
 * The props of the seeded scatter that stay clear of the doorway ramps (sim/terrain.ts RAMPS): `pad` m more than a
 * ramp's half width from its line. Filtered after the scatter has drawn them all, so every other prop keeps its
 * place (rejecting them inside the loops shifted the seeded rolls and reshuffled the whole map's props).
 */
function offRamps(props: Scatter[], pad: number, ext = 0): Scatter[] {
  return props.filter((p) => clearOfRamps(p.x, p.z, pad, ext));
}

/**
 * Grass clear of the ramps (review of round 12): their surface and their cut / filled banks (`pad` m past the
 * ramp's half width: its blend and a little more), and `ext` m past both ends, where the camera follows the hero
 * up or down (tufts on the bank stood between it and him).
 */
const RAMP_CLEAR = { pad: 3.5, ext: 6 };

/** Darkening at the foot of every standing solid (not the rim cliffs, whose crags have their own; not the trunks). */
const AO_IGNORES: ReadonlySet<SolidKind> = new Set<SolidKind>(["cliff", "trunk"]);
/** How far (m) the solids' clearance looks: the AO's reach, and more than any prop's clearance. */
const SOLID_NEAR = 4.5;

type Parent = <T extends Mesh>(m: T) => T;

/**
 * The field scene (round 11 map): authored terrain with the Tower Rise, the north ridge and a dry river
 * valley; ruins in coursed masonry; landmarks seen from anywhere (the climbable tower with its brazier,
 * the Giant Sword, the Moon Gate ring, the broken bridge, the colonnade avenue, the rampart); eight ruin
 * courtyards whose doorways are sealed during a wave by a dropping portcullis or a collapsing arch (the
 * sim owns the colliders, this animates `shut`); a rim of crags and mountains as the physical edge.
 * Pure visuals built from the same data as the colliders (FIELD_SOLIDS). Returns a per-frame updater.
 */
export function buildField(stage: Stage, world: World): (t: number) => void {
  const { scene, look } = stage;
  const root = stage.root;
  const P: Parent = (m) => { m.parent = root; m.isPickable = false; return m; };
  const ambient: Array<(t: number) => void> = [];
  const pal = FIELD[stage.lookName];
  const rng = new Rng(7);
  // a solids hash padded to SOLID_NEAR: distance queries up to that far see every solid (the sim's pads 1.6 m)
  const ground = new FieldGround(FIELD_SOLIDS, SOLID_NEAR);

  buildSky(stage);
  buildHorizon(stage, P);
  if (look.weather !== "none") buildWeather(stage, look.weather, { x: 0, z: 12 }, true);
  stage.hemi.intensity = look.hemi.intensity * pal.hemi;
  // field-only haze and key (characters keep their own light: charLight.ts)
  scene.fogColor = hex(pal.fog);
  scene.fogDensity = pal.fogDensity;
  // ambient fill for the field's stone (only its materials set ambientColor): walls turned away from both
  // the sun and the sky fill read as masonry, not black slabs
  scene.ambientColor = hex(pal.skyTint ?? look.hemi.sky).scale(0.45);
  stage.sun.intensity = look.sun.intensity * pal.sun;
  if (pal.skyTint) stage.hemi.diffuse = hex(pal.skyTint);
  if (pal.sunTint) stage.sun.diffuse = hex(pal.sunTint);
  // the sun's shadows in a box that follows the hero (playtest 2 #10): a map fit to the whole field cut them off
  stage.useShadowBox(FIELD_SHADOW_BOX);

  // ---------------------------------------------------------------- terrain
  const grassA = rgb(pal.grass), grassB = rgb(pal.grass2), dirt = rgb(pal.dirt), wet = rgb(pal.wet), sand = rgb(pal.sand), rock = rgb(pal.rock);
  const toSun = stage.sun.direction.normalizeToNew().scaleInPlace(-1); // the ramp banks turned from the sun are lit up
  const dt = drawnTerrain(ground);
  const terrain = P(heightfieldMesh("fieldGroundVisual", scene, dt.hf, (x, z, h, slope, v) => {
    const n1 = dt.broad[v]!, n2 = dt.fine[v]!, rim = dt.rim[v]!;
    if (rim < -2) return scale(rock, 0.72 + 0.35 * n1 - 0.12 * smooth(-2, -40, rim)); // the mountains behind the cliffs
    const turf = scale(mix(grassA, grassB, smooth(0.3, 0.75, n1)), 0.9 + 0.2 * n2);
    let c = mix(turf, dirt, smooth(0.16, 0.34, slope) * 0.8);
    c = mix(c, scale(dirt, 1.05 + 0.1 * n2), (1 - smooth(0.7, 1.8, dt.path[v]!)) * 0.85);
    // the doorway ramps (review of round 12): a worn dirt road its full width, a darker band along its edges
    // (by the curb stones), so it reads as a built way up and not as a bare clearing
    for (let i = 0; i < RAMPS.length; i++) {
      const r = RAMPS[i]!, d = rampDistance(i, x, z);
      if (d > r.half + r.blend + 1) continue;
      const road = 1 - smooth(r.half - 0.5, r.half + 0.3, d), bank = 1 - smooth(r.half + r.blend, r.half + r.blend + 1, d);
      // outside the curb the turf comes back where the bank is gentle (the old path's dirt made it a bare clearing)
      c = mix(c, turf, (1 - road) * bank * (1 - smooth(0.3, 0.55, slope)) * 0.7);
      c = mix(c, scale(dirt, 1.02 + 0.1 * n2), road * 0.85);
      c = scale(c, 1 - 0.25 * (1 - smooth(0, 0.9, Math.abs(d - r.half - 0.3))));
      // its cut / filled banks: a steep face turned from the sun gets only the sky (the ground takes no ambient
      // fill) and went near black (RGB ~28, 10, 15 by moonward's ramp against the rim cliffs' ~60, 22, 29): a warm
      // earth up to 1.7x as bright, about as lit as those rock faces, warmed against the sky's tint (lit by the sky
      // alone it read magenta, like plaster)
      if (d > r.half && slope > 0.4) {
        const gx = (viewHeight(x + 0.5, z) - viewHeight(x - 0.5, z)), gz = (viewHeight(x, z + 0.5) - viewHeight(x, z - 0.5));
        const lit = (-gx * toSun.x + toSun.y - gz * toSun.z) / Math.hypot(gx, 1, gz);
        const k = smooth(0.4, 0.9, slope) * (1 - smooth(0.1, 0.5, lit)) * bank;
        const layer = 0.85 + 0.3 * smooth(0.3, 0.7, valueNoise(h * 0.7, (x + z) * 0.05, 17));
        c = mix(c, scale(mix(dirt, sand, 0.45), layer), k * 0.6);
        c = [c[0] * (1 + 0.85 * k), c[1] * (1 + 0.7 * k), c[2] * (1 + 0.25 * k)];
      }
    }
    const bed = dt.bed[v]!;
    c = mix(c, wet, smooth(0.35, 1.2, bed) * 0.85);
    c = mix(c, scale(sand, 0.9 + 0.2 * n2), smooth(1.55, 2.1, bed));
    // trampled ground round every courtyard, cracked earth round the sword
    for (const zn of ZONES) if (insideZone(zn, x, z, -(COURT.thick + 3))) c = mix(c, scale(dirt, 0.95 + 0.1 * n2), 0.45);
    const sw = Math.hypot(x - SWORD.x, z - SWORD.z);
    if (sw < 7) c = mix(c, scale(dirt, 0.7 + 0.2 * n2), (1 - smooth(2.5, 7, sw)) * 0.8);
    const ao = dt.ao[v]!;
    if (ao < 3) c = scale(c, 0.62 + 0.38 * smooth(0, 3, ao));
    // scree at the cliff foot
    if (rim < 7) c = mix(c, scale(rock, 0.85 + 0.3 * n1), (1 - smooth(-2, 7, rim)) * 0.85);
    return c;
  }));
  const groundM = stage.mat("fieldGroundM", "#ffffff", { spec: 0.02, power: 20, rim: false });
  groundM.diffuseTexture = groundDetailTexture(scene);
  terrain.material = groundM;
  terrain.receiveShadows = true;
  stage.noGlow(terrain);

  // ---------------------------------------------------------------- materials
  const stoneTex = stoneTexture(scene, 11);
  const stoneM = (name: string, color: string, k = 1, ruin = false): StandardMaterial => {
    const m = stage.mat(name, color, { spec: look.specular * 0.6 });
    m.diffuseTexture = stoneTex;
    m.diffuseColor = hex(color).scale(k);
    const warm = ruin ? pal.stone : undefined;
    if (warm) m.diffuseColor.set(m.diffuseColor.r * warm.tint[0], m.diffuseColor.g * warm.tint[1], m.diffuseColor.b * warm.tint[2]);
    m.ambientColor = m.diffuseColor.clone(); // takes the field's ambient fill (scene.ambientColor): faces away from the sun are not black
    // less sun on this stone (the clamp at 1 per channel turned sunlit faces khaki); the fill above keeps its colour
    if (warm) m.diffuseColor.scaleInPlace(warm.sun);
    return m;
  };
  // A floor on each wall tone's brightness (0.9 x the look's mean): the darkest tone (plaza #4a2e5a) made
  // walls in soft shade read as flat near-black blocks (fd-avenue's right edge).
  const toneLum = look.walls.map((c) => hex(c).toLuminance());
  const lumFloor = 0.9 * toneLum.reduce((a, b) => a + b, 0) / toneLum.length;
  const toneLift = toneLum.map((l) => pal.wallLift * Math.max(1, lumFloor / Math.max(l, 1e-3)));
  const wallMats = look.walls.map((c, i) => stoneM(`fieldWall${i}`, c, toneLift[i]!, true));
  const copeMats = look.walls.map((c, i) => stoneM(`fieldCope${i}`, c, toneLift[i]! * (pal.stone ? 1.1 : 1.25), true)); // a lighter course (less so where the sun clips)
  const wallM = (i: number) => wallMats[i % wallMats.length]!;
  const copeM = (i: number) => copeMats[i % copeMats.length]!;
  // the tower: its own red stone in every look (pal.tower), lifted per look so it never reads as a black slab
  const towerM = stoneM("fieldTowerM", pal.tower, pal.towerLift);
  const towerCopeM = stoneM("fieldTowerCopeM", pal.tower, pal.towerLift * (1.35 / 1.15)); // its shelves, roof and corbels: the same stone, a lighter course
  /** The solid's box, `short` m short of its top (a wall under its coping). */
  const box = (sd: Solid, name: string, mat: StandardMaterial, cast: boolean, short = 0): Mesh => {
    const m = P(stoneBox(name, sd.hx * 2, sd.y1 - short - sd.y0, sd.hz * 2, scene));
    m.position.set(sd.x, (sd.y0 + sd.y1 - short) / 2, sd.z);
    m.rotation.y = sd.yaw;
    m.material = mat;
    m.receiveShadows = true;
    stage.outline(m);
    if (cast) stage.caster(m);
    return m;
  };
  /**
   * A lighter capstone course, overhanging a little, from COPE under the solid's top to the top (the wall itself is
   * drawn COPE short): the wall reads as built, its top is where the hero stands, and no face of the two is shared
   * (their coplanar tops z-fought: the flickering wall tops of playtest 2 #6).
   */
  const coping = (sd: Solid, mat: StandardMaterial): void => {
    const m = P(stoneBox("coping", sd.hx * 2 + 2 * COPE_OVER, COPE, sd.hz * 2 + 2 * COPE_OVER, scene));
    m.position.set(sd.x, sd.y1 - COPE / 2, sd.z);
    m.rotation.y = sd.yaw;
    m.material = mat;
    stage.outline(m);
  };
  /** Merges loose boxes (world transforms baked) into one mesh: one draw call for a whole courtyard's masonry. */
  const merged = (name: string, parts: Mesh[], mat: StandardMaterial, cast: boolean): Mesh | null => {
    if (parts.length === 0) return null;
    const m = Mesh.MergeMeshes(parts, true, true);
    if (!m) return null;
    m.name = name;
    P(m);
    m.material = mat;
    m.receiveShadows = true;
    stage.outline(m);
    if (cast) stage.caster(m);
    return m;
  };
  const loose = (w: number, h: number, d: number, x: number, y: number, z: number, yaw: number): Mesh => {
    const m = stoneBox("part", w, h, d, scene);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    return m;
  };

  // ---------------------------------------------------------------- ruins (same boxes as the colliders)
  const rubble: Scatter[] = [];
  const addRubble = (sd: Solid, n: number, base: Color3, spread = 1.1): void => {
    // base = the wall material's own (lifted) colour: raw look tones made near-black flat blocks in the lifted looks
    for (let i = 0; i < n; i++) {
      const along = (rng.next() * 2 - 1) * (sd.hx + 0.6), side = (rng.next() < 0.5 ? -1 : 1) * (sd.hz + 0.25 + rng.next() * spread);
      const x = sd.x + along * sd.c + side * sd.s, z = sd.z - along * sd.s + side * sd.c;
      if (rimDistance(x, z) < 0.5) continue;
      const s = 0.18 + rng.next() * 0.32;
      const k = 0.85 + rng.next() * 0.35;
      rubble.push({ x, y: heightAt(x, z) + s * 0.3, z, yaw: rng.next() * 6.28, tilt: (rng.next() - 0.5) * 0.9, sx: s * (1 + rng.next()), sy: s, sz: s * (0.8 + rng.next() * 0.6), color: base.scale(k) });
    }
  };
  let wi = 0;
  const courtParts: Mesh[][] = wallMats.map(() => []);
  const courtCaps: Mesh[] = [];
  const bridgeParts: Mesh[] = [];
  const beamParts: Mesh[] = [];
  for (const sd of FIELD_SOLIDS) {
    const mi = wi % wallMats.length;
    switch (sd.kind) {
      case "wall":
        box(sd, "ruinWall", wallMats[mi]!, sd.y1 - sd.y0 > 3.2, COPE);
        coping(sd, copeMats[mi]!);
        addRubble(sd, 5 + Math.round(sd.hx * 1.5), wallMats[mi]!.diffuseColor);
        wi++;
        break;
      case "walk":
        box(sd, "wallWalk", copeM(1), false);
        break;
      case "pillar":
        buildPillar(stage, P, sd, wallM(2), copeM(2));
        break;
      case "beam":
        beamParts.push(loose(sd.hx * 2, sd.y1 - sd.y0, sd.hz * 2, sd.x, (sd.y0 + sd.y1) / 2, sd.z, sd.yaw));
        break;
      case "tower":
      case "shell":
        box(sd, sd.kind, towerM, true, sd.kind === "shell" ? COPE : 0);
        if (sd.kind === "shell") coping(sd, towerCopeM);
        break;
      case "shelf":
      case "roof":
        box(sd, sd.kind, towerCopeM, true);
        break;
      case "deck":
      case "pier":
      case "rail":
        bridgeParts.push(loose(sd.hx * 2, sd.y1 - sd.y0, sd.hz * 2, sd.x, (sd.y0 + sd.y1) / 2, sd.z, sd.yaw));
        if (sd.kind === "deck") addRubble({ ...sd, hz: 0.3 }, 6, wallM(1).diffuseColor, 2.5);
        break;
      default:
        break; // court / lintel / seal: per courtyard below; cliff: crags; blade...pommel: the sword; ring: the Moon Gate
    }
  }
  merged("colonnadeBeams", beamParts, copeM(2), true);
  merged("bridge", bridgeParts, wallM(1), true);
  buildStair(stage, P, stoneM("fieldStairM", look.walls[1] ?? look.walls[0]!, pal.wallLift * 1.05, true));
  // fallen column drums along the avenue, rubble at the tower foot and under the bridge's gap
  for (let i = 0; i < 4; i++) {
    const x = (i % 2 ? 6.5 : -6.5) + (rng.next() - 0.5), z = -16 - i * 5.5 - rng.next() * 2;
    const drum = P(MeshBuilder.CreateCylinder("drum", { diameter: 1.05, height: 1.2 + rng.next() * 0.6, tessellation: 12 }, scene));
    drum.position.set(x, heightAt(x, z) + 0.42, z);
    drum.rotation.set(Math.PI / 2, rng.next() * 3, 0);
    drum.material = wallM(2);
    stage.outline(drum);
  }
  const towerSolid = FIELD_SOLIDS.find((s) => s.kind === "tower")!;
  addRubble({ ...towerSolid, hx: towerSolid.hx + 0.6, hz: towerSolid.hz + 0.6 }, 22, towerM.diffuseColor); // fallen tower stone
  addRubble({ kind: "deck", x: BRIDGE.x, z: -48.7, yaw: 0, hx: 1.6, hz: 1.4, y0: 0, y1: 0, c: 1, s: 0, r: 2 }, 14, wallM(1).diffuseColor, 1.2);

  // corbels under the tower's overhanging shelves (visual only, under the climbing route): the landing
  // 9 m up no longer reads as a slab floating off the shaft
  {
    const tb = heightAt(TOWER.x, TOWER.z);
    const corbels: Mesh[] = [];
    for (const k of TOWER.blocks) {
      if (k.kind !== "shelf" || k.v0 > -3.5) continue; // the south landing (it juts 3.4 m out of the shaft's south face)
      for (const u of [-1.9, 0.1, 2.1]) {
        corbels.push(loose(0.8, 1.4, 2.6, TOWER.x + u, tb + k.y0 - 0.7, TOWER.z - TOWER.half - 1.3, 0));
        corbels.push(loose(0.6, 1.2, 1.4, TOWER.x + u, tb + k.y0 - 2, TOWER.z - TOWER.half - 0.7, 0));
      }
    }
    merged("towerCorbels", corbels, towerCopeM, true);
  }

  // the tower's brazier beacon: seen from anywhere on the field
  const towerTop = heightAt(TOWER.x, TOWER.z) + TOWER.height + TOWER.topThick / 2;
  const bowl = P(MeshBuilder.CreateCylinder("brazier", { diameterTop: 1.4, diameterBottom: 0.7, height: 0.7, tessellation: 10 }, scene));
  bowl.position.set(TOWER.x + 1.6, towerTop + 0.35, TOWER.z + 1.6);
  bowl.material = stage.mat("brazierM", look.walls[0]!, { spec: 0.1 });
  stage.outline(bowl);
  const flameM = stage.emissive("flameM", look.accent, 0.85); // under the bloom threshold: a coloured flame, not a white blob
  const flame = P(MeshBuilder.CreateCylinder("flame", { diameterTop: 0, diameterBottom: 1.1, height: 1.6, tessellation: 7 }, scene));
  flame.position.set(bowl.position.x, towerTop + 1.4, bowl.position.z);
  flame.material = flameM;
  // Its light warms the roof round the bowl only. Point lights cast no shadows here, so the old 22 m / 14
  // light shone through the roof onto the climb's shell face and shelves (and the ground at the foot) and
  // clamped their red stone to a pale yellow-grey (StandardMaterial clamps light x colour at 1 per channel).
  const BEACON = 2.5;
  const beacon = new PointLight("towerBeacon", new Vector3(bowl.position.x, towerTop + 2.2, bowl.position.z), scene);
  beacon.diffuse = hex(look.accent);
  beacon.intensity = BEACON;
  beacon.range = 6;
  beacon.parent = root;
  ambient.push((t) => {
    const f = 1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.06;
    flame.scaling.set(1, f, 1);
    beacon.intensity = BEACON * f;
  });

  // ---------------------------------------------------------------- landmarks
  buildSword(stage, P, pal, look.accent);
  buildMoonGate(stage, P, wallM(3), copeM(3), look.accent);
  const crags = buildRim(pal.rock, Math.min(2, pal.wallLift)); // lifted like the walls: the dark looks lost the edge in the night
  const cragMesh = P(MeshBuilder.CreateIcoSphere("crag", { radius: 1, subdivisions: 1, flat: true }, scene));
  scatter(cragMesh, crags, stage.mat("cragM", "#ffffff", { spec: 0.03 }));
  stage.outline(cragMesh);
  cragMesh.receiveShadows = true;

  // ---------------------------------------------------------------- courtyards
  const accent = hex(look.accent);
  const cleared = hex("#9fb8a8");
  const ironM = stage.mat("gateIronM", pal.iron, { spec: 0.5, power: 64 });
  // paved courtyard floors: the look's sand tone in the masonry texture, lifted so a walled-in floor is not a black hole
  const floorM = stoneM("courtFloorM", pal.rock, Math.min(1.6, 0.9 * pal.wallLift));
  const zoneViews = ZONES.map((_zn, zi) => buildCourtyard(stage, P, zi, wallMats, floorM, courtParts, courtCaps, ironM, rng, pal.wallLift));
  // no shadow casting: 9-11 m walls under a low twilight sun left every courtyard floor in black shade
  courtParts.forEach((parts, i) => merged(`courtWalls${i}`, parts, wallMats[i]!, false));
  merged("courtCaps", courtCaps, copeM(0), false);
  const zs = world.zones.zones;
  ambient.push((t) => {
    for (let i = 0; i < zoneViews.length; i++) {
      const z = zs[i]!;
      const active = z.state === "active";
      const pulse = active ? 1.6 + Math.sin(t * 6) * 0.5 : 0.55 + Math.sin(t * 1.3 + i) * 0.08;
      zoneViews[i]!.runes.emissiveColor = z.state === "cleared" ? cleared.scale(0.45) : accent.scale(pulse);
      for (let k = 0; k < z.seals.length; k++) zoneViews[i]!.seals[k]!(t, z.seals[k]!.shut, z.seals[k]!.closed);
    }
  });

  // rubble scattered at the ruins, the tower, the bridge (one thin-instanced mesh)
  const rubbleMesh = P(MeshBuilder.CreateBox("rubble", { size: 1 }, scene));
  const rubbleM = stage.mat("rubbleM", "#ffffff", { spec: 0.02 });
  rubbleM.diffuseTexture = stoneTex;
  rubbleM.ambientColor = Color3.White(); // the field's ambient fill (x the instance colour), like the walls: no black shaded faces
  scatter(rubbleMesh, rubble, rubbleM);
  stage.outline(rubbleMesh);
  rubbleMesh.receiveShadows = true;

  // ---------------------------------------------------------------- props: rocks, grass, trees
  // the seeded scatter (fieldProps.ts): rocks, then grass; the trees (FIELD_TREES) continue its stream in the sim
  const scatterRng = new Rng(PROP_SEED);
  const clearance = (x: number, z: number): number => solidClearance(ground.near(x, z), x, z, SOLID_NEAR, PROP_IGNORES);
  const free = (x: number, z: number, clear: number): boolean => propFree(clearance, x, z, clear);
  const rocks: Scatter[] = [];
  const rockBase = hex(pal.rock).scale(pal.lamps === "none" ? 1.05 : Math.min(1.35, Math.sqrt(pal.wallLift))); // dark looks: boulders a step lighter than the ground; lit looks: a little darker (pale plates read as placeholders)
  for (let i = 0; i < 1200 && rocks.length < 190; i++) {
    const a = scatterRng.next() * Math.PI * 2, r = 6 + Math.sqrt(scatterRng.next()) * 84;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const nearRim = rimDistance(x, z) < 6;
    if ((!nearRim && !free(x, z, 1.2)) || rimDistance(x, z) < 1 || distToPaths(x, z) < 1.6 || ZONES.some((zn) => insideZone(zn, x, z, -(COURT.thick + 3.5))) || nearDoor(x, z, 12)) continue;
    const big = (scatterRng.next() < 0.08 && distToPaths(x, z) > 5) || nearRim;
    const s = big ? 0.7 + scatterRng.next() * 0.8 : 0.2 + scatterRng.next() * 0.45;
    rocks.push({ x, y: heightAt(x, z) + s * 0.15, z, yaw: scatterRng.next() * 6.28, tilt: (scatterRng.next() - 0.5) * 0.5, sx: s * (1 + scatterRng.next() * 0.6), sy: s * (0.75 + scatterRng.next() * 0.45), sz: s * (0.8 + scatterRng.next() * 0.4), color: rockBase.scale(0.85 + scatterRng.next() * 0.5) });
  }
  const rockMesh = P(MeshBuilder.CreateIcoSphere("rock", { radius: 1, subdivisions: 1, flat: true }, scene));
  const rockM = stage.mat("rockM", "#ffffff", { spec: 0.04 });
  rockM.ambientColor = Color3.White(); // ambient fill like the stone: boulders turned from the sun were flat dark blobs
  scatter(rockMesh, offRamps(rocks, 1), rockM);
  stage.outline(rockMesh);
  rockMesh.receiveShadows = true;

  const tufts: Scatter[] = [];
  const gA = hex(pal.grass), gB = hex(pal.grass2);
  for (let i = 0; i < 16000 && tufts.length < 4500; i++) {
    const a = scatterRng.next() * Math.PI * 2, r = Math.sqrt(scatterRng.next()) * 88;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (fbm(x * 0.06, z * 0.06, 12) < 0.42 || riverbedDepth(x, z) > 1.2 || distToPaths(x, z) < 1.4 || !free(x, z, 0.6) || rimDistance(x, z) < 5) continue;
    const s = 0.75 + scatterRng.next() * 0.7;
    tufts.push({ x, y: heightAt(x, z) - 0.02, z, yaw: scatterRng.next() * 6.28, tilt: 0, sx: s, sy: s * (0.8 + scatterRng.next() * 0.7), sz: s, color: Color3.Lerp(gA, gB, scatterRng.next()).scale(0.95 + scatterRng.next() * 0.35) });
  }
  const tuft = P(tuftMesh(stage));
  // no grass on a ramp, on its cut banks or on the camera's line up / down it (RAMP_CLEAR), nor on the dirt paths
  // the round 12 map re-routed (the moon path now runs up moonward's ramp)
  const grass = offRamps(tufts, RAMP_CLEAR.pad, RAMP_CLEAR.ext).filter((p) => distToPaths(p.x, p.z, DIRT_PATHS) >= 1.4);
  scatter(tuft, grass, stage.mat("tuftM", "#ffffff", { spec: 0, rim: false }));

  // a low stone curb along both sides of every ramp, one continuous kerb following the ground: its edge reads
  // against the bank (it read as a bare clearing, then separate stones read as gapped sleepers / teeth on the slope);
  // grey cut stone in every look (its material is set with the lights below)
  const kerbs: Mesh[] = [];
  RAMPS.forEach((r, i) => {
    const [ax, az, bx, bz] = RAMP_LINES[i]!;
    const len = Math.hypot(bx - ax, bz - az), ox = (bx - ax) / len, oz = (bz - az) / len;
    for (const side of [-1, 1]) {
      const off = r.half + 0.19;
      const path: Vector3[] = [];
      for (let s = 0.3; s <= len - 0.3 + 1e-6; s += Math.min(0.4, (len - 0.6) / 2)) {
        const x = ax + ox * s - oz * side * off, z = az + oz * s + ox * side * off;
        path.push(new Vector3(x, heightAt(x, z) + 0.04, z));
      }
      const shape = [new Vector3(-0.12, -0.14, 0), new Vector3(0.12, -0.14, 0), new Vector3(0.1, 0.06, 0), new Vector3(-0.1, 0.06, 0)];
      kerbs.push(MeshBuilder.ExtrudeShape(`rampKerb${i}${side}`, { shape, path, closeShape: true, cap: Mesh.CAP_ALL }, scene));
    }
  });
  const kerb = kerbs.length ? Mesh.MergeMeshes(kerbs, true) : null;
  if (kerb) {
    P(kerb);
    kerb.name = "rampKerbs";
    kerb.convertToFlatShadedMesh(); // cut stone faces, not a rounded pipe
    kerb.receiveShadows = true;
  }

  // the trees: the sim's (their trunks are solid, playtest 2 #17), drawn as they stand
  const bark = hex(pal.bark), leaf = hex(pal.leaf);
  const trunks: Scatter[] = FIELD_TREES.map((t) => ({ x: t.x, y: t.y, z: t.z, yaw: t.yaw, tilt: t.lean, sx: t.s, sy: t.s, sz: t.s, color: bark.scale(t.bark) }));
  const crowns: Scatter[] = FIELD_TREES.map((t) => ({ x: t.x, y: t.y, z: t.z, yaw: t.yaw, tilt: t.lean, sx: t.s, sy: t.s, sz: t.s, color: leaf.scale(t.leaf) }));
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
  skyFill.diffuse = hex(pal.skyTint ?? look.hemi.sky);
  skyFill.specular = Color3.Black();
  skyFill.intensity = 0.32 * pal.hemi;
  skyFill.parent = root;

  // the ramp kerbs read as grey stone in every look: a sand / dirt stone under the plaza and eclipse light read salmon
  // and mauve (and the look's rim light flooded the thin kerb), so the kerb is a neutral grey divided by the tint of
  // the light on it (KERB_GREY: its lit grey before the tone map), without the rim
  if (kerb) {
    const kerbM = stage.mat("kerbM", "#ffffff", { spec: 0.04, rim: false });
    const lit = lightOnStone(stage, [stage.sun, skyFill], KERB_AMBIENT);
    kerbM.diffuseColor = new Color3(KERB_GREY / lit.r, KERB_GREY / lit.g, KERB_GREY / lit.b);
    kerbM.ambientColor = kerbM.diffuseColor.scale(KERB_AMBIENT);
    kerb.material = kerbM;
  }

  return (t) => { for (const f of ambient) f(t); };
}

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
  ridge("ridgeFar", 420, 14, 40, 3, 0.55);
  ridge("ridgeNear", 330, 8, 26, 8, 0.25);
}

/**
 * The rim: tall faceted crags standing along every cliff edge, their inner faces on the edge (the cliff
 * collider's face), in two ranks so the wall reads solid; the terrain behind them climbs into mountains.
 */
function buildRim(rockColor: string, lift: number): Scatter[] {
  const r = new Rng(31);
  const out: Scatter[] = [];
  const base = hex(rockColor).scale(lift);
  for (let i = 0; i < RIM.length; i++) {
    const [ax, az] = RIM[i]!, [bx, bz] = RIM[(i + 1) % RIM.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    let ox = (bz - az) / len, oz = -(bx - ax) / len;
    if (ox * (ax + bx) + oz * (az + bz) < 0) {
      ox = -ox;
      oz = -oz;
    }
    const n = Math.ceil(len / 3);
    for (let k = 0; k < n; k++) {
      const t = (k + r.next() * 0.6) / n;
      for (const rank of [0, 1]) {
        const sx = 2.4 + r.next() * 1.8, sy = rank === 0 ? 6 + r.next() * 7 : 9 + r.next() * 8, sz = 2.2 + r.next();
        const off = rank === 0 ? sz * 0.95 : sz * 2.2 + 2;
        const x = ax + (bx - ax) * t + ox * off, z = az + (bz - az) * t + oz * off;
        out.push({ x, y: heightAt(x, z) - 1, z, yaw: Math.atan2(ox, oz) + (r.next() - 0.5) * 0.5, tilt: (r.next() - 0.5) * 0.25, sx, sy, sz, color: base.scale(0.75 + r.next() * 0.45 - rank * 0.1) });
      }
    }
  }
  return out;
}

/** The Giant Sword: blade, crossguard, grip, pommel, in the colliders' boxes (sim/ground.ts). */
function buildSword(stage: Stage, P: Parent, pal: (typeof FIELD)[LookName], accent: string): void {
  const { scene } = stage;
  const S = SWORD;
  const parts = FIELD_SOLIDS.filter((s) => s.kind === "blade" || s.kind === "guard" || s.kind === "grip" || s.kind === "pommel");
  const steel = stage.mat("swordSteelM", pal.metal, { spec: 0.45, power: 96 });
  steel.diffuseColor = steel.diffuseColor.scale(0.62); // steel reads as metal, not a white light column
  const brass = stage.mat("swordBrassM", pal.brass, { spec: 0.7, power: 64 });
  const leather = stage.mat("swordGripM", "#3a2230", { spec: 0.1 });
  for (const sd of parts) {
    const h = sd.y1 - sd.y0, y = (sd.y0 + sd.y1) / 2;
    let m: Mesh;
    if (sd.kind === "blade") {
      // a diamond section: a flattened four-sided prism exactly as wide and thick as the collider box
      m = MeshBuilder.CreateCylinder("swordBlade", { diameter: 1, height: h, tessellation: 4 }, scene);
      m.scaling.set(sd.hx * 2, 1, sd.hz * 2);
      m.rotation.y = sd.yaw; // the 4-gon's corners already sit on its axes: width along the blade, thickness across
      m.bakeCurrentTransformIntoVertices();
      m.material = steel;
      // the fuller: a dark groove down both faces
      const fuller = P(MeshBuilder.CreateBox("swordFuller", { width: 0.34, height: h * 0.8, depth: sd.hz * 2 + 0.06 }, scene));
      fuller.position.set(sd.x, sd.y0 + h * 0.55, sd.z);
      fuller.rotation.y = sd.yaw;
      fuller.material = stage.mat("swordFullerM", pal.iron, { spec: 0.6 });
      // the dark looks (neon, eclipse): both cutting edges glow, so the landmark reads across the field at night
      if (pal.lamps !== "none") {
        for (const side of [-1, 1]) {
          const edge = P(MeshBuilder.CreateBox("swordEdge", { width: 0.1, height: h * 0.96, depth: 0.1 }, scene));
          edge.position.set(sd.x + side * sd.hx * sd.c, sd.y0 + h * 0.5, sd.z - side * sd.hx * sd.s);
          edge.rotation.y = sd.yaw;
          edge.material = stage.emissive("swordEdgeM", accent, 1.5);
        }
      }
    } else if (sd.kind === "grip") {
      m = MeshBuilder.CreateCylinder("swordGrip", { diameter: sd.hx * 2, height: h, tessellation: 10 }, scene);
      m.material = leather;
      for (let k = 1; k < 4; k++) {
        const ring = P(MeshBuilder.CreateTorus("gripRing", { diameter: sd.hx * 2 + 0.04, thickness: 0.09, tessellation: 12 }, scene));
        ring.position.set(sd.x, sd.y0 + (h * k) / 4, sd.z);
        ring.material = brass;
      }
    } else if (sd.kind === "pommel") {
      m = MeshBuilder.CreateIcoSphere("swordPommel", { radius: sd.hx * 1.05, subdivisions: 2, flat: true }, scene);
      m.material = brass;
      const gem = P(MeshBuilder.CreateIcoSphere("swordGem", { radius: 0.32, subdivisions: 1, flat: true }, scene));
      gem.position.set(sd.x, y + 0.1, sd.z);
      gem.material = stage.emissive("swordGemM", accent, 2);
    } else {
      m = stoneBox("swordGuard", sd.hx * 2, h, sd.hz * 2, scene);
      m.rotation.y = sd.yaw;
      m.material = brass;
      // flared ends
      for (const side of [-1, 1]) {
        const cap = P(MeshBuilder.CreateBox("guardCap", { size: 1.05 }, scene));
        cap.position.set(sd.x + side * (sd.hx + 0.1) * Math.cos(sd.yaw), y, sd.z - side * (sd.hx + 0.1) * Math.sin(sd.yaw));
        cap.rotation.set(0, sd.yaw, Math.PI / 4);
        cap.material = brass;
        stage.outline(cap);
      }
    }
    P(m);
    m.position.set(sd.x, y, sd.z);
    if (sd.kind !== "blade" && sd.kind !== "guard") m.rotation.y = sd.yaw;
    m.receiveShadows = true;
    stage.outline(m);
    stage.caster(m);
  }
  void S;
}

/** The Moon Gate: a stone ring standing on the ridge, footing blocks, a glowing inner band. */
function buildMoonGate(stage: Stage, P: Parent, stone: StandardMaterial, cope: StandardMaterial, accent: string): void {
  const { scene } = stage;
  const G = MOON_GATE;
  const base = heightAt(G.x, G.z) - 0.1;
  const ring = P(MeshBuilder.CreateTorus("moonGate", { diameter: G.R * 2, thickness: G.tube * 2, tessellation: 56 }, scene));
  ring.position.set(G.x, base + G.lift, G.z);
  ring.rotation.x = Math.PI / 2;
  ring.scaling.set(1, G.depth / (G.tube * 2), 1); // the ring's depth along z (the torus axis, turned onto z)
  ring.material = stone;
  ring.receiveShadows = true;
  stage.outline(ring);
  stage.caster(ring);
  // keystone and voussoir joints: blocks proud of the ring at its crown and shoulders
  for (const a of [0, 0.7, -0.7, 1.4, -1.4]) {
    const k = P(stoneBox("moonKey", a === 0 ? 1.3 : 0.9, G.tube * 2 + 0.3, G.depth + 0.25, scene));
    k.position.set(G.x + Math.sin(a) * G.R, base + G.lift + Math.cos(a) * G.R, G.z);
    k.rotation.z = -a;
    k.material = cope;
    stage.outline(k);
  }
  // footings where the ring meets the ground
  for (const side of [-1, 1]) {
    const f = P(stoneBox("moonFoot", 3.2, 1.2, G.depth + 1.2, scene));
    f.position.set(G.x + side * Math.sqrt(G.R * G.R - G.lift * G.lift), base + 0.4, G.z);
    f.material = cope;
    f.receiveShadows = true;
    stage.outline(f);
  }
  // the glowing inner band on both faces, only the arc above the ground (the glow layer draws through the terrain)
  const ri = G.R - G.tube - 0.02, a0 = Math.acos(Math.min(1, (G.lift - 0.3) / ri));
  const bandM = stage.emissive("moonBandM", accent, 1.6);
  for (const dz of [-G.depth / 2 - 0.02, G.depth / 2 + 0.02]) {
    const arc: Vector3[] = [];
    for (let k = 0; k <= 64; k++) {
      const a = a0 + ((2 * Math.PI - 2 * a0) * k) / 64; // from the ground on one side, over the top, to the other
      arc.push(new Vector3(G.x + Math.sin(a) * ri, base + G.lift - Math.cos(a) * ri, G.z + dz));
    }
    const band = P(MeshBuilder.CreateTube("moonBand", { path: arc, radius: 0.09, tessellation: 6 }, scene));
    band.material = bandM;
  }
}

/**
 * One courtyard: its wall and lintel boxes (pushed into the merged per-material lists), broken merlons,
 * jamb pilasters and keystones (the caps list), a paved floor slab, rune strips over every doorway
 * (lit by the zone state), and per doorway its seal: an iron portcullis dropping out of the arch, or
 * the arch collapsing into a rubble plug. Returns the rune material and one animator per seal.
 */
function buildCourtyard(
  stage: Stage, P: Parent, zi: number, wallMats: StandardMaterial[], floorM: StandardMaterial, courtParts: Mesh[][], caps: Mesh[], ironM: StandardMaterial, rng: Rng, lift: number,
): { runes: StandardMaterial; seals: ((t: number, shut: number, closed: boolean) => void)[] } {
  const { scene, look } = stage;
  const zn = ZONES[zi]!;
  const mi = (zi + 1) % wallMats.length;
  const mine = FIELD_SOLIDS.filter((s) => s.zone === zi);
  const floor = heightAt(zn.x, zn.z);
  const stoneBoxAt = (w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, roll = 0): Mesh => {
    const m = stoneBox("cp", w, h, d, scene);
    m.position.set(x, y, z);
    m.rotation.set(0, yaw, roll);
    return m;
  };
  for (const sd of mine) {
    if (sd.kind === "court" || sd.kind === "lintel") {
      // the wall drawn COPE short under its coping (no shared face: the tops z-fought)
      courtParts[mi]!.push(stoneBoxAt(sd.hx * 2, sd.y1 - COPE - sd.y0, sd.hz * 2, sd.x, (sd.y0 + sd.y1 - COPE) / 2, sd.z, sd.yaw));
      caps.push(stoneBoxAt(sd.hx * 2 + 2 * COPE_OVER, COPE, sd.hz * 2 + 2 * COPE_OVER, sd.x, sd.y1 - COPE / 2, sd.z, sd.yaw));
    } else if (sd.kind === "merlon" || sd.kind === "pilaster" || sd.kind === "keystone") {
      // the broken merlons, the jamb pilasters and the keystones: exactly their colliders (terrain.ts courtTrim)
      caps.push(stoneBoxAt(sd.hx * 2, sd.y1 - sd.y0, sd.hz * 2, sd.x, (sd.y0 + sd.y1) / 2, sd.z, sd.yaw));
    }
  }
  // paved floor
  const slab = P(stoneBox(`courtFloor_${zn.id}`, zn.hx * 2, 0.14, zn.hz * 2, scene));
  slab.position.set(zn.x, floor - 0.04, zn.z);
  slab.rotation.y = zn.yaw;
  slab.material = floorM;
  slab.receiveShadows = true;
  // doorways
  const runes = stage.emissive(`courtRunesM_${zn.id}`, look.accent, 0.6);
  const runeParts: Mesh[] = [];
  const seals: ((t: number, shut: number, closed: boolean) => void)[] = [];
  for (const sd of FIELD_SEALS) {
    if (sd.zone !== zi) continue;
    const base = sd.y0, dw = COURT.doorWidth, dh = COURT.doorHeight;
    for (const face of [-1, 1]) {
      // rune strip across the arch, over the keystone, proud of both faces
      const fx = sd.inX * face * (COURT.thick / 2 + 0.12), fz = sd.inZ * face * (COURT.thick / 2 + 0.12);
      const rune = MeshBuilder.CreateBox("rune", { width: dw + 1.2, height: 0.12, depth: 0.05 }, scene);
      rune.position.set(sd.x + fx * 1.25, base + dh + 1.05, sd.z + fz * 1.25);
      rune.rotation.y = sd.yaw;
      runeParts.push(rune);
    }
    seals.push(sd.sealKind === "gate" ? buildGate(stage, P, sd, ironM) : buildRubbleSeal(stage, P, sd, wallMats[mi]!, rng, lift));
  }
  const runeMesh = Mesh.MergeMeshes(runeParts, true, true);
  if (runeMesh) {
    P(runeMesh);
    runeMesh.material = runes;
  }
  return { runes, seals };
}

/**
 * An iron portcullis: it hangs inside the arch above the doorway while open; when the seal closes it
 * drops (accelerating) and bounces once on the threshold; when it opens it winches back up.
 */
function buildGate(stage: Stage, P: Parent, sd: SealSolid, ironM: StandardMaterial): (t: number, shut: number, closed: boolean) => void {
  const { scene } = stage;
  const dw = COURT.doorWidth, dh = COURT.doorHeight;
  const parts: Mesh[] = [];
  const bars = 8;
  for (let k = 0; k < bars; k++) {
    const u = -dw / 2 + 0.15 + (k * (dw - 0.3)) / (bars - 1);
    const bar = MeshBuilder.CreateBox("bar", { width: 0.13, height: dh, depth: 0.13 }, scene);
    bar.position.set(u, dh / 2, 0);
    parts.push(bar);
    const spike = MeshBuilder.CreateCylinder("spike", { diameterTop: 0, diameterBottom: 0.2, height: 0.35, tessellation: 4 }, scene);
    spike.position.set(u, -0.12, 0);
    spike.rotation.x = Math.PI;
    parts.push(spike);
  }
  for (const y of [0.55, dh * 0.45, dh - 0.35]) {
    const rail = MeshBuilder.CreateBox("crossbar", { width: dw, height: 0.16, depth: 0.2 }, scene);
    rail.position.set(0, y, 0);
    parts.push(rail);
  }
  const gate = P(Mesh.MergeMeshes(parts, true, true)!);
  gate.name = "portcullis";
  gate.material = ironM;
  gate.rotation.y = sd.yaw;
  stage.outline(gate);
  let landed = -1;
  return (t, shut, closed) => {
    const hidden = shut <= 0 && !closed;
    gate.setEnabled(!hidden);
    if (hidden) {
      landed = -1;
      return;
    }
    // closing: a free fall (ease-in); opening: a steady winch (linear)
    let drop = closed ? shut * shut : shut;
    if (closed && shut >= 1) {
      if (landed < 0) landed = t;
      const k = t - landed;
      drop = 1 - Math.max(0, Math.sin(k * 18) * Math.exp(-k * 9) * 0.06);
    }
    gate.position.set(sd.x, sd.y0 + (1 - drop) * (dh + 0.2), sd.z);
  };
}

/**
 * A rubble plug: the arch's masonry falls into the doorway in layers (bottom first) when the seal
 * closes; when it opens the blocks burst out both ways and shrink away.
 */
function buildRubbleSeal(stage: Stage, P: Parent, sd: SealSolid, mat: StandardMaterial, rng: Rng, lift: number): (t: number, shut: number, closed: boolean) => void {
  const { scene } = stage;
  const dw = COURT.doorWidth, dh = COURT.doorHeight;
  const ax = Math.cos(sd.yaw), az = -Math.sin(sd.yaw);
  // the doorway's ground (the courtyard base sd.y0 is sunk under it)
  const g = Math.max(heightAt(sd.x, sd.z), heightAt(sd.x + sd.inX, sd.z + sd.inZ), heightAt(sd.x - sd.inX, sd.z - sd.inZ));
  // a solid core fills the doorway behind the blocks (no see-through gaps in the pile)
  const core = P(stoneBox("rubbleCore", dw + 0.1, dh * 0.9, COURT.thick * 0.9, scene));
  core.material = mat;
  core.rotation.y = sd.yaw;
  stage.outline(core);
  type Block = { m: Mesh; rx: number; ry: number; rz: number; delay: number; out: number; spin: number; s: number; lx: number; lz: number; ly: number; lyaw: number };
  const blocks: Block[] = [];
  const add = (u: number, v: number, y: number, w: number, h: number, delay: number): void => {
    const s = 0.85 + rng.next() * 0.45;
    const m = P(stoneBox("rubbleSeal", w * s, h, COURT.thick * (0.8 + rng.next() * 0.4), scene));
    m.material = mat;
    m.rotation.set((rng.next() - 0.5) * 0.35, sd.yaw + (rng.next() - 0.5) * 0.5, (rng.next() - 0.5) * 0.45);
    stage.outline(m);
    const out = rng.next() < 0.5 ? -1 : 1;
    // where it comes to rest when the pile is blasted clear: on the ground, out through the doorway
    const d = out * (2.4 + rng.next() * 2.4);
    const side = (rng.next() - 0.5) * (dw + 1.5);
    const lx = sd.x + ax * side + sd.inX * d, lz = sd.z + az * side + sd.inZ * d;
    blocks.push({
      m, rx: sd.x + ax * u + sd.inX * v, ry: g + y, rz: sd.z + az * u + sd.inZ * v, delay, out, spin: (rng.next() - 0.5) * 6, s,
      lx, lz, ly: heightAt(lx, lz) + h * 0.3, lyaw: rng.next() * 6.28,
    });
  };
  // the collapse: a heap, wide and spilling out both sides at the foot, narrowing to the arch
  const layers = [5, 4, 3, 3];
  const lh = dh / layers.length;
  layers.forEach((n, L) => {
    for (let k = 0; k < n; k++) {
      const u = -dw / 2 + (dw * (k + 0.5)) / n + (rng.next() - 0.5) * 0.3;
      add(u, (rng.next() - 0.5) * 0.4, L * lh + lh * 0.55, dw / n + 0.35, lh * 1.25, L * 0.14 + rng.next() * 0.08);
    }
  });
  for (const v of [-1, 1]) {
    for (let k = 0; k < 3; k++) add(-dw / 2 + (dw * (k + 0.5)) / 3, v * (COURT.thick / 2 + 0.45 + rng.next() * 0.4), 0.35, 1, 0.8, 0.05 + rng.next() * 0.1);
  }
  void lift;
  let everClosed = false;
  return (_t, shut, closed) => {
    if (closed) everClosed = true;
    const hidden = !everClosed;
    core.setEnabled(!hidden && (closed || shut > 0));
    // the core rises with the pile and crumbles down first when blasted
    const ck = closed ? sat((shut - 0.2) / 0.8) : sat((shut - 0.55) / 0.45);
    core.scaling.set(1, Math.max(0.001, ck), 1);
    core.position.set(sd.x, g - 0.05 + (dh * 0.9 * ck) / 2, sd.z);
    for (const b of blocks) {
      b.m.setEnabled(!hidden);
      if (hidden) continue;
      if (closed) {
        // falling out of the arch above into its place
        const k = sat((shut - b.delay) / (1 - b.delay));
        const fall = k * k;
        b.m.position.set(b.rx, b.ry + (1 - fall) * (dh + 1.5 - (b.ry - g)), b.rz);
        b.m.scaling.setAll(k > 0 ? 1 : 0.001);
        b.m.rotation.y = sd.yaw + b.spin * 0.05;
      } else {
        // blasted clear: each block flies out on an arc and comes to rest on the ground, where it stays (the
        // debris of the fight) until the doorway is sealed again
        const fly = Math.min(1, (1 - shut) / 0.3);
        const x = b.rx + (b.lx - b.rx) * fly, z = b.rz + (b.lz - b.rz) * fly;
        const y = b.ry + (b.ly - b.ry) * fly * fly + Math.sin(fly * Math.PI) * (1 + b.s * 0.4);
        b.m.position.set(x, y, z);
        b.m.scaling.setAll(1);
        b.m.rotation.y = sd.yaw + b.spin * 0.05 + (b.lyaw - sd.yaw) * fly;
      }
    }
  };
}

/**
 * A column: shaft, plinth, capital, all inside the collider's square box (what you see is solid, playtest 2): the
 * capital's top is the top he stands on and hangs from. Plinth and capital keep 1 cm in from the box's sides, which an
 * architrave's sides share.
 */
function buildPillar(stage: Stage, P: Parent, sd: Solid, mat: StandardMaterial, cap: StandardMaterial): void {
  const { scene } = stage;
  const h = sd.y1 - sd.y0, w = sd.hx * 2 - 0.02;
  const shaft = P(MeshBuilder.CreateCylinder("pillar", { diameterTop: sd.hx * 1.55, diameterBottom: sd.hx * 1.75, height: h - 0.1, tessellation: 12 }, scene));
  shaft.position.set(sd.x, sd.y0 + (h - 0.1) / 2, sd.z); // ends inside the capital: its top face is the capital's alone
  shaft.material = mat;
  stage.outline(shaft);
  stage.caster(shaft);
  shaft.receiveShadows = true;
  for (const [y, th] of [[sd.y0 + 0.2, 0.45], [sd.y1 - 0.14, 0.28]] as const) {
    const b = P(MeshBuilder.CreateBox("pillarCap", { width: w, height: th, depth: w }, scene));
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

/** A stylised low tree (fieldProps.ts TREE: the trunk is the collider's shape): a trunk with two limbs, and a crown of three faceted blobs. */
function treeMeshes(stage: Stage): [Mesh, Mesh] {
  const { scene } = stage;
  const trunk: Mesh[] = [];
  const T = TREE.trunk;
  const t = MeshBuilder.CreateCylinder("trunk", { diameterTop: T.rTop * 2, diameterBottom: T.rBottom * 2, height: T.height, tessellation: 6 }, scene);
  t.position.y = T.height / 2;
  trunk.push(t);
  for (const [a, y] of [[0.8, 2.3], [-2.2, 2.7]] as const) {
    const l = MeshBuilder.CreateCylinder("limb", { diameterTop: 0.08, diameterBottom: 0.16, height: 1.3, tessellation: 5 }, scene);
    l.position.set(Math.cos(a) * 0.35, y, Math.sin(a) * 0.35);
    l.rotation.set(Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8);
    trunk.push(l);
  }
  const crown: Mesh[] = [];
  for (const [x, y, z, r] of TREE.crowns) {
    const c = MeshBuilder.CreateIcoSphere("crown", { radius: r, subdivisions: 1, flat: true }, scene);
    c.position.set(x, y, z);
    c.scaling.y = TREE.squash;
    crown.push(c);
  }
  return [Mesh.MergeMeshes(trunk, true)!, Mesh.MergeMeshes(crown, true)!];
}

/**
 * Neon lamp posts (neon look) or fire braziers (eclipse): at spawn, the bridge, the tower foot and the
 * gates of the nearest courtyards: the field's own light pools.
 */
function buildLamps(stage: Stage, P: Parent, kind: "neon" | "braziers"): void {
  const { scene, look } = stage;
  const gates = FIELD_SEALS.filter((s) => s.sealKind === "gate");
  const gateSpot = (id: string): [number, number] => {
    const sd = gates.find((s) => ZONES[s.zone]!.id === id)!;
    const [x, z] = doorOutside(sd, 7);
    return [x + Math.cos(sd.yaw) * 2.6, z - Math.sin(sd.yaw) * 2.6];
  };
  const spots: [number, number][] = kind === "neon"
    ? [[-3, 15], [4.5, -33], [TOWER.x + 8, TOWER.z + 6], gateSpot("wellspring"), gateSpot("moonward")]
    : [[-3, 15], [-4.5, -33], [TOWER.x + 8, TOWER.z + 6], gateSpot("wellspring")];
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
    l.intensity = kind === "neon" ? 6 : 7;
    l.range = 18;
    l.parent = stage.root;
  });
}

/**
 * Neon look: glowing strips along every free-standing wall and courtyard wall under the coping (both
 * faces, magenta / cyan in turn, two merged meshes); the ruins read as lit shapes in the rain.
 */
function buildNeonStrips(stage: Stage, P: Parent): void {
  const mats = [stage.emissive("neonStripA", "#ff3d9a", 2.2), stage.emissive("neonStripB", "#4de8ff", 2.2)];
  const parts: Mesh[][] = [[], []];
  let i = 0;
  for (const sd of FIELD_SOLIDS) {
    if (sd.kind !== "wall" && sd.kind !== "tower" && sd.kind !== "shell" && sd.kind !== "court") continue;
    const y = sd.y1 - 0.34;
    for (const side of [-1, 1]) {
      const s = MeshBuilder.CreateBox("neonStrip", { width: Math.max(0.2, sd.hx * 2 - 0.3), height: 0.07, depth: 0.04 }, stage.scene);
      const off = side * (sd.hz + 0.03);
      s.position.set(sd.x + off * sd.s, y, sd.z + off * sd.c);
      s.rotation.y = sd.yaw;
      parts[i % 2]!.push(s);
    }
    i++;
  }
  parts.forEach((ps, k) => {
    const m = Mesh.MergeMeshes(ps, true, true);
    if (!m) return;
    P(m);
    m.material = mats[k]!;
  });
}
