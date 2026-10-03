import { Matrix, UniversalCamera, Vector3 } from "@babylonjs/core";
import { InputHub } from "../../src/input/inputHub";
import { parseScript, ScriptInput } from "../../src/input/scriptInput";
import { centerOf } from "../../src/sim/actors";
import { FieldGround, type Ground } from "../../src/sim/ground";
import { MOBILITY, MOVE } from "../../src/sim/player";
import type { SceneKind, World } from "../../src/sim/world";
import { CameraRig, sceneTrees, usesObstructionRay } from "../../src/view/cameraRig";
import { headlessWorld } from "./headlessWorld";

/** The capture size the screen fractions refer to (screens are judged at 1280x720). */
export const SCREEN_W = 1280;
export const SCREEN_H = 720;
const CHEST = 1.5;

export interface CameraProbe {
  scene: SceneKind;
  /** Hero feet (x, z) and facing. */
  at: readonly [number, number];
  heroYaw: number;
  camYaw: number;
  pitch?: number;
  script: unknown[];
  frames: number;
  /** Speed the run should reach (m/s): a plain run sets the run speed, a Quick Run (`rush`) the rush factor. */
  speed?: number;
  rush?: boolean;
  /** Obstruction ray on / off (default: where the view turns it on). */
  ray?: boolean;
  /** Enemy AI (default off: they stand still). */
  ai?: boolean;
  /** Called once after the hero is placed (spawn enemies, ...). */
  setup?: (w: World) => void;
  /**
   * Display refresh rate: the rig updates this often between the fixed 60 Hz sim steps with the hero
   * interpolated, as the game loop renders. Default: one update right after each step, at the hero's position.
   */
  hz?: number;
  /** Mouse / stick look per rig update (rad), from the update index and its dt. */
  look?: (update: number, dt: number) => { dx: number; dy: number };
}

export interface CameraRow {
  /** Where the hero was drawn (feet), the camera, and the elevation the camera looks along (rad, - = down). */
  hero: { x: number; y: number; z: number };
  cam: { x: number; y: number; z: number };
  viewElev: number;
  /** Hero ground speed (m/s). */
  speed: number;
  /** Camera to the hero's chest (m). */
  chest: number;
  /** The hero's offset from the camera across the view (m, + = right of it). */
  side: number;
  /** Hero height on screen (px at 720) and his feet's height on screen (0 = top, 1 = bottom). */
  heroPx: number;
  footY: number;
  /**
   * How big he looks (px): the square root of width x height on screen of a 0.6 x 0.6 x 1.8 m box around him
   * (square to the view). Unlike heroPx it counts his depth, which a camera looking down sees.
   */
  heroBox: number;
  /** The hero's chest across the screen (0 = left edge, 0.5 = centre). */
  chestX: number;
  /** The lock target's centre across and down the screen; null without a lock. */
  lockX: number | null;
  lockY: number | null;
  /** Camera height above the hero's feet (m) and its elevation seen from his chest (rad, 0 = level). */
  camUp: number;
  elev: number;
  /** The camera (or a point 0.1 m from it) is inside a solid or under the terrain (the scene's floor API). */
  inSolid: boolean;
  /** The camera is over a wall-like solid (a wall, courtyard wall, lintel, closed seal, pillar, pier, cliff): above its top, inside its footprint. */
  overWall: boolean;
  /** The rig's yaw (rad) after this update. */
  yaw: number;
}

const NEAR = [[0, 0, 0], [0.1, 0, 0], [-0.1, 0, 0], [0, 0.1, 0], [0, -0.1, 0], [0, 0, 0.1], [0, 0, -0.1]] as const;
const BOX = [-1, 1].flatMap((u) => [-1, 1].flatMap((v) => [0, 1.8].map((y) => [u, v, y] as const)));
const WALL_KINDS = new Set(["wall", "court", "lintel", "seal", "pillar", "pier", "cliff", "beam", "tower"]);

function overWall(g: Ground, x: number, y: number, z: number): boolean {
  if (!(g instanceof FieldGround)) return false;
  for (const sd of g.near(x, z)) {
    if (!WALL_KINDS.has(sd.kind) || !g.on(sd) || y < sd.y1) continue;
    const dx = x - sd.x, dz = z - sd.z;
    if (Math.abs(dx * sd.c - dz * sd.s) <= sd.hx && Math.abs(dx * sd.s + dz * sd.c) <= sd.hz) return true;
  }
  return false;
}

const view = new Matrix(), proj = new Matrix(), vp = new Matrix(), scratch = new Vector3();
/** Screen fractions of a world point as the 1280x720 game camera shows it. */
function screen(cam: UniversalCamera, x: number, y: number, z: number): { sx: number; sy: number } {
  view.copyFrom(cam.getViewMatrix(true));
  Matrix.PerspectiveFovLHToRef(cam.fov, SCREEN_W / SCREEN_H, cam.minZ, cam.maxZ, proj);
  view.multiplyToRef(proj, vp);
  Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, vp, scratch);
  return { sx: (scratch.x + 1) / 2, sy: (1 - scratch.y) / 2 };
}

