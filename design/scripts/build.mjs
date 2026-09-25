// One command for the design system: node design/scripts/build.mjs
// 1. src/ui/tokens.css   (build-tokens-css.mjs)
// 2. design/style-guide.html (build-style-guide.mjs)
// 3. design/.lock        (sha256 of tokens.json + components.json; verify-design.mjs fails when stale)
// Deterministic: running it twice produces identical files.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DESIGN, readText, readJson, sha256 } from "./lib/tokens.mjs";
import { writeTokensCss } from "./build-tokens-css.mjs";
import { buildStyleGuide } from "./build-style-guide.mjs";

export function lockText() {
  const tokens = readText(resolve(DESIGN, "tokens.json")), comps = readText(resolve(DESIGN, "components.json"));
  const version = readJson(resolve(DESIGN, "tokens.json")).$extensions?.version || "0.0.0";
  return [
    "# design/.lock: written by node design/scripts/build.mjs. Read it before UI work; verify-design.mjs fails when it is stale.",
    `version ${version}`,
    `tokens.json sha256 ${sha256(tokens)}`,
    `components.json sha256 ${sha256(comps)}`,
    `combined sha256 ${sha256(tokens + "\n" + comps)}`,
    ""
  ].join("\n");
}

const css = writeTokensCss();
const guide = buildStyleGuide();
writeFileSync(resolve(DESIGN, ".lock"), lockText());
console.log(`built ${css.file} (${css.bytes} B)\nbuilt ${guide.file} (${guide.bytes} B)\nwrote ${resolve(DESIGN, ".lock")}`);
