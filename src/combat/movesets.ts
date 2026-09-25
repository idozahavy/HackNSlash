import { Moveset } from "./combo";
import { BLADE_COMBOS, BLADE_MOVES, BLADE_PROJECTILES, COMBO_TIMING } from "./moves/blade";

/** The blade: the sandbox's only weapon so far (gauntlets and guns arrive in phase 4). */
export const BLADE = new Moveset(BLADE_MOVES, BLADE_COMBOS, BLADE_PROJECTILES, COMBO_TIMING);
