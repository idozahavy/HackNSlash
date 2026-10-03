import { Vector3 } from "@babylonjs/core";
import { PLAYER_ID } from "../../src/combat/types";
import { emptyFrame } from "../../src/input/actions";
import { headlessWorld } from "./headlessWorld";

/**
 * Perfect-dodge windows on the arena floor (the hero at (0, -8) facing +z, nothing else around):
 * - claw: an imp 1.5 m ahead; how many frames before its claw lands the roll may start and still be a perfect dodge
 *   (the largest lead that is one; leads 1..15 tried);
 * - bullet: a gunner 8 m ahead; how far the bullet may still be when the roll starts (the largest of 0.25 m steps).
 * `side` rolls to the right (+x), `away` straight back (-z).
 */
export type DodgeDir = "side" | "away";

const stick = (dir: DodgeDir) => (dir === "side" ? { x: 1, y: 0 } : { x: 0, y: -1 });

async function arena() {
  const h = await headlessWorld(1);
  for (const t of h.world.targets) t.kill(1e9);
  h.world.player.place(new Vector3(0, 0, -8), 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/** The frame the imp's claw first lands on a hero who stands still (the reference for the leads). */
async function clawFrame(): Promise<number> {
  const h = await arena();
  h.world.spawn("imp", 1, { x: 0, z: -6.5 });
  for (let i = 0; i < 240; i++) {
    h.world.step(emptyFrame(0), 1 / 60);
    if (h.world.drainEvents().some((e) => e.type === "hit" && e.target === PLAYER_ID)) {
      h.dispose();
      return i;
    }
  }
  h.dispose();
  throw new Error("the imp never hit");
}

async function clawPerfect(rollAt: number, dir: DodgeDir): Promise<boolean> {
  const h = await arena();
  h.world.spawn("imp", 1, { x: 0, z: -6.5 });
  const s = stick(dir);
  let perfect = false;
  for (let i = 0; i < rollAt + 30; i++) {
    const inp = emptyFrame(0);
    if (i === rollAt) inp.pressed.rush = inp.held.rush = true;
    if (i >= rollAt) { inp.moveX = s.x; inp.moveY = s.y; }
    h.world.step(inp, 1 / 60);
    if (h.world.drainEvents().some((e) => e.type === "perfectDodge")) perfect = true;
  }
  h.dispose();
  return perfect;
}

/** Largest lead (frames before the claw lands) that is still a perfect dodge; 0 = none. */
export async function clawWindow(dir: DodgeDir): Promise<number> {
  const at = await clawFrame();
  let best = 0;
  for (let lead = 1; lead <= 15; lead++) if (await clawPerfect(at - lead, dir)) best = lead;
  return best;
}

async function bulletPerfect(within: number, dir: DodgeDir): Promise<boolean> {
  const h = await arena();
  h.world.spawn("gunner", 1, { x: 0, z: 0 });
  const s = stick(dir);
  let rolled = -1, perfect = false;
  for (let i = 0; i < 400 && (rolled < 0 || i < rolled + 30); i++) {
    const inp = emptyFrame(0);
    const p = h.world.player.pos;
    if (rolled < 0 && h.world.projectiles.some((x) => x.kind === "bullet" && Math.hypot(x.pos.x - p.x, x.pos.z - p.z) < within)) {
      rolled = i;
      inp.pressed.rush = inp.held.rush = true;
    }
    if (rolled >= 0) { inp.moveX = s.x; inp.moveY = s.y; }
    h.world.step(inp, 1 / 60);
    if (h.world.drainEvents().some((e) => e.type === "perfectDodge")) perfect = true;
  }
  h.dispose();
  return rolled >= 0 && perfect;
}

/** Largest bullet distance (0.25 m steps up to 5 m) at the roll's start that is still a perfect dodge; 0 = none. */
export async function bulletWindow(dir: DodgeDir): Promise<number> {
  let best = 0;
  for (let d = 0.25; d <= 5; d += 0.25) if (await bulletPerfect(d, dir)) best = d;
  return best;
}
