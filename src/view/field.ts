import { Mesh, MeshBuilder, PointLight, Vector3 } from "@babylonjs/core";
import { Rng } from "../core/rng";
import { buildTerrainMesh } from "../sim/fieldColliders";
import { heightAt, PILLARS, RUIN_WALLS, STAIRS, TOWER, ZONES } from "../sim/terrain";
import type { World } from "../sim/world";
import { buildSky, buildWeather } from "./environment";
import type { LookName } from "./looks";
import { hex, hex4, type Stage } from "./stage";

/** Ground tones per look: the Twilight presets have no grass/dirt/river fields of their own, so the
 *  field owns a small palette tuned to sit next to each look's sky, fog and accent colour. */
const GROUND: Record<LookName, { grass: string; dirt: string; river: string }> = {
  plaza: { grass: "#6a8850", dirt: "#977450", river: "#4a5f82" },
  neon: { grass: "#384a4e", dirt: "#463c4c", river: "#2e4256" },
  golden: { grass: "#a8b066", dirt: "#cc9f66", river: "#8bb0c8" },
  eclipse: { grass: "#6a3a48", dirt: "#7a4a3e", river: "#4a2c48" },
};

function mix(a: string, b: string, k: number): [number, number, number, number] {
  const ca = hex4(a), cb = hex4(b);
  return [ca.r + (cb.r - ca.r) * k, ca.g + (cb.g - ca.g) * k, ca.b + (cb.b - ca.b) * k, 1];
}

