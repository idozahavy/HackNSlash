#!/usr/bin/env node
/**
 * Builds design/concepts/art-directions.html: four 2D SVG art-direction sheets for the same cast.
 * The figures are hand-drawn paths in src/<style>.mjs; this file lays out the page.
 *
 *   node design/concepts/build.mjs && node tools/concept-capture.mjs
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as kh from "./src/kh.mjs";
import * as dmc from "./src/dmc.mjs";
import * as lowpoly from "./src/lowpoly.mjs";
import * as toy from "./src/toy.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// Relative in-game sizes (hero 1.8 m, imp ~1.0 m hunched, shield brute ~2.5 m) at hero = 540 px.
const IMP_SCALE = 1, BRUTE_SCALE = 1; // each module draws its enemies at true relative size already
const STYLES = [
  { id: "kh", n: "01", name: "Kingdom Hearts", tag: "Chunky toon", heads: 4, mod: kh },
  { id: "dmc", n: "02", name: "Devil May Cry", tag: "Stylised heroic realism", heads: 8, mod: dmc },
  { id: "lowpoly", n: "03", name: "Low-poly", tag: "Faceted geometry", heads: 6.5, mod: lowpoly },
  { id: "toy", n: "04", name: "Vinyl toy", tag: "Two-heads-tall chibi", heads: 2, mod: toy },
];

const defs = STYLES.map((s) => Object.entries(s.mod.figures)
  .map(([k, fn]) => `<g id="${s.id}-${k}">${fn()}</g>`).join("\n")).join("\n");

const GROUND = 820;
const shadow = (cx, rx, op = 0.22) =>
  `<ellipse cx="${cx}" cy="${GROUND + 2}" rx="${rx}" ry="${rx * 0.13}" fill="var(--shadow)" opacity="${op}"/>`;
const use = (s, k, x, sc = 1, extra = "") =>
  s.mod.figures[k] ? `<use href="#${s.id}-${k}" transform="translate(${x} ${GROUND})${sc !== 1 ? ` scale(${sc})` : ""}"${extra}/>` : "";

function ruler(s) {
  const top = GROUND - 540, step = 540 / s.heads;
  let out = `<g class="ruler"><line x1="56" y1="${top}" x2="56" y2="${GROUND}"/>`;
  for (let i = 0; i <= Math.floor(s.heads); i++) {
    const y = GROUND - i * step;
    out += `<line x1="46" y1="${y}" x2="66" y2="${y}"/>`;
    if (i > 0) out += `<text x="36" y="${y + step / 2 + 6}">${i}</text>`;
  }
  out += `<line x1="46" y1="${top}" x2="66" y2="${top}"/><text x="56" y="${top - 14}" class="rt">${s.heads} heads</text></g>`;
  return out;
}

function cast(s) {
  const L = s.mod.layout;
  const labels = [[L.action + (L.actionLabel ?? 0), "Hero / action"], [L.quarter, L.quarterLabel ?? "Hero / three-quarter"], [L.imp, "Imp"], [L.brute, "Shield brute"]];
  return `<svg class="cast" id="cast-${s.id}" viewBox="0 0 2000 880" role="img" aria-label="${s.name} cast: hero in action and a second hero view, imp, shield brute">
  <line x1="20" y1="${GROUND}" x2="1980" y2="${GROUND}" class="ground"/>
  ${ruler(s)}
  ${shadow(L.action + (L.actionShadowX ?? 0), L.shadows[0])}${shadow(L.quarter, L.shadows[1])}${shadow(L.imp, L.shadows[2])}${shadow(L.brute, L.shadows[3])}
  ${use(s, "heroAction", L.action)}${use(s, "heroQuarter", L.quarter)}${use(s, "imp", L.imp, IMP_SCALE)}${use(s, "brute", L.brute, L.bruteScale ?? BRUTE_SCALE)}
  ${labels.map(([x, t]) => `<text x="${x}" y="${GROUND + 44}" class="lbl">${t}</text>`).join("")}
</svg>`;
}

function silhouettes(s) {
  // hero, imp and brute at their relative sizes, filled black (a read test at thumbnail size)
  const k = 0.22;
  const g = (key, x) => s.mod.figures[key] ? `<use href="#${s.id}-${key}" transform="translate(${x} 196) scale(${k})" filter="url(#sil)" style="--fx: none"/>` : "";
  return `<svg class="sil" viewBox="0 0 460 206" role="img" aria-label="${s.name} silhouettes">
  ${g("heroAction", 82)}${g("imp", 214)}${g("brute", 362)}
  <line x1="0" y1="196" x2="460" y2="196" stroke="#15111c" stroke-width="1.5" opacity="0.35"/></svg>`;
}

function sheet(s) {
  const pal = s.mod.palette.map(([hex, name]) =>
    `<li><span class="chip" style="background:${hex}"></span><b>${hex}</b><i>${name}</i></li>`).join("");
  return `<section class="sheet" id="${s.id}">
  <header><span class="num">${s.n}</span><h2>${s.name}</h2><span class="tag">${s.tag}</span></header>
  <div class="stage stage-${s.id}">${cast(s)}</div>
  <div class="meta">
    <div class="notes"><h3>What defines it</h3><ul>${s.mod.notes.map((t) => `<li>${t}</li>`).join("")}</ul></div>
    <div class="palette"><h3>Palette</h3><ul>${pal}</ul></div>
    <div class="silbox"><h3>Silhouette read</h3>${silhouettes(s)}</div>
  </div>
</section>`;
}

function overview() {
  const tiles = STYLES.map((s) => `<figure class="tile stage-${s.id}">
    <svg viewBox="-370 -680 700 720" role="img" aria-label="${s.name} hero in action">
      <ellipse cx="${s.mod.layout.actionShadowX ?? 0}" cy="2" rx="${s.mod.layout.shadows[0]}" ry="20" fill="var(--shadow)" opacity="0.22"/>
      ${s.mod.figures.heroAction ? `<use href="#${s.id}-heroAction"/>` : ""}
    </svg>
    <figcaption><span class="num">${s.n}</span> ${s.name}<small>${s.tag}</small></figcaption></figure>`).join("");
  return `<section class="overview" id="overview">
  <header><h2>The hero in four directions</h2><span class="tag">Same scale, same move (a rising slash into a lunge), same palette family</span></header>
  <div class="tiles">${tiles}</div></section>`;
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Art Directions</title>
<meta name="description" content="Four 2D art directions for the HackNSlash cast: Kingdom Hearts toon, Devil May Cry heroic realism, low-poly, vinyl toy.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@700;800&family=Sofia+Sans+Condensed:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root {
  --bg: #120e19; --bg2: #1b1526; --text: #efe8f7; --muted: #b3a8c4; --line: #2e2540;
  --paper: #f6f1e8; --paper-ink: #1d1829; --paper-muted: #6d6380; --shadow: #1a1024;
  --display: "Big Shoulders Display", "Arial Narrow", "Segoe UI", sans-serif;
  --body: "Sofia Sans Condensed", "Segoe UI", system-ui, sans-serif;
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body { background: var(--bg); color: var(--text); font-family: var(--body); font-size: 17px; line-height: 1.45; }
.wrap { max-width: 1400px; margin: 0 auto; padding: 40px 24px 80px; }
.page-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px 40px; margin-bottom: 28px; border-bottom: 1px solid var(--line); padding-bottom: 20px; }
h1 { font-family: var(--display); font-weight: 800; font-size: clamp(44px, 6vw, 76px); line-height: 0.9; letter-spacing: 0.01em; text-transform: uppercase; margin: 0; }
h1 span { color: #ff8a3d; }
.page-head p { margin: 0; max-width: 560px; color: var(--muted); }
section { margin: 0 0 36px; border-radius: 6px; overflow: hidden; background: var(--bg2); border: 1px solid var(--line); }
section > header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 16px; padding: 16px 22px; }
h2 { font-family: var(--display); font-weight: 800; font-size: 34px; line-height: 1; text-transform: uppercase; margin: 0; letter-spacing: 0.02em; }
h3 { font-family: var(--display); font-weight: 700; font-size: 16px; letter-spacing: 0.12em; text-transform: uppercase; margin: 0 0 10px; color: var(--paper-muted); }
.num { font-family: var(--display); font-weight: 800; color: #ff8a3d; font-size: 34px; line-height: 1; }
.tag { color: var(--muted); font-size: 17px; }
.tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; }
.tile { margin: 0; display: flex; flex-direction: column; }
.tile svg { display: block; width: 100%; height: auto; }
.tile figcaption { background: var(--bg2); color: var(--text); padding: 10px 16px 14px; font-family: var(--display); font-weight: 700; font-size: 22px; text-transform: uppercase; letter-spacing: 0.03em; }
.tile figcaption .num { font-size: 22px; margin-right: 4px; }
.tile figcaption small { display: block; font-family: var(--body); font-weight: 400; font-size: 15px; text-transform: none; letter-spacing: 0; color: var(--muted); }
.stage svg.cast { display: block; width: 100%; height: auto; }
.cast .ground { stroke: currentColor; stroke-width: 2; opacity: 0.35; }
.cast .ruler line { stroke: currentColor; stroke-width: 1.5; opacity: 0.45; }
.cast .ruler text { fill: currentColor; opacity: 0.6; font: 600 18px var(--body); text-anchor: middle; }
.cast .ruler .rt { font: 700 16px var(--display); letter-spacing: 0.1em; text-transform: uppercase; }
.cast .lbl { fill: currentColor; opacity: 0.75; font: 700 22px var(--display); letter-spacing: 0.12em; text-transform: uppercase; text-anchor: middle; }
.stage-kh { background: linear-gradient(180deg, #fff6e6 0%, #ffe3cf 70%, #f7cdb8 100%); color: #3a2a55; }
.stage-dmc { background: radial-gradient(ellipse 75% 85% at 30% 45%, #b5a2ab 0%, #7d6874 45%, #463845 100%); color: #f4ecf2; --shadow: #1a0e16; }
.stage-lowpoly { background: linear-gradient(180deg, #2c2450 0%, #5a3a6e 62%, #8a4f68 100%); color: #f0dff0; --shadow: #140c24; }
.stage-toy { background: radial-gradient(ellipse 70% 80% at 50% 40%, #fffaf5 0%, #fbe9ee 60%, #f3d9e6 100%); color: #7a5a86; --shadow: #9a6a9a; }
.meta { display: grid; grid-template-columns: 1.3fr 1.1fr 1fr; gap: 0; background: var(--paper); color: var(--paper-ink); }
.meta > div { padding: 20px 22px 22px; }
.meta > div + div { border-left: 1px solid #e3d9c8; }
.notes ul { margin: 0; padding: 0 0 0 18px; }
.notes li { margin: 0 0 8px; }
.palette ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 10px; }
.palette li { display: flex; flex-direction: column; font-size: 13px; line-height: 1.25; }
.chip { display: block; height: 40px; border-radius: 3px; margin-bottom: 5px; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.18); }
.palette b { font: 600 13px ui-monospace, Consolas, monospace; }
.palette i { font-style: normal; color: var(--paper-muted); }
.sil { display: block; width: 100%; max-width: 420px; height: auto; }
@media (max-width: 1100px) {
  .meta { grid-template-columns: 1fr 1fr; }
  .silbox { grid-column: 1 / -1; border-left: 0 !important; border-top: 1px solid #e3d9c8; }
}
@media (max-width: 900px) {
  .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 600px) {
  .wrap { padding: 24px 16px 60px; }
  .meta { grid-template-columns: 1fr; }
  .meta > div + div { border-left: 0; border-top: 1px solid #e3d9c8; }
}
</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute;overflow:hidden" aria-hidden="true">
<defs>
<filter id="sil" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB"><feFlood flood-color="#15111c"/><feComposite in2="SourceAlpha" operator="in"/></filter>
${defs}
</defs></svg>
<div class="wrap">
<div class="page-head"><h1>Art <span>Directions</span></h1>
<p>Four 2D directions for the same cast: the hero, an imp and a shield brute at their in-game sizes. Pick one (or a mix); only the approved direction goes to 3D.</p></div>
${overview()}
${STYLES.map(sheet).join("\n")}
</div>
</body>
</html>
`;
writeFileSync(path.join(here, "art-directions.html"), html);
console.log(`art-directions.html ${(html.length / 1024).toFixed(1)} KB`);
