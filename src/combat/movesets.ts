import { Moveset } from "./combo";
import { BLADE_COMBOS, BLADE_MOVES, BLADE_PROJECTILES, COMBO_TIMING } from "./moves/blade";
import { GAUNTLET_COMBOS, GAUNTLET_MOVES, GAUNTLET_PROJECTILES, GAUNTLET_TIMING } from "./moves/gauntlets";
import { WHIP_COMBOS, WHIP_MOVES, WHIP_PROJECTILES, WHIP_TIMING } from "./moves/whip";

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
export const WHIP = new Moveset(WHIP_MOVES, WHIP_COMBOS, WHIP_PROJECTILES, WHIP_TIMING, {
  ground: ["whip.l1", "whip.l2", "whip.l3", "whip.l4", "whip.l5"],
  air: ["whip.a1", "whip.a2", "whip.a3"],
});
/** Swap order. */
export const MELEE = [BLADE, GAUNTLETS, WHIP] as const;
