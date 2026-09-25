// Generates design/style-guide.html from design/tokens.json + design/components.json.
// Usage: node design/scripts/build-style-guide.mjs   (also run by node design/scripts/build.mjs)
// Every colour, size, font, shadow and timing in the page is bound to a var(--token) from the
// generated token CSS; the only raw values are the deliberately wrong examples.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DESIGN, DEFAULT_AREA, readJson, flatten, resolvePath, resolveValue, cssVar, parseColor, over, wcag, apca, hex, esc } from "./lib/tokens.mjs";
import { buildTokensCss } from "./build-tokens-css.mjs";

export const STYLE_GUIDE = resolve(DESIGN, "style-guide.html");
const STATES = ["default", "hover", "focus", "pressed", "disabled", "loading", "error", "empty"];
const STATE_CLASS = { default: "", hover: "is-hover", focus: "is-focus", pressed: "is-pressed", disabled: "is-disabled", loading: "is-loading", error: "is-error", empty: "is-empty" };

/* ---------------- component CSS (reference implementation) ---------------- */
const COMPONENT_CSS = String.raw`
/* page */
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--color-bg); color: var(--color-text); }
body { font: var(--type-body); }
.wrap { max-width: 1440px; margin: 0 auto; padding: var(--space-6) var(--space-4) var(--space-7); }
.cq { container-type: inline-size; }
code, .code { font: var(--type-kicker); letter-spacing: 0; text-transform: none; color: var(--color-accent-hi); }
.muted { color: var(--color-text-muted); }
.top { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: var(--space-5) var(--space-7); align-items: end; padding-bottom: var(--space-5); border-bottom: var(--border-control) solid var(--color-track); }
@media (max-width: 1000px) { .top { grid-template-columns: minmax(0, 1fr); } }
.top h1 { margin: var(--space-2) 0; font: var(--type-title); font-size: calc(var(--font-size-title) * 1.6); letter-spacing: var(--type-title-tracking); text-transform: uppercase; }
.top h1 em { font-style: italic; text-shadow: var(--border-strong) 0 0 var(--color-chroma-right), calc(var(--border-strong) * -1) 0 0 var(--color-chroma-left); }
.kick { font: var(--type-kicker); letter-spacing: var(--type-kicker-tracking); text-transform: uppercase; color: var(--color-accent); }
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3) var(--space-4); }
.status-line { font: var(--type-kicker); letter-spacing: var(--font-tracking-tag); color: var(--color-text-muted); }
.status-line b { color: var(--color-warning); font-weight: var(--font-weight-bold); }
.status-line b.ok { color: var(--color-success); }
.nav { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-4); }
.nav a { display: inline-block; padding: var(--space-1) var(--space-3); color: var(--color-text-muted); background: var(--color-surface); text-decoration: none; font: var(--type-button); letter-spacing: var(--type-button-tracking); text-transform: uppercase; transform: skewX(var(--shape-skew-read)); }
.nav a:hover { color: var(--color-text); background: var(--color-surface-raised); }
.nav a:focus-visible { outline: var(--border-strong) solid var(--color-focus); outline-offset: var(--border-strong); }
section.sec { margin-top: var(--space-7); scroll-margin-top: var(--space-4); }
.sec-h { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2) var(--space-4); padding-bottom: var(--space-3); border-bottom: var(--border-control) solid var(--color-track); margin-bottom: var(--space-4); }
.sec-h h2 { margin: 0; font: var(--type-heading); font-size: calc(var(--font-size-heading) * 1.3); letter-spacing: var(--type-heading-tracking); text-transform: uppercase; }
.sec-h p { flex-basis: 100%; margin: 0; color: var(--color-text-muted); max-width: 96ch; }
.id { display: inline-block; padding: 0 var(--space-2); background: var(--color-accent); color: var(--color-on-accent); font: var(--type-button); letter-spacing: 0; transform: skewX(var(--shape-skew-read)); }
.card { background: var(--color-surface); border-left: var(--border-bar) solid var(--color-accent); padding: var(--space-4) var(--space-5); }
.cmp { margin-top: var(--space-6); }
.cmp > h3 { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2) var(--space-3); margin: 0 0 var(--space-2); font: var(--type-heading); letter-spacing: var(--type-heading-tracking); text-transform: uppercase; }
.cmp > p { margin: 0 0 var(--space-3); color: var(--color-text-muted); max-width: 110ch; }
.chips-meta { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-2); margin-bottom: var(--space-3); }
.chips-meta span { padding: 0 var(--space-2); background: var(--color-surface-raised); font: var(--type-kicker); letter-spacing: 0; color: var(--color-text-muted); }
.chips-meta span b { color: var(--color-text); font-weight: var(--font-weight-semibold); }
.tbl { width: 100%; border-collapse: collapse; font: var(--type-kicker); letter-spacing: 0; }
.tbl th, .tbl td { text-align: left; padding: var(--space-1) var(--space-2); border-top: var(--border-hairline) solid var(--color-track); vertical-align: middle; }
.tbl th { color: var(--color-text-muted); letter-spacing: var(--font-tracking-caption); text-transform: uppercase; }
.pass { color: var(--color-success); font-weight: var(--font-weight-bold); }
.fail { color: var(--color-danger); font-weight: var(--font-weight-bold); }
.warnc { color: var(--color-warning); font-weight: var(--font-weight-bold); }
.grid-sw { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: var(--space-4) var(--space-3); }
.sw i { display: block; height: calc(var(--space-7) + var(--space-1)); margin: 0 var(--space-2) var(--space-2) var(--space-1); transform: skewX(var(--shape-skew-read)); box-shadow: 0 0 0 var(--border-hairline) var(--color-divider); }
.sw b { display: block; font: var(--type-button); letter-spacing: var(--font-tracking-tag); }
.sw span { display: block; font: var(--type-kicker); letter-spacing: 0; color: var(--color-text-muted); }
.areas { display: inline-flex; gap: var(--space-1); }
.areas i { width: var(--space-5); height: var(--space-4); transform: skewX(var(--shape-skew-read)); box-shadow: 0 0 0 var(--border-hairline) var(--color-divider); }
.statesgrid { display: grid; grid-template-columns: 120px repeat(8, minmax(0, 1fr)); gap: var(--space-1); }
@media (max-width: 1100px) { .statesgrid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .statesgrid .hd, .statesgrid .corner { display: none; } .statesgrid .rl { grid-column: 1 / -1; } }
.statesgrid .hd { padding: var(--space-1) 0; text-align: center; font: var(--type-kicker); letter-spacing: var(--font-tracking-caption); text-transform: uppercase; color: var(--color-text-muted); }
.statesgrid .rl { display: flex; align-items: center; font: var(--type-button); letter-spacing: var(--font-tracking-number); text-transform: uppercase; }
.statesgrid .c { position: relative; display: grid; place-items: center; min-height: calc(var(--size-control) * 2); padding: var(--space-4) var(--space-1) var(--space-3); background: var(--color-surface); }
.statesgrid .c::before { content: attr(data-s); position: absolute; left: var(--space-2); top: var(--space-1); font: var(--type-kicker); font-size: var(--font-size-kicker); letter-spacing: var(--font-tracking-caption); text-transform: uppercase; color: var(--color-text-muted); }
.na { display: grid; place-items: center; width: 100%; height: 100%; padding: var(--space-1); text-align: center; font: var(--type-kicker); letter-spacing: 0; color: var(--color-text-disabled); background: repeating-linear-gradient(-45deg, var(--color-surface) 0 var(--space-2), var(--color-surface-raised) var(--space-2) var(--space-3)); }
.wr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-4); margin-top: var(--space-4); }
@media (max-width: 900px) { .wr { grid-template-columns: minmax(0, 1fr); } }
.wr > div { min-width: 0; padding: var(--space-4); background: var(--color-surface); border-left: var(--border-bar) solid var(--color-success); }
.wr > div.bad { border-left-color: var(--color-danger); }
.wr .lab { display: block; margin-bottom: var(--space-3); font: var(--type-kicker); letter-spacing: var(--font-tracking-caption); text-transform: uppercase; color: var(--color-success); }
.wr .bad .lab { color: var(--color-danger); }
.wr .ex { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3) var(--space-4); min-height: var(--size-row); }
.wr .ex > .hud-frame { flex: 1 1 100%; }
.wr p { margin: var(--space-3) 0 0; color: var(--color-text-muted); font: var(--type-body); }
.row-flex { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3) var(--space-4); }
.scale-row { display: grid; grid-template-columns: 220px minmax(0, 1fr) 150px; align-items: center; gap: var(--space-2) var(--space-4); padding: var(--space-2) 0; border-top: var(--border-hairline) solid var(--color-track); }
@media (max-width: 800px) { .scale-row { grid-template-columns: minmax(0, 1fr); } }
.scale-row .nm { font: var(--type-kicker); letter-spacing: 0; }
.scale-row .nm b { display: block; color: var(--color-text); font-weight: var(--font-weight-bold); }
.scale-row .v { font: var(--type-kicker); letter-spacing: 0; color: var(--color-text-muted); text-align: right; }
.bar-demo { display: block; height: var(--space-4); background: var(--color-accent); transform: skewX(var(--shape-skew-fill)); transform-origin: left; }
.box-demo { display: block; width: calc(var(--space-7) * 2); height: var(--space-7); background: var(--color-surface-raised); box-shadow: inset 0 0 0 var(--border-control) var(--color-border); }
.type-row { display: grid; grid-template-columns: 240px minmax(0, 1fr); align-items: center; gap: var(--space-2) var(--space-5); padding: var(--space-3) 0; border-top: var(--border-hairline) solid var(--color-track); }
@media (max-width: 800px) { .type-row { grid-template-columns: minmax(0, 1fr); } }
.type-row .sample { min-width: 0; overflow-wrap: anywhere; }
.zstack { position: relative; height: calc(var(--space-7) * 6); max-width: 720px; overflow: hidden; }
.zl { position: absolute; left: calc(var(--i) * var(--space-7)); bottom: calc(var(--i) * var(--space-6) + var(--space-2)); width: min(340px, 60%); height: var(--space-7); display: flex; align-items: center; gap: var(--space-3); padding: 0 var(--space-4); transform: skewX(var(--shape-skew-read)); background: var(--color-surface); box-shadow: 0 0 0 var(--border-hairline) var(--color-border); }
.zl > * { transform: skewX(calc(var(--shape-skew-read) * -1)); }
.zl b { font: var(--type-title); font-size: var(--font-size-heading); color: var(--color-accent); }
.ease { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: var(--space-4); align-items: center; padding: var(--space-2) 0; border-top: var(--border-hairline) solid var(--color-track); }
.ease .trk { position: relative; height: var(--space-5); background: linear-gradient(var(--color-track), var(--color-track)) 0 50% / 100% var(--border-control) no-repeat; }
.ease .dot { position: absolute; left: 0; top: var(--space-1); width: var(--space-4); height: var(--space-4); background: var(--color-accent); transform: skewX(var(--shape-skew-read)); }
.go .ease .dot { animation: easeMove var(--d) var(--e) both; }
@keyframes easeMove { to { left: calc(100% - var(--space-4)); } }
.go .ease .dot.dur { animation-timing-function: linear; }

/* focus: lock-on brackets in the area accent (C-alt1) */
.focusable { position: relative; outline: none; }
.focusable:focus-visible::after, .focusable.is-focus::after {
  content: ""; position: absolute; inset: calc(var(--focus-offset) * -1); pointer-events: none; z-index: 2;
  background:
    linear-gradient(var(--color-focus) 0 0) left top / var(--focus-arm) var(--border-strong), linear-gradient(var(--color-focus) 0 0) left top / var(--border-strong) var(--focus-arm),
    linear-gradient(var(--color-focus) 0 0) right top / var(--focus-arm) var(--border-strong), linear-gradient(var(--color-focus) 0 0) right top / var(--border-strong) var(--focus-arm),
    linear-gradient(var(--color-focus) 0 0) left bottom / var(--focus-arm) var(--border-strong), linear-gradient(var(--color-focus) 0 0) left bottom / var(--border-strong) var(--focus-arm),
    linear-gradient(var(--color-focus) 0 0) right bottom / var(--focus-arm) var(--border-strong), linear-gradient(var(--color-focus) 0 0) right bottom / var(--border-strong) var(--focus-arm);
  background-repeat: no-repeat;
  box-shadow: inset 0 0 0 var(--border-hairline) color-mix(in srgb, var(--color-focus) 45%, transparent);
  animation: lockIn var(--duration-quick) var(--easing-snap);
}
@keyframes lockIn { from { inset: calc(var(--focus-from) * -1); opacity: 0; } }
.btn.primary.is-focus, .btn.primary:focus-visible, .tab[aria-selected="true"].is-focus { box-shadow: inset 0 0 0 var(--border-control) var(--color-on-accent); }

/* button */
.btn { appearance: none; border: 0; position: relative; display: inline-flex; align-items: center; height: var(--size-control); padding: 0 var(--space-5); cursor: pointer; color: var(--color-text); background: transparent;
  font: var(--type-button); letter-spacing: var(--type-button-tracking); text-transform: var(--type-button-transform); transform: skewX(var(--shape-skew-read)); transition: background-color var(--duration-press), translate var(--duration-press); }
.btn > span { display: inline-flex; align-items: center; gap: var(--space-2); transform: skewX(calc(var(--shape-skew-read) * -1)); white-space: nowrap; }
.btn.primary { background: var(--color-accent); color: var(--color-on-accent); }
.btn.primary:hover, .btn.primary.is-hover { background: var(--color-accent-hi); translate: var(--space-1) 0; }
.btn.primary:active, .btn.primary.is-pressed { box-shadow: inset 0 0 0 var(--border-strong) var(--color-accent-lo); translate: 0 0; }
.btn.secondary { box-shadow: inset 0 0 0 var(--border-control) var(--color-text-muted); }
.btn.secondary:hover, .btn.secondary.is-hover { background: var(--color-track); box-shadow: inset 0 0 0 var(--border-control) var(--color-text); translate: var(--space-1) 0; }
.btn.secondary:active, .btn.secondary.is-pressed { background: var(--color-surface-raised); box-shadow: inset 0 0 0 var(--border-control) var(--color-text); }
.btn.danger { color: var(--color-danger); box-shadow: inset 0 0 0 var(--border-control) var(--color-danger); padding-left: calc(var(--space-6) + var(--space-1)); }
.btn.danger::before { content: ""; position: absolute; left: var(--space-2); top: var(--space-2); bottom: var(--space-2); width: var(--space-3); background: repeating-linear-gradient(45deg, var(--color-danger) 0 var(--border-strong), transparent var(--border-strong) calc(var(--border-strong) + var(--space-1))); }
.btn.danger:hover, .btn.danger.is-hover { background: var(--color-danger); color: var(--color-on-accent); translate: var(--space-1) 0; }
.btn.danger:hover::before, .btn.danger.is-hover::before { background: repeating-linear-gradient(45deg, var(--color-on-accent) 0 var(--border-strong), transparent var(--border-strong) calc(var(--border-strong) + var(--space-1))); }
.btn:disabled, .btn.is-disabled { cursor: not-allowed; color: var(--color-text-disabled); background: repeating-linear-gradient(-45deg, var(--color-surface-raised) 0 var(--space-2), var(--color-track) var(--space-2) calc(var(--space-2) + var(--border-control))); box-shadow: none; translate: 0 0; }
.btn.danger:disabled::before, .btn.danger.is-disabled::before { background: repeating-linear-gradient(45deg, var(--color-border) 0 var(--border-strong), transparent var(--border-strong) calc(var(--border-strong) + var(--space-1))); }
.btn.sm { height: var(--size-control-sm); padding: 0 var(--space-4); }
.ld { position: relative; display: inline-block; width: var(--space-6); height: calc(var(--space-1) + var(--border-control)); overflow: hidden; background: color-mix(in srgb, var(--color-on-accent) 30%, transparent); transform: skewX(var(--shape-skew-fill)); }
.ld::after { content: ""; position: absolute; top: 0; bottom: 0; left: -40%; width: 40%; background: var(--color-on-accent); animation: ldMove calc(var(--duration-slow) * 2) var(--easing-wipe) infinite; }
@keyframes ldMove { to { left: 100%; } }

/* tabs */
.tabs { display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--space-1); border-bottom: var(--border-control) solid var(--color-track); }
.tabs .key { margin: 0 var(--space-2) var(--space-2); }
.tab { appearance: none; border: 0; position: relative; height: var(--size-tab); padding: 0 var(--space-5); margin-bottom: calc(var(--border-control) * -1); background: transparent; color: var(--color-text-muted); cursor: pointer;
  font: var(--type-button); letter-spacing: var(--type-button-tracking); text-transform: uppercase; transform: skewX(var(--shape-skew-read)); border-bottom: var(--border-control) solid transparent; }
.tab > span { display: inline-block; transform: skewX(calc(var(--shape-skew-read) * -1)); }
.tab:hover, .tab.is-hover { color: var(--color-text); background: var(--color-surface-raised); border-bottom-color: var(--color-border); }
.tab:active, .tab.is-pressed { color: var(--color-text); background: var(--color-track); }
.tab[aria-selected="true"] { color: var(--color-on-accent); background: var(--color-accent); border-bottom-color: var(--color-accent); }
.tab:disabled, .tab.is-disabled { color: var(--color-text-disabled); cursor: not-allowed; background: repeating-linear-gradient(-45deg, transparent 0 var(--space-2), var(--color-track) var(--space-2) calc(var(--space-2) + var(--border-control))); }

/* slider */
.slider { --v: 50%; display: inline-flex; align-items: center; gap: var(--space-3); padding: var(--space-1); cursor: pointer; font: var(--type-row); }
.slider .chev { width: var(--space-3); color: var(--color-focus); opacity: 0; font-weight: var(--font-weight-bold); }
.slider.is-focus .chev, .slider:focus-visible .chev { opacity: 1; }
.slider .track { position: relative; width: calc(var(--size-control) * 4); height: calc(var(--space-2) + var(--border-control)); transform: skewX(var(--shape-skew-fill)); background: var(--color-track); box-shadow: inset 0 0 0 var(--border-hairline) var(--color-border); }
.slider .fill { position: absolute; left: 0; top: 0; bottom: 0; width: var(--v); background: linear-gradient(90deg, var(--color-accent-lo), var(--color-accent)); }
.slider .ref { position: absolute; left: 50%; top: calc(var(--space-1) * -1.5); bottom: calc(var(--space-1) * -1.5); width: var(--border-control); background: var(--color-text-muted); }
.slider .thumb { position: absolute; left: var(--v); top: 50%; width: var(--space-3); height: calc(var(--space-5) + var(--border-control)); translate: -50% -50%; background: var(--color-text); box-shadow: 0 0 0 var(--border-control) var(--color-ink), var(--border-strong) var(--border-strong) 0 var(--color-chroma-left); transition: height var(--duration-press); }
.slider:hover .thumb, .slider.is-hover .thumb { height: var(--space-6); }
.slider:hover .track, .slider.is-hover .track { box-shadow: inset 0 0 0 var(--border-hairline) var(--color-text-muted); }
.slider.is-pressed .thumb { height: var(--space-6); box-shadow: 0 0 0 var(--border-control) var(--color-ink), var(--border-strong) var(--border-strong) 0 var(--color-chroma-left), var(--shadow-glow-bar); }
.slider .val { min-width: 4.2ch; text-align: right; font-weight: var(--font-weight-bold); font-variant-numeric: tabular-nums; }
.slider.is-disabled { cursor: not-allowed; } .slider.is-disabled .fill { background: var(--color-border); } .slider.is-disabled .thumb { background: var(--color-text-disabled); } .slider.is-disabled .val { color: var(--color-text-disabled); }

/* toggle */
.toggle { appearance: none; border: 0; background: transparent; display: inline-flex; align-items: center; gap: var(--space-3); padding: var(--space-1); cursor: pointer; color: var(--color-text); font: var(--type-kicker); letter-spacing: var(--font-tracking-label); text-transform: uppercase; }
.toggle .trk { position: relative; width: calc(var(--space-7) + var(--space-3) - var(--border-control)); height: calc(var(--space-5) + var(--border-control)); transform: skewX(var(--shape-skew-read)); background: var(--color-track); box-shadow: inset 0 0 0 var(--border-control) var(--color-border); transition: background-color var(--duration-press); }
.toggle .knob { position: absolute; top: var(--space-1); left: var(--space-1); width: calc(var(--space-5) - var(--border-control)); height: calc(var(--space-4) + var(--border-control)); background: var(--color-text-muted); transition: left var(--duration-press), background-color var(--duration-press); }
.toggle[aria-checked="true"] .trk { background: var(--color-accent); box-shadow: none; }
.toggle[aria-checked="true"] .knob { left: calc(100% - var(--space-5) + var(--border-control) - var(--space-1)); background: var(--color-on-accent); }
.toggle:hover .trk, .toggle.is-hover .trk { box-shadow: inset 0 0 0 var(--border-control) var(--color-text); }
.toggle.is-pressed .knob { width: var(--space-5); }
.toggle:disabled, .toggle.is-disabled { cursor: not-allowed; color: var(--color-text-disabled); }
.toggle:disabled .trk, .toggle.is-disabled .trk { background: repeating-linear-gradient(-45deg, var(--color-surface-raised) 0 var(--space-1), var(--color-track) var(--space-1) calc(var(--space-1) + var(--border-control))); box-shadow: none; }
.toggle:disabled .knob, .toggle.is-disabled .knob { background: var(--color-border); }

/* segmented */
.seg { display: inline-flex; gap: var(--space-1); padding: var(--space-1); }
.seg button { appearance: none; border: 0; position: relative; height: var(--size-segment); padding: 0 var(--space-4); cursor: pointer; transform: skewX(var(--shape-skew-read)); background: var(--color-surface-raised); box-shadow: inset 0 0 0 var(--border-hairline) var(--color-border); color: var(--color-text-muted);
  font: var(--type-button); letter-spacing: var(--font-tracking-heading); text-transform: uppercase; }
.seg button > span { display: inline-block; transform: skewX(calc(var(--shape-skew-read) * -1)); }
.seg button:hover, .seg button.is-hover { color: var(--color-text); box-shadow: inset 0 0 0 var(--border-hairline) var(--color-text); }
.seg button.is-pressed { color: var(--color-on-accent); background: var(--color-accent-hi); box-shadow: none; }
.seg button[aria-checked="true"] { color: var(--color-on-accent); background: var(--color-accent); box-shadow: none; }
.seg button:disabled, .seg button.is-disabled { cursor: not-allowed; color: var(--color-text-disabled); background: repeating-linear-gradient(-45deg, var(--color-surface-raised) 0 var(--space-1), var(--color-track) var(--space-1) calc(var(--space-1) + var(--border-control))); box-shadow: none; }

/* list row + stepper */
.row { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--space-4); min-height: var(--size-row); width: 100%; padding: var(--space-2) var(--space-4) var(--space-2) var(--space-3); border-left: var(--border-strong) solid transparent; text-align: left; }
.row:hover, .row.is-hover { background: var(--color-surface-raised); }
.row.is-focus, .row:focus-within { background: var(--color-surface-raised); border-left-color: var(--color-focus); }
.row.is-disabled .row-name, .row.is-disabled .row-desc { color: var(--color-text-disabled); }
.row.is-empty .row-name { color: var(--color-text-muted); }
.row.is-loading { background: var(--color-surface-raised); }
.row.is-loading::after { content: ""; position: absolute; left: 0; bottom: 0; width: 45%; height: var(--border-strong); background: var(--color-accent); }
.row-ico { display: grid; place-items: center; width: calc(var(--space-6) + var(--space-2)); height: calc(var(--space-6) + var(--space-2)); background: var(--color-track); color: var(--color-accent-hi); transform: skewX(var(--shape-skew-read)); font: var(--type-button); }
.row-name { font: var(--type-button); letter-spacing: var(--font-tracking-enemy); text-transform: uppercase; }
.row-desc { font: var(--type-body); color: var(--color-text-muted); }
.stepper { display: inline-flex; align-items: center; gap: var(--space-1); }
.stepper button { appearance: none; border: 0; width: var(--size-stepper); height: var(--size-stepper); display: grid; place-items: center; cursor: pointer; transform: skewX(var(--shape-skew-read)); background: var(--color-track); color: var(--color-text); box-shadow: inset 0 0 0 var(--border-hairline) var(--color-border); font: var(--type-row); font-weight: var(--font-weight-bold); }
.stepper button:hover, .stepper button.is-hover { background: var(--color-accent); color: var(--color-on-accent); box-shadow: none; }
.stepper button.is-pressed { background: var(--color-accent-lo); color: var(--color-on-accent); box-shadow: none; }
.stepper button:disabled { cursor: not-allowed; color: var(--color-text-disabled); background: transparent; box-shadow: inset 0 0 0 var(--border-hairline) var(--color-track); }
.stepper output { min-width: calc(var(--size-stepper) * 1.5); text-align: center; font: var(--type-row); font-weight: var(--font-weight-bold); font-variant-numeric: tabular-nums; }
.stepper.is-error output { color: var(--color-danger); }
.stepper.is-error button:last-child { color: var(--color-danger); box-shadow: inset 0 0 0 var(--border-control) var(--color-danger); }
.stepper.is-empty output { color: var(--color-text-muted); }

/* key chips (M-alt1: slanted cut chips) */
.key { display: inline-block; vertical-align: middle; line-height: 0; filter: drop-shadow(var(--shadow-chip)); }
.key > span { display: grid; place-items: center; min-width: var(--size-chip); height: var(--size-chip); padding: 0 calc(var(--shape-cut-chip) + var(--space-1)); background: var(--color-chip); color: var(--color-chip-text);
  font: var(--type-key); letter-spacing: var(--type-key-tracking); text-transform: uppercase; clip-path: polygon(var(--shape-cut-chip) 0, 100% 0, calc(100% - var(--shape-cut-chip)) 100%, 0 100%); }
.key.held > span, .key.is-pressed > span { background: var(--color-accent); }
.key.off > span, .key.is-disabled > span { background: var(--color-chip-unavailable); }
.key.pad > span { width: calc(var(--size-chip) + var(--space-1) + var(--border-control)); min-width: 0; height: calc(var(--size-chip) + var(--space-1) + var(--border-control)); padding: 0; clip-path: polygon(30% 0, 70% 0, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0 70%, 0 30%); }
.key.bump > span { min-width: calc(var(--size-chip) * 2); clip-path: polygon(var(--space-2) 0, 100% 0, 100% 100%, 0 100%, 0 var(--space-2)); }
.key.bump.r > span { clip-path: polygon(0 0, calc(100% - var(--space-2)) 0, 100% var(--space-2), 100% 100%, 0 100%); }
.key.hollow > span { background: var(--color-frame); color: var(--color-text); }
.pos { display: inline-block; vertical-align: middle; width: var(--space-4); height: var(--space-4); margin-left: var(--space-1); }
.pos circle { fill: none; stroke: var(--color-text-muted); stroke-width: 1.5; }
.pos circle.on { fill: var(--color-text); stroke: var(--color-text); }

/* panel */
.panel { position: relative; max-width: var(--size-panel-w); padding: var(--space-5) var(--space-6); background: var(--color-surface); border-left: var(--border-bar) solid var(--color-accent); clip-path: polygon(0 0, calc(100% - var(--shape-cut-panel)) 0, 100% var(--shape-cut-panel), 100% 100%, 0 100%); }
.panel::before { content: ""; position: absolute; inset: 0 0 auto 0; height: calc(var(--space-7) * 2.5); pointer-events: none; background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--color-text) 4%, transparent) 0 var(--border-control), transparent var(--border-control) var(--space-3)); }
.panel .kicker { position: relative; font: var(--type-kicker); letter-spacing: var(--type-kicker-tracking); text-transform: uppercase; color: var(--color-accent); }
.panel .title { position: relative; margin: var(--space-1) 0 0; font: var(--type-title); letter-spacing: var(--type-title-tracking); text-transform: uppercase; }
.panel .body { position: relative; margin-top: var(--space-3); color: var(--color-text-muted); }
.panel .skel { display: block; height: var(--space-5); margin-top: var(--space-2); background: repeating-linear-gradient(-45deg, var(--color-surface-raised) 0 var(--space-2), var(--color-track) var(--space-2) calc(var(--space-2) + var(--border-control))); }
.banner { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--space-1) var(--space-4); margin-top: var(--space-3); padding: var(--space-3) var(--space-4); background: color-mix(in srgb, var(--color-danger) 14%, transparent); border-left: var(--border-bar) solid var(--color-danger); }
.banner .bang { display: grid; place-items: center; width: var(--size-stepper); height: var(--size-stepper); background: var(--color-danger); color: var(--color-on-accent); font: var(--type-title); font-size: var(--font-size-heading); transform: skewX(var(--shape-skew-read)); }
.banner b { display: block; font: var(--type-button); letter-spacing: var(--font-tracking-number); text-transform: uppercase; }
.scrim { padding: var(--space-5); background: linear-gradient(var(--color-scrim), var(--color-scrim)), url(references/bg/lock.jpg) center / cover; }

/* toast */
.toast { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 var(--space-3); align-items: center; width: var(--size-toast-w); max-width: 100%; padding: var(--space-3) var(--space-4) var(--space-3) var(--space-3); background: var(--color-surface); border-left: var(--border-bar) solid var(--tc, var(--color-mp)); box-shadow: 0 0 0 var(--border-hairline) var(--color-divider);
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - var(--shape-cut-toast)), calc(100% - var(--shape-cut-toast)) 100%, 0 100%); }
.toast .ico { grid-row: 1 / span 2; display: grid; place-items: center; width: calc(var(--space-6) - var(--space-1)); height: calc(var(--space-6) - var(--space-1)); background: var(--tc, var(--color-mp)); color: var(--color-on-accent); font: var(--type-button); transform: skewX(var(--shape-skew-read)); }
.toast b { font: var(--type-button); letter-spacing: var(--font-tracking-number); text-transform: uppercase; }
.toast span { font: var(--type-body); font-size: var(--font-size-key); color: var(--color-text-muted); }
.toast .timer { position: absolute; left: 0; right: 0; bottom: 0; height: var(--border-strong); background: var(--tc, var(--color-mp)); transform-origin: left; animation: timer var(--duration-toast) linear infinite; }
@keyframes timer { from { transform: scaleX(1); } to { transform: scaleX(0); } }
.toast.ok { --tc: var(--color-success); } .toast.warn { --tc: var(--color-warning); } .toast.err { --tc: var(--color-danger); } .toast.info { --tc: var(--color-mp); }

/* HUD frame and pieces (all cqw via tokens) */
.hud-frame { position: relative; container-type: inline-size; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: var(--color-bg) url(references/bg/lock.jpg) center / cover; }
.hud-frame.short { aspect-ratio: 16 / 3; background-position: center 82%; }
.hud-frame.tall { aspect-ratio: 16 / 6.4; background-position: center 18%; }
.hud-frame.golden { background-image: url(references/bg/golden.jpg); } .hud-frame.eclipse { background-image: url(references/bg/eclipse.jpg); } .hud-frame.neon { background-image: url(references/bg/neon.jpg); }
.hud-stage { position: absolute; inset: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-hud-3) calc(var(--space-hud-3) * 2); padding: var(--space-hud-edge); }
.hud-stage.end { justify-content: flex-end; } .hud-stage.top { align-items: flex-start; } .hud-stage.center { justify-content: center; }
.hud-cap { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-hud-1); }
.hud-cap > small { font: var(--type-caption); font-size: max(var(--font-size-floor), var(--font-size-caption)); letter-spacing: var(--type-caption-tracking); text-transform: uppercase; color: var(--color-text); text-shadow: var(--shadow-ink-outline); }
.hud-frame .key > span { height: var(--size-hud-chip); min-width: var(--size-hud-chip); padding: 0 calc(var(--space-hud-1) + var(--shape-cut-chip) / 2); font-size: max(var(--font-size-floor), var(--font-size-hud-key)); }
.hud-slot { display: flex; align-items: center; gap: var(--space-hud-2); width: var(--size-slot-w); height: var(--size-slot-h); padding: 0 var(--space-hud-3) 0 var(--space-hud-1); transform: skewX(var(--shape-skew-read)); background: var(--color-plate); border-left: var(--border-hud-bar) solid var(--color-mp); color: var(--color-text);
  font: var(--type-label); letter-spacing: var(--font-tracking-tag); text-transform: uppercase; white-space: nowrap; }
.hud-slot .cost { margin-left: auto; display: flex; align-items: center; gap: var(--space-hud-1); font: var(--type-number); font-variant-numeric: tabular-nums; color: var(--color-mp); }
.hud-slot .cost::before { content: ""; width: var(--space-hud-2); height: var(--space-hud-2); background: currentColor; transform: rotate(45deg) scale(.8); }
.hud-slot.casting { background: linear-gradient(90deg, var(--color-mp), var(--color-cast-hi)); color: var(--color-on-accent); border-left-color: var(--color-trail); box-shadow: 0 0 var(--space-hud-3) var(--color-mp); }
.hud-slot.casting .cost { color: var(--color-on-accent); }
.hud-slot.unaffordable { background: repeating-linear-gradient(-45deg, var(--color-plate) 0 var(--space-hud-2), var(--color-track) var(--space-hud-2) calc(var(--space-hud-2) + var(--space-hud-1) / 2)); color: var(--color-text-unavailable); border-left-color: var(--color-border); }
.hud-slot.unaffordable .key > span { background: var(--color-text-unavailable); }
.hud-slot.unaffordable .cost { color: var(--color-danger); }
.hud-slot.denied { border-left-color: var(--color-danger); background: linear-gradient(90deg, color-mix(in srgb, var(--color-danger) 45%, transparent), var(--color-plate) 70%); box-shadow: 0 0 0 max(1px, var(--border-frame)) var(--color-danger), 0 0 var(--space-hud-3) var(--color-danger); animation: denied var(--duration-flash) infinite; }
.hud-slot.denied .cost { padding: 0 var(--space-hud-1); background: var(--color-danger); color: var(--color-on-accent); }
@keyframes denied { 0% { translate: 0 0; filter: brightness(1.8); } 6% { translate: calc(var(--space-hud-1) * -1) 0; } 12% { translate: var(--space-hud-1) 0; } 18% { translate: 0 0; filter: none; } 100% { translate: 0 0; } }
.hud-slot.empty { background: color-mix(in srgb, var(--color-plate) 65%, transparent); border-left-color: var(--color-frame); box-shadow: inset 0 0 0 max(1px, var(--border-frame)) var(--color-frame); color: var(--color-text-muted); }
.hud-slot.empty .name { font: var(--type-caption); font-size: max(var(--font-size-floor), var(--font-size-meta)); letter-spacing: var(--type-caption-tracking); }
.hud-vit { display: grid; grid-template-columns: auto auto auto; align-items: center; justify-items: end; gap: var(--space-hud-2); }
.hud-vit > .hud-num, .hud-vit > .hud-fkey { justify-self: start; }
.hud-bar { position: relative; width: var(--size-hp-w); height: var(--size-hp-h); transform: skewX(var(--shape-skew-fill)); background: var(--color-bar-track); box-shadow: 0 0 0 max(1px, var(--border-frame)) var(--color-ink), inset 0 0 0 max(1px, var(--border-frame)) var(--color-frame); }
.hud-bar i { position: absolute; inset: 0; transform-origin: right center; transform: scaleX(var(--v, 1)); }
.hud-bar .trail { transform: scaleX(var(--g, 1)); background: var(--color-trail); box-shadow: 0 0 var(--space-hud-2) var(--color-trail-glow); }
.hud-bar.hp .fill { background: linear-gradient(90deg, var(--color-accent-lo), var(--color-accent) 40%, var(--color-accent-hi)); box-shadow: var(--shadow-glow-bar); }
.hud-bar.mp { width: var(--size-mp-w); height: var(--size-mp-h); }
.hud-bar.mp .fill { background: linear-gradient(90deg, var(--color-mp-lo), var(--color-mp)); }
.hud-bar.enemy { width: var(--size-enemy-w); height: var(--size-enemy-h); }
.hud-bar.enemy i { transform-origin: left center; }
.hud-bar.enemy .fill { background: linear-gradient(90deg, var(--color-danger-lo), var(--color-danger) 55%, var(--color-danger-hi)); }
.hud-bar.enemy::after { content: ""; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 calc(10% - var(--border-frame)), var(--color-ink) calc(10% - var(--border-frame)) 10%); }
.hud-frame .hilt { display: block; width: var(--border-hud-bar); height: calc(var(--size-hud-chip) + var(--space-hud-1)); background: var(--color-trail); transform: skewX(var(--shape-skew-hilt)); box-shadow: 0 0 0 max(1px, var(--border-frame)) var(--color-ink), var(--border-ink) var(--border-ink) 0 var(--color-ink); }
.hud-frame .hilt.sm { height: var(--size-slot-h); height: calc(var(--size-hud-chip) - var(--space-hud-1)); }
.hud-num { display: flex; align-items: flex-end; gap: var(--space-hud-1); }
.hud-num b { font: var(--type-hp); font-variant-numeric: var(--type-hp-numeric); text-shadow: var(--shadow-ink-outline); }
.hud-num > span { display: flex; flex-direction: column; gap: calc(var(--space-hud-1) / 2); }
.hud-num small { font: var(--type-caption); font-size: max(var(--font-size-floor), var(--font-size-meta)); letter-spacing: var(--font-tracking-number); text-shadow: var(--shadow-ink-outline); }
.hud-num small + small { color: var(--color-text-muted); letter-spacing: 0; }
.hud-num.mp b { font-size: var(--font-size-mp); color: var(--color-mp); }
.hud-num.zero b { color: var(--color-text-muted); }
.hud-surge { display: flex; gap: var(--space-hud-1); }
.hud-surge i { width: var(--size-cell-w); height: var(--size-mp-h); transform: skewX(var(--shape-skew-fill)); background: var(--color-bar-track); box-shadow: 0 0 0 max(1px, var(--border-frame)) var(--color-ink), inset 0 0 0 max(1px, var(--border-frame)) var(--color-frame); }
.hud-surge i.on { background: var(--color-surge); box-shadow: var(--shadow-glow-surge); }
.hud-fkey { display: flex; align-items: center; gap: var(--space-hud-1); font: var(--type-caption); font-size: max(var(--font-size-floor), var(--font-size-meta)); letter-spacing: var(--type-caption-tracking); text-transform: uppercase; text-shadow: var(--shadow-ink-outline); }
.hud-fkey.charging { color: var(--color-text-muted); }
.hud-fkey.charging .key > span { background: var(--color-chip-unavailable); }
.hud-fkey.ready .key { filter: drop-shadow(var(--shadow-chip)) drop-shadow(0 0 var(--space-hud-2) var(--color-surge)); }
.hud-fkey.surging { color: var(--color-surge); }
.hud-fkey.surging .key > span { background: var(--color-surge); }
.surging .hud-surge i.on, .surging .hud-fkey .key { animation: pulse var(--duration-pulse) infinite alternate; }
@keyframes pulse { to { filter: brightness(1.5); } }
.hud-enemy { display: flex; flex-direction: column; align-items: center; gap: var(--space-hud-1); width: var(--size-enemy-w); }
.hud-enemy .nmrow { display: flex; align-items: center; justify-content: center; gap: var(--space-hud-2); max-width: 100%; }
.hud-enemy .nm { min-width: 0; padding: 0 var(--space-hud-1); font: var(--type-enemy); letter-spacing: var(--type-enemy-tracking); text-transform: uppercase; text-align: center; text-shadow: var(--shadow-ink-outline); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.hud-enemy .pct { flex: none; font: var(--type-number); font-variant-numeric: tabular-nums; text-shadow: var(--shadow-ink-outline); }
.hud-enemy .lock { flex: none; width: var(--size-hud-chip); height: var(--size-hud-chip); }
.hud-enemy .tag { font: var(--type-caption); font-size: max(var(--font-size-floor), var(--font-size-caption)); letter-spacing: var(--type-caption-tracking); text-transform: uppercase; color: var(--color-on-accent); background: var(--color-react); padding: 0 var(--space-hud-2); transform: skewX(var(--shape-skew-read)); }
.hud-enemy.none .nmrow { padding: var(--space-hud-1) var(--space-hud-3); font: var(--type-caption); font-size: max(var(--font-size-floor), var(--font-size-meta)); letter-spacing: var(--type-caption-tracking); text-transform: uppercase; text-shadow: var(--shadow-ink-outline); border-bottom: max(1px, var(--border-frame)) dashed var(--color-text-muted); }
.hud-react { display: inline-flex; align-items: center; gap: var(--space-hud-2); padding: var(--space-hud-1) calc(var(--space-hud-3) * 2) var(--space-hud-1) var(--space-hud-1); transform: skewX(var(--shape-skew-read)); background: linear-gradient(90deg, var(--color-react) 55%, transparent); animation: pulse var(--duration-pulse-slow) ease-in-out infinite alternate; }
.hud-react .key { filter: drop-shadow(var(--shadow-chip)) drop-shadow(0 0 max(1px, var(--border-frame)) var(--color-ink)); }
.hud-react b { font: var(--type-label); font-size: var(--font-size-react); font-weight: var(--font-weight-black); font-style: italic; letter-spacing: var(--font-tracking-number); text-transform: uppercase; color: var(--color-text); text-shadow: var(--shadow-ink-outline); }
.hud-style { display: flex; flex-direction: column; align-items: flex-end; }
.hud-style .rtop { display: flex; align-items: flex-end; }
.hud-style .rside { position: relative; z-index: 3; display: flex; flex-direction: column; align-items: flex-end; gap: var(--space-hud-3); margin: 0 var(--space-hud-3) var(--space-hud-3) 0; max-width: calc(var(--size-gauge-w) + var(--space-hud-edge)); }
.hud-style .word { padding: 0 var(--space-hud-1); font: var(--type-word); letter-spacing: var(--type-word-tracking); text-transform: uppercase; text-align: right; text-shadow: var(--shadow-ink-outline), var(--border-hud-bar) 0 0 var(--color-chroma-right), calc(var(--border-hud-bar) * -1) 0 0 var(--color-chroma-left); }
.hud-style .gauge { position: relative; width: var(--size-gauge-w); height: var(--size-gauge-h); transform: skewX(var(--shape-skew-fill)); background: var(--color-bar-track); box-shadow: 0 0 0 max(1px, var(--border-frame)) var(--color-ink); }
.hud-style .gauge i { position: absolute; inset: 0; transform-origin: right center; transform: scaleX(var(--v, 0)); background: linear-gradient(90deg, var(--color-surge), var(--color-accent)); }
.hud-style .gauge i.g { transform: scaleX(var(--g, 0)); background: var(--color-frame); }
.hud-style .rankbox { position: relative; filter: drop-shadow(var(--border-ink) 0 0 var(--color-ink)) drop-shadow(calc(var(--border-ink) * -1) 0 0 var(--color-ink)) drop-shadow(0 var(--border-ink) 0 var(--color-ink)) drop-shadow(0 calc(var(--border-ink) * -1) 0 var(--color-ink)) drop-shadow(var(--shadow-rank-offset)); }
.hud-style .rankL { position: relative; font: var(--type-rank); padding: 0 var(--space-hud-2) 0 var(--space-hud-1); }
.hud-style.r3 .rankL { font: var(--type-rank-3); letter-spacing: var(--type-rank-3-tracking); }
.hud-style.r3 .word { font-size: var(--font-size-word-3); }
.hud-style .rankL .sz { display: block; visibility: hidden; white-space: nowrap; }
.hud-style .rankL .h { position: absolute; inset: 0; padding: inherit; white-space: nowrap; z-index: 2; background: linear-gradient(170deg, var(--color-white) 22%, var(--color-rank-gold) 42%, var(--color-accent) 64%, var(--color-chroma-left)); -webkit-background-clip: text; background-clip: text; color: transparent; }
.hud-style .rankL .top { transform: translate(calc(var(--space-hud-1) * -1.3), calc(var(--space-hud-1) * -1)); }
.hud-style .rankL .bot { transform: translate(calc(var(--space-hud-1) * .4), calc(var(--space-hud-1) * .6)); }
.hud-style .rankL .cut { position: absolute; display: block; transform-origin: 0 50%; z-index: 3; }
.hud-style .rankL .cut > i { position: absolute; inset: 0; background: var(--color-accent); clip-path: polygon(0 42%, 100% 0, 100% 100%, 0 58%); }
.hud-style .combo { display: flex; align-items: baseline; gap: var(--space-hud-2); margin: var(--space-hud-1) var(--space-hud-3) 0 0; }
.hud-style .combo b { font: var(--type-count); font-variant-numeric: tabular-nums; text-shadow: var(--shadow-ink-outline), var(--shadow-hit-offset); }
.hud-style .combo span { font: var(--type-label); font-size: var(--font-size-hits-label); letter-spacing: var(--font-tracking-hits); text-transform: uppercase; color: var(--color-hit-label); text-shadow: var(--shadow-ink-outline); }
.hud-style .combo2 { display: flex; align-items: baseline; gap: var(--space-hud-2); margin: var(--space-hud-1) var(--space-hud-3) 0 0; }
.hud-style .combo2 b { font: var(--type-number); font-size: var(--font-size-combo); font-variant-numeric: tabular-nums; text-shadow: var(--shadow-ink-outline); }
.hud-style .combo2 span { font: var(--type-caption); font-size: max(var(--font-size-floor), var(--font-size-caption)); letter-spacing: var(--type-caption-tracking); text-transform: uppercase; color: var(--color-text-muted); text-shadow: var(--shadow-ink-outline); }
.fspec { position: relative; width: 420px; max-width: 100%; height: 200px; overflow: hidden; }
.fspec .tgt { position: absolute; left: 90px; top: 55px; width: 240px; height: 90px; display: grid; place-items: center; background: var(--color-surface-raised); box-shadow: inset 0 0 0 var(--border-control) var(--color-border); font: var(--type-button); letter-spacing: var(--type-button-tracking); }
.fspec .br { position: absolute; left: 72px; top: 37px; width: 276px; height: 126px; --a: calc(var(--focus-arm) * 3); --w: calc(var(--border-strong) * 3); box-shadow: inset 0 0 0 var(--border-strong) color-mix(in srgb, var(--color-focus) 45%, transparent);
  background: linear-gradient(var(--color-focus) 0 0) left top / var(--a) var(--w), linear-gradient(var(--color-focus) 0 0) left top / var(--w) var(--a), linear-gradient(var(--color-focus) 0 0) right top / var(--a) var(--w), linear-gradient(var(--color-focus) 0 0) right top / var(--w) var(--a),
    linear-gradient(var(--color-focus) 0 0) left bottom / var(--a) var(--w), linear-gradient(var(--color-focus) 0 0) left bottom / var(--w) var(--a), linear-gradient(var(--color-focus) 0 0) right bottom / var(--a) var(--w), linear-gradient(var(--color-focus) 0 0) right bottom / var(--w) var(--a); background-repeat: no-repeat; }
.fspec .dim { position: absolute; font: var(--type-kicker); letter-spacing: 0; color: var(--color-focus); white-space: nowrap; }

/* narrow windows (the page itself) */
.top > div { min-width: 0; }
.seg { flex-wrap: wrap; }
@media (max-width: 800px) {
  .tbl { table-layout: fixed; } .tbl th, .tbl td { overflow-wrap: anywhere; }
  .slider .track { width: calc(var(--size-control) * 2); }
  .statesgrid .c { overflow: hidden; }
  .top h1 { font-size: var(--font-size-title); }
}

/* reduced motion */
.rm *, .rm *::before, .rm *::after { animation: none !important; transition: none !important; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`;

