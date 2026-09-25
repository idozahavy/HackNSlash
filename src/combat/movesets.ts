import { Moveset } from "./combo";
import { BLADE_COMBOS, BLADE_MOVES, BLADE_PROJECTILES, COMBO_TIMING } from "./moves/blade";
import { GAUNTLET_COMBOS, GAUNTLET_MOVES, GAUNTLET_PROJECTILES, GAUNTLET_TIMING } from "./moves/gauntlets";

/** Melee weapons (swap with Q / R). Twin pistols live on Shoot beside them (combat/guns.ts). */
export const BLADE = new Moveset(BLADE_MOVES, BLADE_COMBOS, BLADE_PROJECTILES, COMBO_TIMING);
export const GAUNTLETS = new Moveset(GAUNTLET_MOVES, GAUNTLET_COMBOS, GAUNTLET_PROJECTILES, GAUNTLET_TIMING);
/** Swap order. */
export const MELEE = [BLADE, GAUNTLETS] as const;
