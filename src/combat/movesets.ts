import { Moveset } from "./combo";
import { BLADE_COMBOS, BLADE_MOVES, BLADE_PROJECTILES, COMBO_TIMING } from "./moves/blade";
import { GAUNTLET_COMBOS, GAUNTLET_MOVES, GAUNTLET_PROJECTILES, GAUNTLET_TIMING } from "./moves/gauntlets";
import { SCYTHE_COMBOS, SCYTHE_MOVES, SCYTHE_PROJECTILES, SCYTHE_TIMING } from "./moves/scythe";

/** Melee weapons (swap with Q / R). Twin pistols live on Shoot beside them (combat/guns.ts). */
export const BLADE = new Moveset(BLADE_MOVES, BLADE_COMBOS, BLADE_PROJECTILES, COMBO_TIMING, {
  ground: ["blade.s1", "blade.s2", "blade.s3", "blade.s4"],
  air: ["blade.a1", "blade.a2", "blade.a3"],
});
export const GAUNTLETS = new Moveset(GAUNTLET_MOVES, GAUNTLET_COMBOS, GAUNTLET_PROJECTILES, GAUNTLET_TIMING, {
  ground: ["gauntlets.j1", "gauntlets.j2", "gauntlets.j3", "gauntlets.j4", "gauntlets.j5", "gauntlets.j6"],
  air: ["gauntlets.a1", "gauntlets.a2", "gauntlets.a3", "gauntlets.a4"],
});
/** Scythe (round 9): wide arcs, hook-and-drag, full-circle reaps, an orbiting throw. */
export const SCYTHE = new Moveset(SCYTHE_MOVES, SCYTHE_COMBOS, SCYTHE_PROJECTILES, SCYTHE_TIMING, {
  ground: ["scythe.s1", "scythe.s2", "scythe.s3", "scythe.s4"],
  air: ["scythe.a1", "scythe.a2", "scythe.a3"],
});
/** Swap order. */
export const MELEE = [BLADE, GAUNTLETS, SCYTHE] as const;