/* ---------------- data ---------------- */
function load() {
  const tokens = readJson(resolve(DESIGN, "tokens.json"));
  const comps = readJson(resolve(DESIGN, "components.json"));
  return { tokens, comps, map: flatten(tokens) };
}
const refOf = s => (typeof s === "string" && /^\{.+\}$/.test(s) ? s.slice(1, -1) : null);
const colorAt = (map, ref, area, backdrop) => {
  const raw = resolvePath(map, ref, area); const c = parseColor(raw); if (!c) return null;
  return c.a < 1 ? over(c, parseColor(resolvePath(map, backdrop, area))) : c;
};

/* ---------------- renderers ---------------- */
const LABEL = { primary: "Resume", secondary: "Defaults", danger: "Quit" };
const posSvg = i => `<svg class="pos" viewBox="0 0 14 14" aria-hidden="true">${[[7, 2.5], [2.5, 7], [11.5, 7], [7, 11.5]].map(([x, y], j) => `<circle${[3, 2, 1, 0][i] === j ? ' class="on"' : ""} cx="${x}" cy="${y}" r="2"/>`).join("")}</svg>`;
const key = (k, cls = "") => `<kbd class="key ${cls}"><span>${k}</span></kbd>`;
const LOCK = `<svg class="lock" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5L18.5 10 10 18.5 1.5 10z" fill="none" stroke="var(--color-reticle)" stroke-width="2.4"/><path d="M10 6.5l3.5 3.5-3.5 3.5-3.5-3.5z" fill="var(--color-react)"/></svg>`;
const MENU = {
  button: (v, s) => `<button class="btn ${v} focusable ${STATE_CLASS[s]}" tabindex="-1"${s === "disabled" ? " disabled" : ""}><span>${s === "loading" ? `Saving <i class="ld"></i>` : LABEL[v]}</span></button>`,
  tab: (v, s) => v === "selected" ? `<div class="tabs"><button class="tab focusable" aria-selected="true" tabindex="-1"><span>HUD</span></button></div>` : `<div class="tabs"><button class="tab focusable ${STATE_CLASS[s]}" tabindex="-1"${s === "disabled" ? " disabled" : ""}><span>Audio</span></button></div>`,
  slider: (v, s) => `<div class="slider focusable ${STATE_CLASS[s]}" style="--v:75%"><span class="chev">‹</span><span class="track"><span class="fill"></span><span class="ref"></span><span class="thumb"></span></span><span class="chev">›</span><output class="val">150%</output></div>`,
  toggle: (v, s) => `<button class="toggle focusable ${STATE_CLASS[s]}" role="switch" aria-checked="${v === "on"}" tabindex="-1"${s === "disabled" ? " disabled" : ""}><span class="trk"><span class="knob"></span></span><span class="st">${v === "on" ? "On" : "Off"}</span></button>`,
  segmented: (v, s) => `<div class="seg"><button aria-checked="${v === "selected"}" tabindex="-1"${s === "disabled" ? " disabled" : ""}><span>Stack</span></button>${v === "selected" ? "" : `<button class="focusable ${STATE_CLASS[s]}" aria-checked="false" tabindex="-1"${s === "disabled" ? " disabled" : ""}><span>Cells</span></button>`}</div>`,
  "list-row": (v, s) => v === "stepper"
    ? `<div class="stepper ${STATE_CLASS[s]}"><button tabindex="-1"${s === "empty" ? " disabled" : ""}>–</button><output>${s === "error" ? 20 : s === "empty" ? 0 : 6}</output><button class="${s === "hover" ? "is-hover" : ""}" tabindex="-1">+</button></div>`
    : `<div class="row ${v === "row" ? "focusable " + STATE_CLASS[s] : ""}"><span class="row-ico">◆</span><div><div class="row-name">${s === "empty" ? "Gunner" : "Imp swarm"}</div><div class="row-desc">${s === "loading" ? "Spawning 6…" : s === "empty" ? "Count 0: not spawned." : "Fast melee."}</div></div></div>`,
  "key-chip": (v, s) => v === "gamepad" ? `<span class="row-flex">${["A", "B", "X", "Y"].map((k, i) => key(k, "pad") + posSvg(i)).join("")}${key("LB", "bump l")}${key("RB", "bump r")}</span>`
    : key("Shift", s === "pressed" ? "held" : s === "disabled" ? "off" : ""),
  panel: (v, s) => v === "kicker" ? `<div class="panel"><div class="kicker">Paused · Sandbox</div></div>` : `<section class="panel" style="width:100%"><div class="kicker">Paused</div><h3 class="title" style="font-size:var(--font-size-heading)">Settings</h3>${s === "loading" ? '<span class="skel"></span><span class="skel" style="width:60%"></span>' : s === "error" ? '<div class="banner"><span class="bang">!</span><div><b>Could not save</b></div></div>' : s === "empty" ? '<p class="body">The arena is empty.</p>' : '<p class="body">Screen shake 150%</p>'}</section>`,
  toast: (v) => v === "body" ? "" : `<div class="toast ${{ success: "ok", warning: "warn", error: "err", info: "info" }[v]}"><span class="ico">${{ success: "✓", warning: "!", error: "×", info: "i" }[v]}</span><b>${{ success: "Settings saved", warning: "Unsaved changes", error: "Could not save", info: "Arena reset" }[v]}</b><span>${{ success: "Applies on the next hit.", warning: "Leave now and they reset.", error: "Storage is blocked.", info: "12 enemies spawned." }[v]}</span><i class="timer"></i></div>`,
  "focus-ring": () => `<button class="btn secondary focusable is-focus" tabindex="-1"><span>Restore defaults</span></button>`
};
const HUD = {
  "deck-slot": () => `<div class="hud-frame short"><div class="hud-stage">${[
    ["Ready", `<div class="hud-slot">${key("1")}<span class="name">Fire</span><span class="cost">6</span></div>`],
    ["Casting (pressed)", `<div class="hud-slot casting">${key("2")}<span class="name">Ice</span><span class="cost">8</span></div>`],
    ["Not enough MP", `<div class="hud-slot unaffordable">${key("3")}<span class="name">Thunder</span><span class="cost">18</span></div>`],
    ["Pressed without MP", `<div class="hud-slot denied">${key("4")}<span class="name">Heal</span><span class="cost">16</span></div>`],
    ["Empty", `<div class="hud-slot empty">${key("4", "hollow")}<span class="name">Empty</span></div>`]
  ].map(([c, h]) => `<div class="hud-cap"><small>${c}</small>${h}</div>`).join("")}</div></div>`,
  bar: () => `<div class="hud-frame tall"><div class="hud-stage top" style="justify-content:space-between">
    <div class="hud-cap"><small>Enemy · staggered</small><div class="hud-enemy"><div class="nmrow">${LOCK}<span class="nm">Training Dummy</span><span class="pct">64%</span></div><div class="hud-bar enemy" style="--v:.64;--g:.71"><i class="trail"></i><i class="fill"></i></div><span class="tag">Stagger</span></div></div>
    <div class="hud-cap"><small>Enemy · no target</small><div class="hud-enemy none"><div class="nmrow">No target ${key("RMB")} lock on</div></div></div>
    <div class="hud-cap"><small>HP · MP · Surge ready</small><div class="hud-vit"><div class="hud-bar hp" style="--v:.62;--g:.84"><i class="trail"></i><i class="fill"></i></div><i class="hilt"></i><div class="hud-num"><b>620</b><span><small>HP</small><small>/1,000</small></span></div>
      <div class="hud-bar mp" style="--v:.23"><i class="fill"></i></div><i class="hilt sm"></i><div class="hud-num mp"><b>14</b><span><small>MP</small><small>/60</small></span></div>
      <div class="hud-surge">${Array.from({ length: 10 }, (_, i) => `<i class="${i < 6 ? "on" : ""}"></i>`).join("")}</div><i class="hilt sm"></i><div class="hud-fkey ready">${key("F")}<span>Surge</span></div></div></div>
    <div class="hud-cap"><small>0 MP · Surge charging</small><div class="hud-vit"><div class="hud-bar mp" style="--v:0"><i class="fill"></i></div><i class="hilt sm"></i><div class="hud-num mp zero"><b>0</b><span><small>MP</small><small>/60</small></span></div>
      <div class="hud-surge"><i class="on"></i>${"<i></i>".repeat(9)}</div><i class="hilt sm"></i><div class="hud-fkey charging">${key("F")}<span>Surge</span></div></div></div>
    <div class="hud-cap surging"><small>Surging</small><div class="hud-vit"><div class="hud-surge">${'<i class="on"></i>'.repeat(10)}</div><i class="hilt sm"></i><div class="hud-fkey surging">${key("F")}<span>Surging</span></div></div></div>
  </div></div>`,
  "style-section": () => `<div class="hud-frame tall"><div class="hud-stage top end" style="gap:var(--space-hud-edge)"><div class="hud-style" data-rank="SSS" data-word="Sunset Sky Shatter" data-hits="108" data-dmg="12,480" data-pts="+48,900"></div><div class="hud-style" data-rank="A" data-word="Aurora" data-hits="27" data-dmg="3,412" data-pts="+8,450"></div></div></div>`,
  "reaction-prompt": () => `<div class="hud-frame short"><div class="hud-stage"><span class="hud-react">${key("E")}<b>Counter</b></span><span class="hud-react">${key("E")}<b>Surge Finale</b></span></div></div>`,
  toast: () => `<div class="row-flex">${["success", "warning", "error", "info"].map(v => MENU.toast(v)).join("")}</div>`,
  "key-chip": () => `<div class="card"><div class="row-flex">${[["Default", key("Shift") + key("Tab") + key("E") + key("F") + key("1") + key("Esc") + key("RMB")], ["Held", key("Shift", "held")], ["Unavailable", key("3", "off")], ["Gamepad", MENU["key-chip"]("gamepad")]].map(([c, h]) => `<div style="display:grid;gap:var(--space-2)"><span class="kick" style="color:var(--color-text-muted)">${c}</span><span class="row-flex" style="gap:var(--space-2)">${h}</span></div>`).join("")}</div></div><div class="hud-frame short" style="margin-top:var(--space-3)"><div class="hud-stage">${key("Shift", "held")}${key("Tab")}${key("E")}${key("F")}${key("A", "pad")}${key("LB", "bump l")}</div></div>`
};

