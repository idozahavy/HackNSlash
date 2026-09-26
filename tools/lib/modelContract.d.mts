import type { Contract } from "../../src/view/models/modelCheck.mjs";

export type { CheckStats, Contract, ContractMaterial, ContractModel, ContractNode } from "../../src/view/models/modelCheck.mjs";
export { FRONT, checkModel, readGlbJson } from "../../src/view/models/modelCheck.mjs";
export const root: string;
export function loadContract(): Contract;
