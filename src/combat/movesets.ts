import { Moveset } from "./combo";
import { BLADE_COMBOS, BLADE_MOVES, BLADE_PROJECTILES, COMBO_TIMING } from "./moves/blade";
import { GAUNTLET_COMBOS, GAUNTLET_MOVES, GAUNTLET_PROJECTILES, GAUNTLET_TIMING } from "./moves/gauntlets";

/** Melee weapons (swap with Q / R). Twin pistols live on Shoot beside them (combat/guns.ts). */
export const BLADE = new Moveset(BLADE_MOVES, BLADE_COMBOS, BLADE_PROJECTILES, COMBO_TIMING, {
  ground: ["blade.s1", "blade.s2", "blade.s3", "blade.s4"],
  air: ["blade.a1", "blade.a2", "blade.a3"],
  heavy: ["blade.h1", "blade.h2", "blade.h3"],
});
export const GAUNTLETS = new Moveset(GAUNTLET_MOVES, GAUNTLET_COMBOS, GAUNTLET_PROJECTILES, GAUNTLET_TIMING, {
  ground: ["gauntlets.j1", "gauntlets.j2", "gauntlets.j3", "gauntlets.j4", "gauntlets.j5", "gauntlets.j6"],
  air: ["gauntlets.a1", "gauntlets.a2", "gauntlets.a3", "gauntlets.a4"],
  heavy: ["gauntlets.h1", "gauntlets.h2", "gauntlets.h3"],
});
/** Swap order. */
export const MELEE = [BLADE, GAUNTLETS] as const;
