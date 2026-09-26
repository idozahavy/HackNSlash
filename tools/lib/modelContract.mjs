/**
 * Node side of the drop-in model contract (design/models/contract.json): where the repo is and how to read
 * the contract from disk. The checker itself (checkModel, readGlbJson, FRONT) is browser-safe and lives with
 * the game's model loader in src/view/models/modelCheck.mjs, so `npm run model-check` and the game refuse
 * exactly the same files.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export { FRONT, checkModel, readGlbJson } from "../../src/view/models/modelCheck.mjs";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function loadContract() {
  return JSON.parse(readFileSync(path.join(root, "design", "models", "contract.json"), "utf8"));
}
