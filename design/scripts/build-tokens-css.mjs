// Generates src/ui/tokens.css (CSS custom properties) from design/tokens.json.
// Usage: node design/scripts/build-tokens-css.mjs   (also run by node design/scripts/build.mjs)
// The accent set follows [data-area="plaza|neon|golden|eclipse"] on the root element; every token
// that depends on it is re-declared per area, so nested [data-area] wrappers work too.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DESIGN, REPO, DEFAULT_AREA, readJson, flatten, tokenDecls, areaDependent } from "./lib/tokens.mjs";

export const TOKENS_CSS = resolve(REPO, "src/ui/tokens.css");

export function buildTokensCss(tree = readJson(resolve(DESIGN, "tokens.json"))) {
  const map = flatten(tree);
  const areas = tree.$extensions?.areas || [DEFAULT_AREA];
  const version = tree.$extensions?.version || "0.0.0";
  const lines = [
    `/* GENERATED from design/tokens.json (Twilight Stack ${version}) by design/scripts/build-tokens-css.mjs.`,
    "   Do not edit by hand: change design/tokens.json and run node design/scripts/build.mjs.",
    "   Switch the area accent with data-area=\"plaza|neon|golden|eclipse\" on <html>. */",
    ":root {",
    "  color-scheme: dark;"
  ];
  let group = "";
  for (const t of map.values()) {
    const g = t.path.split(".")[0];
    if (g !== group) { lines.push(`  /* ${g} */`); group = g; }
    for (const [n, v] of tokenDecls(map, t)) lines.push(`  ${n}: ${v};`);
  }
  lines.push("}");
  const dependents = [...map.values()].filter(t => !t.path.startsWith("color.area.") && areaDependent(map, t.path));
  for (const area of areas) {
    lines.push(`[data-area="${area}"] {`);
    for (const t of dependents) for (const [n, v] of tokenDecls(map, t, area)) lines.push(`  ${n}: ${v};`);
    lines.push("}");
  }
  return lines.join("\n") + "\n";
}

export function writeTokensCss() {
  const css = buildTokensCss();
  mkdirSync(dirname(TOKENS_CSS), { recursive: true });
  writeFileSync(TOKENS_CSS, css);
  return { file: TOKENS_CSS, bytes: css.length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = writeTokensCss();
  console.log(`tokens.css: ${r.bytes} bytes -> ${r.file}`);
}
