#!/usr/bin/env node
/**
 * Builds design/concepts/hero.html: the hero concept sheet (hand-authored inline SVG).
 *
 *   node design/concepts/hero/build.mjs && node tools/concept-capture.mjs --page hero
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { filters, contourFilter } from "./ink.mjs";
import { heroFront } from "./front.mjs";
import { lab } from "./lab.mjs";
import { headFront } from "./headFront.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "..", "hero.html");

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hero Concept</title>
<style>
body { margin: 0; background: #1a1424; color: #eee; font-family: system-ui, sans-serif; }
svg { display: block; width: 100%; height: auto; background: #6b4a78; }
</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${filters()}${contourFilter("ct", 2.4)}</defs></svg>
<section id="wip"><svg viewBox="-220 -100 440 1120" style="max-width:700px"><g filter="url(#ct)">${heroFront()}</g></svg></section>
</body>
</html>
`;
writeFileSync(out, html);
console.log(`hero.html ${(html.length / 1024).toFixed(1)} KB`);