/* ---------------- sections ---------------- */
function contrastRows(map, comps, id, c) {
  const cfg = comps.contrast, areas = cfg.areas, rows = [];
  for (const [vn, v] of Object.entries(c.variants || {})) for (const [sn, st] of Object.entries(v.states || {})) {
    const pairs = [];
    if (st.text && st.background) pairs.push({ part: "text", fg: refOf(st.text), bg: refOf(st.background), min: st.textSize === "large" ? cfg.wcag.large : cfg.wcag.normal, apcaMin: st.textSize === "large" ? cfg.apcaWarn.large : cfg.apcaWarn.normal });
    for (const u of st.ui || []) if (!u.decorative) pairs.push({ part: u.part, fg: refOf(u.color), bg: refOf(u.against), min: cfg.wcag.ui, apcaMin: cfg.apcaWarn.ui });
    for (const p of pairs) {
      let worst = Infinity, worstA = Infinity, where = "";
      for (const a of areas) {
        const bgc = colorAt(map, p.bg, a, refOf(cfg.backdrop)), fgc0 = parseColor(resolvePath(map, p.fg, a));
        if (!bgc || !fgc0) continue;
        const fgc = fgc0.a < 1 ? over(fgc0, bgc) : fgc0;
        const r = wcag(fgc, bgc), l = Math.abs(apca(fgc, bgc));
        if (r < worst) { worst = r; where = a; } worstA = Math.min(worstA, l);
      }
      rows.push({ vn, sn, ...p, worst, worstA, where, exempt: st.exempt });
    }
  }
  return rows;
}
function componentSection(map, comps, id, c) {
  const variants = Object.entries(c.variants || {});
  let states;
  if (HUD[id]) states = HUD[id]();
  // Components registered from product code (no drawing here yet): point at their implementation.
  else if (!MENU[id]) states = `<p class="muted">Not drawn in this guide yet. Reference implementation: <code>${esc(c.implementation || "product code")}</code>.</p>`;
  else {
    const naAll = c.na || {};
    states = `<div class="statesgrid"><span class="corner"></span>${STATES.map(s => `<span class="hd">${s}</span>`).join("")}${variants.map(([vn, v]) => {
      const na = { ...naAll, ...(v.na || {}) };
      return `<span class="rl">${vn}</span>${STATES.map(s => `<div class="c" data-s="${s}">${v.states?.[s] ? MENU[id](vn, s) : `<span class="na">${esc(na[s] || "not a state of this variant")}</span>`}</div>`).join("")}`;
    }).join("")}</div>`;
    if (id === "focus-ring") states = `<div class="row-flex"><div class="fspec"><div class="br"></div><div class="tgt">TARGET</div><span class="dim" style="left:72px;top:14px">arm · focus.arm · border.strong thick</span><span class="dim" style="left:352px;top:40px">focus.offset</span><span class="dim" style="left:120px;top:172px">1 px inner line at 45%</span></div>
      <div class="row-flex">${MENU.button("primary", "focus")}${MENU.tab("default", "focus")}${MENU.slider("default", "focus")}<div style="width:340px;background:var(--color-surface)">${MENU["list-row"]("row", "focus")}</div></div></div>`;
  }
  const rows = contrastRows(map, comps, id, c);
  const table = rows.length ? `<table class="tbl" style="margin-top:var(--space-3)"><thead><tr><th>Variant · state</th><th>Pair</th><th>Min</th><th>Worst WCAG (area)</th><th>Worst APCA Lc</th></tr></thead><tbody>${rows.map(r => `<tr><td>${r.vn} · ${r.sn}</td><td>${esc(r.part)}: <code>${r.fg}</code> on <code>${r.bg}</code></td><td>${r.exempt ? "exempt" : r.min + ":1"}</td><td class="${r.exempt ? "" : r.worst >= r.min ? "pass" : "fail"}">${r.worst.toFixed(2)}:1 <span class="muted">(${r.where})</span></td><td class="${r.exempt ? "" : r.worstA >= r.apcaMin ? "pass" : "warnc"}">${r.worstA.toFixed(0)}</td></tr>`).join("")}</tbody></table>` : "";
  const toks = Object.entries(c.tokens || {}).map(([k, v]) => `<span>${k} <b>${esc(v)}</b></span>`).join("");
  return `<article class="cmp" id="cmp-${id}"><h3><span class="id">${c.id}</span>${esc(c.name)} <code>${(c.selectors || []).join(" ")}</code></h3><p>${esc(c.anatomy || "")}</p><div class="chips-meta">${toks}<span>layer <b>${c.layer}</b></span><span>reference <b>${esc(c.reference || "")}</b></span></div>
    ${states}${table}
    <div class="wr"><div><span class="lab">Right</span><div class="ex">${c.examples?.right?.html || ""}</div><p>${esc(c.examples?.right?.note || "")}</p></div><div class="bad"><span class="lab">Wrong</span><div class="ex">${c.examples?.wrong?.html || ""}</div><p>${esc(c.examples?.wrong?.note || "")}</p></div></div></article>`;
}
function colorSection(map, tokens) {
  const areas = tokens.$extensions.areas;
  const prims = [...map.values()].filter(t => t.type === "color" && typeof t.value === "string" && !t.value.startsWith("{"));
  const roles = [...map.values()].filter(t => t.type === "color" && typeof t.value === "string" && t.value.startsWith("{") && !t.path.startsWith("color.area."));
  const surf = parseColor(resolvePath(map, "color.surface")), lamp = parseColor(resolvePath(map, "color.scene.lamp"));
  const ratio = (p, a) => { let c = parseColor(resolvePath(map, p, a)); if (c.a < 1) c = over(c, lamp); return wcag(c, surf).toFixed(1); };
  return `<div class="grid-sw">${prims.map(t => `<div class="sw"><i style="background:var(${cssVar(t.path)})"></i><b>${t.path.replace("color.", "")}</b><span><code>var(${cssVar(t.path)})</code></span><span>${t.value} · ${ratio(t.path)}:1 on surface${t.decorative ? " · decorative" : ""}</span><span>${esc(t.description)}</span></div>`).join("")}</div>
  <table class="tbl" style="margin-top:var(--space-5)"><thead><tr><th>Role</th><th>Token</th><th>References</th><th>Plaza · Neon · Golden · Eclipse</th><th>On surface</th><th>Use</th></tr></thead><tbody>${roles.map(t => `<tr><td><b>${t.path.replace("color.", "")}</b>${t.decorative ? ' <span class="muted">decorative</span>' : ""}</td><td><code>var(${cssVar(t.path)})</code></td><td><code>${t.value}</code></td><td><span class="areas">${areas.map(a => `<i data-area="${a}" style="background:var(${cssVar(t.path)})" title="${a}"></i>`).join("")}</span></td><td>${[...new Set(areas.map(a => ratio(t.path, a)))].join(" / ")}:1</td><td class="muted">${esc(t.description)}</td></tr>`).join("")}</tbody></table>`;
}
function typeSection(map) {
  const types = [...map.values()].filter(t => t.type === "typography");
  const fam = [...map.values()].filter(t => t.type === "fontFamily");
  return `<div class="row-flex" style="margin-bottom:var(--space-3)">${fam.map(f => `<span class="card" style="padding:var(--space-2) var(--space-4)"><b style="font-family:var(${cssVar(f.path)});font-size:var(--font-size-heading)">${f.value[0]}</b> <span class="muted">${esc(f.description)}</span></span>`).join("")}</div>
  <div class="cq">${types.map(t => { const r = resolveValue(map, t.value); const cls = "t-" + t.path.split(".").pop();
    return `<div class="type-row"><div><span class="id">${t.path.split(".").pop()}</span><div class="muted" style="font:var(--type-kicker);letter-spacing:0;margin-top:var(--space-1)">${esc(t.description)} · ${r.fontFamily[0]} ${r.fontWeight}${r.fontStyle === "italic" ? " italic" : ""} · ${r.fontSize} / ${r.lineHeight} · ${r.letterSpacing}${r.numeric === "tabular-nums" ? " · tabular" : ""}</div></div><div class="sample ${cls}">${esc(t.ext.sample || "Sample")}</div></div>`; }).join("")}</div>`;
}
function typeUtilities(map) {
  return [...map.values()].filter(t => t.type === "typography").map(t => { const b = cssVar(t.path); return `.t-${t.path.split(".").pop()} { font: var(${b}); letter-spacing: var(${b}-tracking); text-transform: var(${b}-transform); font-variant-numeric: var(${b}-numeric); }`; }).join("\n");
}
function scaleSection(map) {
  const row = (t, demo) => `<div class="scale-row"><div class="nm"><b>${t.path}</b><code>var(${cssVar(t.path)})</code></div><div>${demo}</div><div class="v">${Array.isArray(t.value) ? (typeof t.value[0] === "object" ? `composite, ${t.value.length} layers` : t.value.join(", ")) : typeof t.value === "object" ? "composite" : t.value}${t.description ? `<br><span class="muted">${esc(t.description)}</span>` : ""}</div></div>`;
  const pick = pre => [...map.values()].filter(t => t.path.startsWith(pre));
  const dimBar = t => /cqw$/.test(String(resolvePath(map, t.path))) ? `<div class="cq" style="width:100%"><i class="bar-demo" style="width:var(${cssVar(t.path)})"></i></div>` : `<i class="bar-demo" style="width:var(${cssVar(t.path)})"></i>`;
  const out = [];
  out.push(`<h3 class="kick" style="margin:var(--space-4) 0 var(--space-2)">Spacing (S1, S2)</h3>` + pick("space.").map(t => row(t, dimBar(t))).join(""));
  out.push(`<h3 class="kick" style="margin:var(--space-5) 0 var(--space-2)">Radius, skew and cuts (S3, S4)</h3>` + pick("radius.").map(t => row(t, `<i class="box-demo" style="border-radius:var(${cssVar(t.path)})"></i>`)).join("") + pick("shape.skew").map(t => row(t, `<i class="box-demo" style="transform:${t.path.endsWith("cut") ? "rotate" : "skewX"}(var(${cssVar(t.path)}));${t.path.endsWith("cut") ? "height:var(--space-2);background:var(--color-accent);box-shadow:none" : ""}"></i>`)).join("") + pick("shape.cut").map(t => row(t, `<i class="box-demo" style="clip-path:polygon(0 0, calc(100% - var(${cssVar(t.path)})) 0, 100% var(${cssVar(t.path)}), 100% 100%, 0 100%);background:var(--color-border)"></i>`)).join(""));
  out.push(`<h3 class="kick" style="margin:var(--space-5) 0 var(--space-2)">Borders, outline and focus (S5)</h3>` + pick("border.").map(t => row(t, `<i class="box-demo" style="box-shadow:inset 0 0 0 max(1px, var(${cssVar(t.path)})) var(--color-accent);${/cqw/.test(t.value) ? "" : ""}"></i>`)).join("") + pick("focus.").map(t => row(t, dimBar(t))).join(""));
  out.push(`<h3 class="kick" style="margin:var(--space-5) 0 var(--space-2)">Shadows and glows (S6)</h3><div class="cq">` + pick("shadow.").map(t => row(t, t.path.endsWith("ink-outline") || t.path.endsWith("hit-offset") ? `<div class="hud-frame short golden" style="aspect-ratio:auto;height:var(--space-7);width:calc(var(--space-7) * 3)"><div class="hud-stage"><b style="font:var(--type-count);font-size:var(--space-6);color:var(--color-text);text-shadow:var(${cssVar(t.path)})">27</b></div></div>` : t.path.endsWith("chip") ? `<kbd class="key"><span>Shift</span></kbd>` : `<i class="box-demo" style="width:var(--space-7);height:var(--space-3);background:var(--color-accent);box-shadow:var(${cssVar(t.path)})"></i>`)).join("") + `</div>`);
  out.push(`<h3 class="kick" style="margin:var(--space-5) 0 var(--space-2)">Z-index layers (S7)</h3><div class="zstack">${pick("z.").map((t, i) => `<div class="zl" style="--i:${i};z-index:var(${cssVar(t.path)})"><b>${t.value}</b><span>${t.path.replace("z.", "")}</span></div>`).join("")}</div>`);
  out.push(`<h3 class="kick" style="margin:var(--space-5) 0 var(--space-2)">Motion (MO) <button class="btn secondary sm focusable" id="replay"><span>Replay</span></button></h3><div id="motion">` + pick("easing.").map(t => `<div class="ease"><div class="scale-row" style="border:0;padding:0;grid-template-columns:1fr"><div class="nm"><b>${t.path}</b><code>var(${cssVar(t.path)})</code> <span class="muted">${esc(t.description)}</span></div></div><div class="trk"><i class="dot" style="--d:calc(var(--duration-slow) * 2);--e:var(${cssVar(t.path)})"></i></div></div>`).join("") + pick("duration.").map(t => `<div class="ease"><div class="nm" style="font:var(--type-kicker);letter-spacing:0"><b>${t.path}</b> ${t.value} <span class="muted">${esc(t.description)}</span></div><div class="trk"><i class="dot dur" style="--d:var(${cssVar(t.path)});--e:linear"></i></div></div>`).join("") + pick("motion.").map(t => row(t, "")).join("") + `</div>`);
  return out.join("");
}