/**
 * The third-person camera driven headless next to the real World (Havok on a NullEngine) the way the view
 * drives it: sample the input with the camera's yaw, step the sim, update the rig with the hero and the lock
 * target's centre; the obstruction ray is on where the view turns it on. One row per rig update (per sim
 * frame, or per display frame with `hz`). MOVE.runSpeed / MOBILITY.rushRun are restored afterwards.
 */
export async function probeCamera(p: CameraProbe): Promise<CameraRow[]> {
  const h = await headlessWorld(1, p.scene);
  const w = h.world;
  const run = MOVE.runSpeed, rush = MOBILITY.rushRun;
  try {
    if (p.speed !== undefined) {
      if (p.rush) MOBILITY.rushRun = p.speed / MOVE.runSpeed;
      else MOVE.runSpeed = p.speed;
    }
    w.setAi(p.ai ?? false);
    w.player.place(new Vector3(p.at[0], w.groundY(p.at[0], p.at[1]), p.at[1]), p.heroYaw);
    const cam = new UniversalCamera("probeCam", new Vector3(0, 3, -10), w.scene);
    cam.fov = 0.9; // as the stage sets it
    cam.minZ = 0.1;
    cam.maxZ = 700;
    p.setup?.(w);
    const rig = new CameraRig(cam, { shake: 0 }, (p.ray ?? usesObstructionRay(w.sceneKind)) ? w.scene : null, w.ground, sceneTrees(w.sceneKind));
    rig.yaw = p.camYaw;
    rig.pitch = p.pitch ?? 0.3;
    rig.cut();
    const hub = new InputHub([]);
    hub.setScript(new ScriptInput(parseScript(p.script)));
    const hero = new Vector3();
    const rows: CameraRow[] = [];
    const renders = p.hz ? Math.round((p.frames * p.hz) / 60) : p.frames;
    let acc = 0, lastGt = w.frame + (p.hz ? 0 : 1);
    for (let f = 0; f < renders; f++) {
      // game time of this render = sim frame + interpolation alpha (View.render)
      let alpha = 1;
      if (p.hz) {
        acc += 1 / p.hz;
        for (; acc >= 1 / 60 - 1e-9; acc -= 1 / 60) w.step(hub.sample(rig.yaw), 1 / 60);
        alpha = Math.max(0, acc * 60);
      } else {
        w.step(hub.sample(rig.yaw), 1 / 60);
      }
      const gt = w.frame + alpha;
      Vector3.LerpToRef(w.player.prevPos, w.player.pos, alpha, hero);
      const lock = w.lock.target ? centerOf(w.lock.target) : null;
      const dtv = (gt - lastGt) / 60;
      rig.update(dtv, gt / 60, p.look ? p.look(f, dtv) : { dx: 0, dy: 0 }, hero, lock);
      lastGt = gt;
      const c = cam.position;
      const foot = screen(cam, hero.x, hero.y, hero.z), head = screen(cam, hero.x, hero.y + 1.8, hero.z);
      const lk = lock ? screen(cam, lock.x, lock.y, lock.z) : null;
      const rx = Math.cos(rig.yaw) * 0.3, rz = -Math.sin(rig.yaw) * 0.3, fx = Math.sin(rig.yaw) * 0.3, fz = Math.cos(rig.yaw) * 0.3;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [u, v, y] of BOX) {
        const q = screen(cam, hero.x + u * rx + v * fx, hero.y + y, hero.z + u * rz + v * fz);
        x0 = Math.min(x0, q.sx); x1 = Math.max(x1, q.sx); y0 = Math.min(y0, q.sy); y1 = Math.max(y1, q.sy);
      }
      rows.push({
        heroBox: Math.sqrt((x1 - x0) * SCREEN_W * (y1 - y0) * SCREEN_H),
        lockY: lk ? lk.sy : null,
        camUp: c.y - hero.y,
        elev: Math.atan2(c.y - hero.y - CHEST, Math.hypot(c.x - hero.x, c.z - hero.z)),
        inSolid: NEAR.some(([x, y, z]) => w.ground.blocked(c.x + x, c.y + y, c.z + z)),
        overWall: overWall(w.ground, c.x, c.y, c.z),
        hero: { x: hero.x, y: hero.y, z: hero.z },
        cam: { x: c.x, y: c.y, z: c.z },
        viewElev: Math.asin(Math.max(-1, Math.min(1, cam.getViewMatrix(true).m[6]!))),
        speed: Math.hypot(w.player.vel.x, w.player.vel.z),
        chest: Math.hypot(c.x - hero.x, c.y - hero.y - CHEST, c.z - hero.z),
        side: (hero.x - c.x) * Math.cos(rig.yaw) - (hero.z - c.z) * Math.sin(rig.yaw),
        heroPx: Math.abs(foot.sy - head.sy) * SCREEN_H,
        footY: foot.sy,
        chestX: screen(cam, hero.x, hero.y + CHEST, hero.z).sx,
        lockX: lk ? lk.sx : null,
        yaw: rig.yaw,
      });
    }
    return rows;
  } finally {
    MOVE.runSpeed = run;
    MOBILITY.rushRun = rush;
    h.dispose();
  }
}