/** Slope (rise per metre) from a central difference of the terrain height function. */
function slopeAt(x: number, z: number): number {
  const e = 0.6;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

/**
 * The field scene (round 9 phase 10): rolling terrain with a grass/dirt/riverbed vertex-colour blend,
 * ruined walls, a colonnade, a collapsed stair, one climbable tower, and the encounter zone sigils.
 * Pure visuals; collision lives in sim/fieldColliders.ts, built from the same terrain.ts data (and the
 * same buildTerrainMesh grid), so nothing here can float or clip through what the hero actually walks on.
 * Returns a per-frame ambient updater (zone ring pulse, barrier spin), like view/arena.ts.
 */
export function buildField(stage: Stage, world: World): (t: number) => void {
  const { scene, look } = stage;
  const root = stage.root;
  const P = <T extends Mesh>(m: T): T => { m.parent = root; m.isPickable = false; return m; };
  const ambient: Array<(t: number) => void> = [];
  const g = GROUND[stage.lookName];
  const rng = new Rng(7);

  buildSky(stage);
  if (look.weather !== "none") buildWeather(stage, look.weather, { x: 0, z: 12 });

  // terrain: grass on the flats, dirt on steep ground, a cool tint down in the riverbed
  const ground = P(buildTerrainMesh(scene, "fieldGroundVisual", (x, z) => {
    const h = heightAt(x, z);
    const steep = Math.min(1, slopeAt(x, z) / 1.1);
    const wet = h < -0.6 ? Math.min(1, (-0.6 - h) / 1.6) : 0;
    const base = mix(g.grass, g.dirt, steep);
    if (wet <= 0) return base;
    const river = mix(g.dirt, g.river, wet); // reuse mix's lerp math against the river tone
    return [base[0] + (river[0] - base[0]) * wet, base[1] + (river[1] - base[1]) * wet, base[2] + (river[2] - base[2]) * wet, 1];
  }));
  const groundM = stage.mat("fieldGroundM", "#ffffff", { spec: 0.04, power: 20, rim: false });
  ground.material = groundM;
  ground.receiveShadows = true;
  stage.noGlow(ground);

  // ruined walls (some low: wall-jump / ledge-grab height; some tall: sightline breaks)
  const wallMats = look.walls.map((c, i) => stage.mat(`fieldWall${i}`, c, { spec: look.specular }));
  RUIN_WALLS.forEach((w, i) => {
    const baseY = heightAt(w.x, w.z);
    const mat = wallMats[i % wallMats.length]!;
    const box = P(MeshBuilder.CreateBox("ruinWall", { width: w.length, height: w.height, depth: w.thick }, scene));
    box.position.set(w.x, baseY + w.height / 2, w.z);
    box.rotation.y = w.yaw;
    box.material = mat;
    stage.outline(box);
    if (w.height > 3.5) stage.caster(box);
    // a broken top on one side (a chipped corner block) so the silhouette reads as a ruin, not a fresh wall
    for (const side of [-1, 1]) {
      if (rng.next() > 0.55) continue;
      const chip = P(MeshBuilder.CreateBox("wallChip", { width: w.length * 0.22, height: w.height * 0.28, depth: w.thick * 1.05 }, scene));
      chip.position.set(w.x + Math.sin(w.yaw) * (side * w.length * 0.32), baseY + w.height + w.height * 0.14, w.z + Math.cos(w.yaw) * (side * w.length * 0.32));
      chip.rotation.y = w.yaw + side * 0.2;
      chip.material = mat;
      stage.outline(chip);
    }
  });

  // colonnade
  const pillarM = stage.mat("fieldPillarM", look.walls[2] ?? look.walls[0]!, { spec: look.specular });
  for (const p of PILLARS) {
    const baseY = heightAt(p.x, p.z);
    const col = P(MeshBuilder.CreateCylinder("pillar", { diameter: p.radius * 2, height: p.height, tessellation: 10 }, scene));
    col.position.set(p.x, baseY + p.height / 2, p.z);
    col.material = pillarM;
    stage.outline(col);
    const cap = P(MeshBuilder.CreateBox("pillarCap", { width: p.radius * 2.6, height: 0.3, depth: p.radius * 2.6 }, scene));
    cap.position.set(p.x, baseY + p.height + 0.15, p.z);
    cap.material = pillarM;
    stage.outline(cap);
  }

  // collapsed stair up to the rampart's wall walk
  const stairM = stage.mat("fieldStairM", look.walls[1] ?? look.walls[0]!, { spec: look.specular });
  for (const s of STAIRS) {
    const baseY = heightAt(s.x, s.z);
    const step = P(MeshBuilder.CreateBox("stair", { width: s.width, height: s.height, depth: s.depth }, scene));
    step.position.set(s.x, baseY + s.height / 2, s.z);
    step.rotation.y = s.yaw;
    step.material = stairM;
    stage.outline(step);
  }
  // the wall walk platform on the rampart wall (x -18, z 22 in RUIN_WALLS) the stair leads to
  const rampart = RUIN_WALLS.find((w) => Math.abs(w.x + 18) < 0.1 && Math.abs(w.z - 22) < 0.1) ?? RUIN_WALLS[RUIN_WALLS.length - 3]!;
  const walkY = heightAt(rampart.x, rampart.z) + rampart.height;
  const walk = P(MeshBuilder.CreateBox("wallWalk", { width: rampart.length, height: 0.3, depth: 1.2 }, scene));
  walk.position.set(rampart.x, walkY + 0.15, rampart.z + 0.9);
  walk.material = stairM;
  stage.outline(walk);

  // the ruined tower (~18 m): a solid shaft plus its ledge collars
  const towerM = stage.mat("fieldTowerM", look.walls[4] ?? look.walls[0]!, { spec: look.specular });
  const towerBaseY = heightAt(TOWER.x, TOWER.z);
  const shaft = P(MeshBuilder.CreateBox("tower", { width: TOWER.half * 2, height: TOWER.height, depth: TOWER.half * 2 }, scene));
  shaft.position.set(TOWER.x, towerBaseY + TOWER.height / 2, TOWER.z);
  shaft.material = towerM;
  stage.outline(shaft);
  stage.caster(shaft);
  for (let y = TOWER.ledgeFirst; y < TOWER.height; y += TOWER.ledgeEvery) {
    const outer = TOWER.half * 2 + TOWER.ledgeOut * 2;
    const collar = P(MeshBuilder.CreateBox("towerLedge", { width: outer, height: TOWER.ledgeThick, depth: outer }, scene));
    collar.position.set(TOWER.x, towerBaseY + y, TOWER.z);
    collar.material = towerM;
    stage.outline(collar);
  }
  const top = P(MeshBuilder.CreateBox("towerTop", { width: TOWER.half * 2 + 0.6, height: 0.4, depth: TOWER.half * 2 + 0.6 }, scene));
  top.position.set(TOWER.x, towerBaseY + TOWER.height, TOWER.z);
  top.material = towerM;
  stage.outline(top);
  const beacon = new PointLight("towerBeacon", new Vector3(TOWER.x, towerBaseY + TOWER.height + 1.4, TOWER.z), scene);
  beacon.diffuse = hex(look.accent);
  beacon.intensity = 10;
  beacon.range = 16;
  beacon.parent = root;

  // encounter zone sigils: a glowing ring on the ground and a few standing stones at every zone, plus a
  // barrier shell shown only while its wave is active (World.zones drives the state; read live below)
  const idleM = stage.emissive("zoneIdleM", look.accent, 0.5);
  const activeM = stage.emissive("zoneActiveM", look.accent, 1.6);
  const clearedM = stage.emissive("zoneClearedM", "#9fb0a8", 0.35);
  const barrierM = stage.emissive("zoneBarrierM", look.accent, 1.1);
  barrierM.alpha = 0.22;
  const stoneM = stage.mat("zoneStoneM", look.walls[3] ?? look.walls[0]!, { spec: look.specular });
  const zoneRings: Mesh[] = [];
  const zoneBarriers: Mesh[] = [];
  for (const z of ZONES) {
    const y = heightAt(z.x, z.z);
    const ring = P(MeshBuilder.CreateTorus(`zoneRing_${z.id}`, { diameter: z.radius * 2, thickness: 0.12, tessellation: 48 }, scene));
    ring.position.set(z.x, y + 0.04, z.z);
    ring.material = idleM;
    zoneRings.push(ring);
    const barrier = P(MeshBuilder.CreateCylinder(`zoneBarrier_${z.id}`, { diameter: z.radius * 2, height: 4.4, tessellation: 32 }, scene));
    barrier.position.set(z.x, y + 2.2, z.z);
    barrier.material = barrierM;
    barrier.setEnabled(false);
    zoneBarriers.push(barrier);
    const stones = 5;
    for (let i = 0; i < stones; i++) {
      const a = (i / stones) * Math.PI * 2;
      const sx = z.x + Math.sin(a) * (z.radius + 0.6), sz = z.z + Math.cos(a) * (z.radius + 0.6);
      const sy = heightAt(sx, sz);
      const stone = P(MeshBuilder.CreateBox(`zoneStone_${z.id}_${i}`, { width: 0.5, height: 1.6, depth: 0.4 }, scene));
      stone.position.set(sx, sy + 0.8, sz);
      stone.rotation.y = a + 0.3;
      stone.material = stoneM;
      stage.outline(stone);
    }
  }

  if (!look.neonLights.length) {
    const pl = new PointLight("fieldL", new Vector3(0, 6, 14), scene);
    pl.diffuse = hex(look.accent);
    pl.specular = hex("#000000");
    pl.intensity = look.plazaLight * 0.7;
    pl.range = 22;
    pl.parent = root;
  }

  ambient.push((t) => {
    const snap = world.zones.snapshot();
    for (let i = 0; i < snap.length; i++) {
      const z = snap[i]!, ring = zoneRings[i]!, barrier = zoneBarriers[i]!;
      ring.rotation.y = t * (z.state === "active" ? 0.6 : 0.15);
      ring.material = z.state === "active" ? activeM : z.state === "cleared" ? clearedM : idleM;
      ring.scaling.setAll(z.state === "active" ? 0.75 + Math.sin(t * 4) * 0.25 : 1);
      barrier.setEnabled(z.state === "active");
      barrier.rotation.y = t * 0.4;
    }
  });
  return (t) => { for (const f of ambient) f(t); };
}