/* ---------------- page ---------------- */
export function buildStyleGuide() {
  const { tokens, comps, map } = load();
  const v = tokens.$extensions.version;
  const tokensCss = buildTokensCss(tokens);
  const compOrder = Object.entries(comps.components);
  const fontFaces = [["Big Shoulders Display", 800, "normal", "big-shoulders-display-800"], ["Big Shoulders Display", 900, "normal", "big-shoulders-display-900"],
    ["Sofia Sans Condensed", 500, "normal", "sofia-sans-condensed-500"], ["Sofia Sans Condensed", 600, "normal", "sofia-sans-condensed-600"], ["Sofia Sans Condensed", 700, "normal", "sofia-sans-condensed-700"],
    ["Sofia Sans Condensed", 800, "normal", "sofia-sans-condensed-800"], ["Sofia Sans Condensed", 700, "italic", "sofia-sans-condensed-700-italic"], ["Sofia Sans Condensed", 800, "italic", "sofia-sans-condensed-800-italic"]]
    .map(([f, w, s, file]) => `@font-face { font-family: "${f}"; font-weight: ${w}; font-style: ${s}; font-display: swap; src: local("${f}"), url("fonts/${file}.woff2") format("woff2"); }`).join("\n");
  const html = `<!doctype html>
<!-- GENERATED by design/scripts/build-style-guide.mjs from design/tokens.json + design/components.json. Do not edit by hand. -->
<html lang="en" data-area="${DEFAULT_AREA}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Twilight Stack ${v} · Style guide</title>
<style>
${fontFaces}
${tokensCss}
${COMPONENT_CSS}
${typeUtilities(map)}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div>
      <div class="kick">HackNSlash · design system · generated, do not edit</div>
      <h1>Twilight <em>Stack</em> ${v}</h1>
      <p class="muted">Every value on this page comes from <code>design/tokens.json</code> through <code>var(--token)</code>; every component, state and contrast number comes from <code>design/components.json</code>. Rebuild with <code>node design/scripts/build.mjs</code>. Product code imports <code>src/ui/tokens.css</code>.</p>
    </div>
    <div class="card" style="display:grid;gap:var(--space-3)">
      <div class="controls"><span class="kick" style="color:var(--color-text-muted)">Area</span><div class="seg" role="radiogroup" id="area">${tokens.$extensions.areas.map(a => `<button role="radio" class="focusable" aria-checked="${a === DEFAULT_AREA}" data-area-set="${a}"><span>${a}</span></button>`).join("")}</div></div>
      <div class="controls"><button class="btn secondary sm focusable" id="webfonts"><span>Preview with web fonts</span></button><button class="toggle focusable" role="switch" aria-checked="false" id="rm"><span class="trk"><span class="knob"></span></span><span class="st">Reduced motion off</span></button></div>
      <div class="status-line" id="fontstatus">Checking fonts…</div>
    </div>
  </header>
  <nav class="nav" aria-label="Sections"><a href="#colors">Colours</a><a href="#type">Type</a><a href="#scales">Shape, space, motion</a>${compOrder.map(([id, c]) => `<a href="#cmp-${id}">${c.id} ${esc(c.name.split(" (")[0])}</a>`).join("")}</nav>
  <section class="sec" id="colors"><div class="sec-h"><h2>Colours</h2><p>Primitives with their ratio on the panel surface (alpha layers over the brightest scene pixel), then the semantic roles with their value in every area. Focus follows the area accent (C-alt1).</p></div>${colorSection(map, tokens)}</section>
  <section class="sec" id="type"><div class="sec-h"><h2>Typography</h2><p>T-alt1: Big Shoulders Display for the rank, titles and labels; Sofia Sans Condensed for UI text and every number, with tabular figures. HUD sizes are cqw of the game view; here they are shown against this column's width.</p></div>${typeSection(map)}</section>
  <section class="sec" id="scales"><div class="sec-h"><h2>Shape, space and motion</h2><p>Nothing is rounded: slants and cuts do that job. Reduced motion (the switch above, or the OS setting) stops every animation on this page.</p></div>${scaleSection(map)}</section>
  <section class="sec" id="components"><div class="sec-h"><h2>Components</h2><p>Each component: its states as drawn by this reference implementation, the contrast of every bound text/background and UI pair in the worst area, and a right-versus-wrong example.</p></div>${compOrder.map(([id, c]) => componentSection(map, comps, id, c)).join("")}</section>
</div>
<script>
(() => {
  const root = document.documentElement;
  document.querySelectorAll("[data-area-set]").forEach(b => b.addEventListener("click", () => { root.dataset.area = b.dataset.areaSet; document.querySelectorAll("[data-area-set]").forEach(o => o.setAttribute("aria-checked", o === b)); requestAnimationFrame(cuts); }));
  document.getElementById("webfonts").addEventListener("click", e => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@800;900&family=Sofia+Sans+Condensed:ital,wght@0,500..800;1,700..800&display=swap"; document.head.appendChild(l); e.currentTarget.disabled = true; setTimeout(check, 1500); document.fonts.ready.then(() => setTimeout(() => { check(); cuts(); }, 300)); });
  const rm = document.getElementById("rm"); rm.addEventListener("click", () => { const on = rm.getAttribute("aria-checked") !== "true"; rm.setAttribute("aria-checked", on); rm.querySelector(".st").textContent = on ? "Reduced motion on" : "Reduced motion off"; document.body.classList.toggle("rm", on); });
  function check() { const a = document.fonts.check('900 20px "Big Shoulders Display"'), b = document.fonts.check('700 20px "Sofia Sans Condensed"');
    document.getElementById("fontstatus").innerHTML = a && b ? '<b class="ok">Scheme fonts loaded.</b>' : '<b>Scheme fonts not found</b> in design/fonts/ (see design/open-questions.md): showing the system fallback stack. Use "Preview with web fonts" to see them (network).'; }
  document.querySelectorAll(".hud-style").forEach(el => { const d = el.dataset;
    el.classList.toggle("r3", d.rank.length > 2);
    el.innerHTML = '<div class="rtop"><div class="rside"><span class="word">' + d.word + '</span><div class="gauge" style="--v:.58;--g:.66"><i class="g"></i><i class="f"></i></div></div><div class="rankbox"><div class="rankL"><span class="sz">' + d.rank + '</span><span class="h top" aria-hidden="true">' + d.rank + '</span><span class="h bot" aria-hidden="true">' + d.rank + '</span><i class="cut"><i></i></i></div></div></div>' +
      (d.hits ? '<div class="combo"><b>' + d.hits + '</b><span>Hits</span></div>' : '') + (d.dmg ? '<div class="combo2"><b>' + d.dmg + '</b><span>Combo dmg</span></div>' : '') + (d.pts ? '<div class="combo2"><b>' + d.pts + '</b><span>Style pts</span></div>' : ''); });
  const ang = parseFloat(getComputedStyle(root).getPropertyValue("--shape-skew-cut")) || 10, TAN = Math.tan(ang * Math.PI / 180);
  function cuts() { document.querySelectorAll(".hud-style").forEach(st => { const side = st.querySelector(".rside"), L = st.querySelector(".rankL"), W = L.offsetWidth, H = L.offsetHeight; if (!W) return;
    const y0 = H * .54 - (W / 2) * TAN, y = x => y0 + x * TAN, xl = -W * 2, xr = W * 3, P = p => "polygon(" + p.map(q => q[0].toFixed(1) + "px " + q[1].toFixed(1) + "px").join(",") + ")";
    L.querySelector(".top").style.clipPath = P([[xl, -H], [xr, -H], [xr, y(xr)], [xl, y(xl)]]); L.querySelector(".bot").style.clipPath = P([[xl, y(xl)], [xr, y(xr)], [xr, 2 * H], [xl, 2 * H]]);
    const c = L.querySelector(".cut"), th = Math.max(4, Math.round(H * .05)), x1 = -(side.offsetWidth + H * .1), x2 = W + H * .06;
    c.style.height = th + "px"; c.style.left = x1 + "px"; c.style.top = (y(x1) - th / 2).toFixed(1) + "px"; c.style.width = ((x2 - x1) / Math.cos(ang * Math.PI / 180)).toFixed(1) + "px"; c.style.transform = "rotate(" + ang + "deg)"; }); }
  const replay = () => { const m = document.getElementById("motion"); m.classList.remove("go"); void m.offsetWidth; m.classList.add("go"); };
  document.getElementById("replay").addEventListener("click", replay);
  cuts(); check(); replay(); document.fonts.ready.then(() => { cuts(); check(); });
  addEventListener("resize", cuts);
})();
</script>
</body>
</html>
`;
  writeFileSync(STYLE_GUIDE, html);
  return { file: STYLE_GUIDE, bytes: html.length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = buildStyleGuide();
  console.log(`style-guide.html: ${r.bytes} bytes -> ${r.file}`);
}
