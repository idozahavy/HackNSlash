#!/usr/bin/env node
/**
 * Builds design/concepts/hero.html: the hero concept sheet (hand-authored inline SVG, no images,
 * no scripts). The figures are drawn in the modules next to this file; this file lays out the page.
 *
 *   node design/concepts/hero/build.mjs && node tools/concept-capture.mjs --page hero
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { filters, contourFilter } from "./ink.mjs";
import { PALETTE } from "./mats.mjs";
import { heroFront } from "./front.mjs";
import { heroSide, bootSide } from "./side.mjs";
import { heroQuarter } from "./quarter.mjs";
import { head3q } from "./head3q.mjs";
import { heroAction } from "./action.mjs";
import { detailSword, detailGauntlet, detailGlove, detailEmblem } from "./details.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "..", "hero.html");

// figures are defined once and placed with <use>
const DEFS = {
  "fig-front": heroFront(), "fig-quarter": heroQuarter(), "fig-side": heroSide(), "fig-action": heroAction(),
  "hd-neutral": head3q("neutral"), "hd-cocky": head3q("cocky"), "hd-focus": head3q("focus"), "hd-surprise": head3q("surprise"), "hd-rage": head3q("rage"),
  "dt-sword": detailSword(), "dt-gauntlet": detailGauntlet(), "dt-glove": detailGlove(), "dt-emblem": detailEmblem(), "dt-boot": bootSide([0, 0]),
};
const defs = Object.entries(DEFS).map(([id, svg]) => `<g id="${id}">${svg}</g>`).join("\n");
const use = (id, t = "", f = "ct") => `<use href="#${id}"${t ? ` transform="${t}"` : ""}${f ? ` filter="url(#${f})"` : ""}/>`;

// ---------------------------------------------------------------- splash
function splash() {
  return `<section id="splash" class="panel splash">
<svg viewBox="-560 -330 1580 1400" role="img" aria-label="The hero lunging to the right at the end of a rising slash, coat tails and hair trailing">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c0d30"/><stop offset="0.55" stop-color="#6b2a6e"/><stop offset="0.86" stop-color="#ff8a4a"/><stop offset="1" stop-color="#ffb35a"/></linearGradient>
  <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff0c8"/><stop offset="0.35" stop-color="#ffb35a"/><stop offset="1" stop-color="#ff8a4a" stop-opacity="0"/></radialGradient>
  <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a2a55"/><stop offset="1" stop-color="#1c0d30"/></linearGradient>
</defs>
<rect x="-560" y="-330" width="1580" height="1400" fill="url(#sky)"/>
<circle cx="760" cy="760" r="330" fill="url(#sun)"/>
<g fill="#3b1c46" opacity="0.9"><path d="M-620 820 L-620 640 L-520 640 L-520 560 L-430 560 L-430 700 L-330 700 L-330 600 L-250 600 L-250 760 L-620 820Z"/><path d="M940 820 L940 600 L870 600 L870 520 L800 520 L800 690 L720 690 L720 760Z"/></g>
<rect x="-560" y="820" width="1580" height="250" fill="url(#floor)"/>
<ellipse cx="0" cy="1004" rx="430" ry="30" fill="#140a1e" opacity="0.55"/>
${use("fig-action")}
</svg>
<div class="splash-copy"><p class="kicker">Hero concept</p><h1>Hero Concept</h1>
<p>DMC swagger in a vinyl-toy finish with an anime face: a silver-haired seventeen-year-old in a cobalt tail coat lined in ember red, a crescent-guard greatsword and one heavy gauntlet.</p></div>
</section>`;
}

// ---------------------------------------------------------------- turnaround
function turnaround() {
  const HEAD = 148, lines = [];
  for (let i = 0; i <= 7; i++) lines.push(`<line x1="-260" x2="1700" y1="${1000 - i * HEAD}" y2="${1000 - i * HEAD}" class="guide"/><text x="-250" y="${1000 - i * HEAD - 8}" class="gl">${i}</text>`);
  return `<section id="turnaround" class="panel sheet">
<header><h2>Turnaround</h2><p>Neutral pose with contrapposto (weight on his right leg). 6.8 heads tall, about 1.78 m. The 3/4 view is turned from one 3D landmark rig, so shoulders, hips and limbs line up across views.</p></header>
<svg viewBox="-270 -130 1980 1200" role="img" aria-label="Front, three-quarter and side views of the hero">
${lines.join("")}
<line x1="-260" x2="1700" y1="1000" y2="1000" class="ground"/>
${use("fig-front")}${use("fig-quarter", "translate(620 0)")}${use("fig-side", "translate(1240 0)")}
<text x="0" y="1052" class="lbl">Front</text><text x="620" y="1052" class="lbl">Three-quarter</text><text x="1240" y="1052" class="lbl">Side</text>
</svg></section>`;
}

// ---------------------------------------------------------------- heads
function heads() {
  const ex = [["hd-cocky", "Cocky grin", "one brow up, lids lazy, fang out"], ["hd-focus", "Battle focus", "brows down and in, lower lids up"], ["hd-surprise", "Surprise", "brows high, irises shrink, small open mouth"], ["hd-rage", "Rage", "brows in a hard V, forehead shadow, shouting"]];
  return `<section id="heads" class="panel sheet">
<header><h2>Head and expressions</h2><p>Three-quarter construction: the far cheekbone breaks the contour, the far eye is narrower. Amber irises with two highlights; brows and lids carry the acting.</p></header>
<div class="heads">
<figure class="head-main"><svg viewBox="-130 -100 250 340" role="img" aria-label="Three-quarter head, neutral">${use("hd-neutral", "", "ct2")}</svg><figcaption>Neutral · 3/4</figcaption></figure>
<div class="head-grid">${ex.map(([id, t, d]) => `<figure><svg viewBox="-125 -100 230 290" role="img" aria-label="${t}">${use(id, "", "ct2")}</svg><figcaption>${t}<small>${d}</small></figcaption></figure>`).join("")}</div>
</div></section>`;
}

// ---------------------------------------------------------------- details
function details() {
  return `<section id="details" class="panel sheet">
<header><h2>Key details</h2><p>Shapes built to read at game distance and to survive as a toy: chunky, rounded, glossy where a vinyl figure would be.</p></header>
<div class="details">
<figure class="d-sword"><svg viewBox="-150 -110 800 230" role="img" aria-label="The sword Dusk Fang">${use("dt-sword", "", "ct2")}</svg>
<figcaption>Dusk Fang<small>Broad single edge, three fang notches on the spine, crescent guard with horns turned toward the blade, a fuller that glows surge magenta, ember-red wrap and a brass ring pommel.</small></figcaption></figure>
<figure class="d-emblem"><svg viewBox="-160 -90 320 180" role="img" aria-label="Coat emblem">${use("dt-emblem", "scale(1.25)", "ct2")}</svg>
<figcaption>Emblem<small>The crescent fang: on the belt buckle, the harness plate and the coat back.</small></figcaption></figure>
<figure class="d-gaunt"><svg viewBox="-370 -230 620 400" role="img" aria-label="Right gauntlet gripping the sword">${use("dt-gauntlet", "", "ct2")}</svg>
<figcaption>Right gauntlet<small>Three stacked gunmetal plates with brass rivets, a glowing seam along the top, armoured knuckles over a leather glove.</small></figcaption></figure>
<figure class="d-glove"><svg viewBox="-160 -210 320 330" role="img" aria-label="Left glove, open">${use("dt-glove", "", "ct2")}</svg>
<figcaption>Left glove<small>Soft black leather, red turn-back cuff from the coat sleeve.</small></figcaption></figure>
<figure class="d-boot"><svg viewBox="-80 780 220 240" role="img" aria-label="Boot, side view">${use("dt-boot", "", "ct2")}</svg>
<figcaption>Boots<small>Glossy black-cherry vinyl, two brass strap buckles, red cuff, bone-white chunky sole.</small></figcaption></figure>
</div></section>`;
}

// ---------------------------------------------------------------- palette + silhouette
function palette() {
  const arenas = [["Plaza", "#1c0d30", "#6b2a6e", "#ff8a4a"], ["Neon", "#03040a", "#0e0c26", "#3a1840"], ["Golden", "#2f5fa8", "#e8955a", "#f2b878"], ["Eclipse", "#040206", "#240a20", "#7a1426"]];
  return `<section id="palette" class="panel sheet">
<header><h2>Palette and silhouette</h2><p>Cool cobalt against the warm Twilight arenas; the red lining flashes when the coat moves; the silver hair is the brightest value on the body and catches the dusk rim light.</p></header>
<div class="pal-wrap">
<ul class="swatches">${PALETTE.map(([hex, name, role]) => `<li><span class="chip" style="background:${hex}"></span><b>${name}</b><code>${hex}</code><i>${role}</i></li>`).join("")}</ul>
<div class="sil"><svg viewBox="-560 -330 1580 1400" role="img" aria-label="Black silhouette of the action pose" style="--fx: none">${use("fig-action", "", "sil")}</svg><p>Action pose in solid black: sword, trailing tails, free hand and hair spikes all read.</p>
<div class="arenas">${arenas.map(([n, a, b, c]) => `<figure><svg viewBox="-230 -60 460 1080" role="img" aria-label="Front view on the ${n} sky"><defs><linearGradient id="ar${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="0.6" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect x="-230" y="-60" width="460" height="1080" fill="url(#ar${n})"/>${use("fig-front")}</svg><figcaption>${n}</figcaption></figure>`).join("")}</div>
</div></div></section>`;
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hero Concept</title>
<meta name="description" content="Hero concept sheet: DMC attitude, vinyl-toy finish, anime face. Splash pose, turnaround, expressions, details, palette.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@700;800&family=Sofia+Sans+Condensed:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root {
  --bg: #120d19; --panel: #1b1426; --text: #f4eef8; --muted: #b3a8c4; --line: #33284a;
  --paper: #ece6f0; --paper-2: #e2dbe8; --ink: #1c0d30; --ink-muted: #5f5474; --accent: #ff8a3d;
  --display: "Big Shoulders Display", "Arial Narrow", "Segoe UI", sans-serif;
  --body: "Sofia Sans Condensed", "Segoe UI", system-ui, sans-serif;
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body { background: var(--bg); color: var(--text); font-family: var(--body); font-size: 17px; line-height: 1.45; }
.wrap { max-width: 1400px; margin: 0 auto; padding: 24px 20px 72px; }
svg { display: block; width: 100%; height: auto; }
.panel { margin: 0 0 28px; border-radius: 8px; overflow: hidden; border: 1px solid var(--line); }
.splash { position: relative; background: #1c0d30; }
.splash-copy { position: absolute; left: 3%; top: 4%; max-width: 440px; }
.splash-copy h1 { font-family: var(--display); font-weight: 800; font-size: clamp(40px, 6vw, 84px); line-height: 0.88; text-transform: uppercase; margin: 4px 0 10px; letter-spacing: 0.01em; }
.splash-copy p { margin: 0; color: #e9ddf2; font-size: 16px; }
.splash-copy .kicker { font-family: var(--display); font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--accent); font-size: 15px; }
.sheet { background: var(--paper); color: var(--ink); }
.sheet > header { padding: 18px 22px 6px; display: flex; flex-wrap: wrap; gap: 4px 24px; align-items: baseline; }
h2 { font-family: var(--display); font-weight: 800; font-size: 32px; line-height: 1; text-transform: uppercase; margin: 0; letter-spacing: 0.02em; }
.sheet > header p { margin: 0; color: var(--ink-muted); max-width: 820px; }
.sheet .guide { stroke: #1c0d30; stroke-width: 1.2; opacity: 0.12; }
.sheet .gl { font: 600 20px var(--body); fill: #1c0d30; opacity: 0.4; }
.sheet .ground { stroke: #1c0d30; stroke-width: 2.4; opacity: 0.45; }
.sheet .lbl { font: 800 30px var(--display); letter-spacing: 0.12em; text-transform: uppercase; fill: #1c0d30; text-anchor: middle; opacity: 0.8; }
figure { margin: 0; }
figcaption { font-family: var(--display); font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; font-size: 19px; padding: 6px 4px 0; }
figcaption small { display: block; font-family: var(--body); font-weight: 400; text-transform: none; letter-spacing: 0; font-size: 15px; color: var(--ink-muted); line-height: 1.35; }
.heads { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 2fr); gap: 12px; padding: 8px 22px 22px; }
.head-main svg, .head-grid svg { background: var(--paper-2); border-radius: 6px; }
.head-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.details { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 14px; padding: 8px 22px 22px; }
.details svg { background: var(--paper-2); border-radius: 6px; }
.d-sword { grid-column: span 4; } .d-emblem { grid-column: span 2; }
.d-gaunt, .d-glove, .d-boot { grid-column: span 2; }
.pal-wrap { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 20px; padding: 8px 22px 22px; }
.swatches { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; align-content: start; }
.swatches li { display: flex; flex-direction: column; font-size: 14px; line-height: 1.3; }
.chip { height: 54px; border-radius: 5px; margin-bottom: 6px; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.18); }
.swatches b { font-family: var(--display); font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; font-size: 16px; }
.swatches code { font: 600 13px ui-monospace, Consolas, monospace; color: var(--ink-muted); }
.swatches i { font-style: normal; color: var(--ink-muted); }
.sil > svg { background: var(--paper-2); border-radius: 6px; }
.sil > p { margin: 6px 0 12px; color: var(--ink-muted); }
.arenas { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.arenas svg { border-radius: 5px; }
.arenas figcaption { font-size: 15px; }
@media (max-width: 900px) {
  .splash-copy { position: static; max-width: none; padding: 16px 18px 18px; background: #1c0d30; }
  .heads, .pal-wrap { grid-template-columns: 1fr; }
  .details { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .d-sword, .d-emblem, .d-gaunt { grid-column: span 2; }
  .d-glove, .d-boot { grid-column: span 1; }
}
@media (max-width: 520px) { .wrap { padding: 16px 12px 48px; } }
</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
${filters()}${contourFilter("ct", 2.4)}${contourFilter("ct2", 1.4, "#140e1c", 2.4)}
${defs}
</defs></svg>
<div class="wrap">
${splash()}
${turnaround()}
${heads()}
${details()}
${palette()}
</div>
</body>
</html>
`;
writeFileSync(out, html);
console.log(`hero.html ${(html.length / 1024).toFixed(1)} KB`);
