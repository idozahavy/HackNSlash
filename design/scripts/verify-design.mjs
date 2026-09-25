// Design verification: node design/scripts/verify-design.mjs [--summary]
// Prints a JSON array [{file, line, rule, severity, message}] on stdout (severity: error | warn | debt)
// and exits 1 when any error is found. Node standard library only, no network.
//
// Checks
//   tokens-schema      design/tokens.json against design/tokens.schema.json            error
//   token-ref          unresolved references, cycles                                     error
//   token-value        value does not fit its $type (hex colour, units, weights, ...)    error
//   token-duplicate    the same raw value defined twice in one top-level group            error
//   component-binding  components.json binds a token that does not exist                  error
//   contrast           WCAG 2.x on every text/background and UI pair, in every area       error
//   apca               APCA Lc below 60 (text) / 45 (large) / 30 (UI parts)               warn
//   lock-stale         design/.lock does not match tokens.json + components.json          error
//   hardcoded-color    colour literal in product CSS / inline styles / index.html        error
//   off-scale-spacing  px spacing not on the space scale (error); vh/vw/em/% spacing (warn)
//   font-outside-scheme font family not in tokens font.family.*                           error
//   external-font-url  fonts loaded from the network (Google Fonts, url(http...))         error
//   off-scheme-radius  rounded corners (the scheme has no rounding)                       warn
//   component-missing  UI class used in product code but not in components.json          warn
//   design-ignore      /* design-ignore: reason */ pragmas, reported as debt; they
//                      suppress findings on their own line and the next line.
// Scanned: src/**/*.css (except the generated src/ui/tokens.css), inline styles in src/**/*.ts, index.html.
// Exempt: design/style-guide.html, design/references/**, design/mockups/**.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { DESIGN, REPO, readText, flatten, resolveValue, resolvePath, parseColor, over, wcag, apca, sha256, validateSchema, lineOf } from "./lib/tokens.mjs";

const findings = [];
const rel = p => relative(REPO, p).split("\\").join("/");
const add = (file, line, rule, severity, message) => findings.push({ file: rel(file), line, rule, severity, message });
const EXEMPT = [/^design\/style-guide\.html$/, /^design\/references\//, /^design\/mockups\//, /^src\/ui\/tokens\.css$/];

/* ---------------- tokens ---------------- */
const TOKENS = resolve(DESIGN, "tokens.json"), COMPS = resolve(DESIGN, "components.json"), SCHEMA = resolve(DESIGN, "tokens.schema.json"), LOCK = resolve(DESIGN, ".lock");
const tokText = readText(TOKENS), compText = readText(COMPS);
let tree = null, map = new Map(), comps = null;
try { tree = JSON.parse(tokText); } catch (e) { add(TOKENS, 1, "tokens-schema", "error", `invalid JSON: ${e.message}`); }
try { comps = JSON.parse(compText); } catch (e) { add(COMPS, 1, "component-binding", "error", `invalid JSON: ${e.message}`); }
const keyLine = path => { const parts = path.split("."); let from = 0; for (const p of parts) { const i = tokText.indexOf(`"${p}"`, from); if (i >= 0) from = i + 1; } return tokText.slice(0, Math.max(0, from - 1)).split("\n").length; };

if (tree) {
  for (const msg of validateSchema(JSON.parse(readText(SCHEMA)), tree)) add(TOKENS, keyLine(msg.split(":")[0].replace(/^\//, "").split("/").join(".")), "tokens-schema", "error", msg);
  map = flatten(tree);
  const areas = tree.$extensions?.areas || ["plaza"];
  const UNIT = { dimension: /^-?\d*\.?\d+(px|cqw|em|rem|%)$|^0$/, duration: /^\d+ms$/, angle: /^-?\d*\.?\d+deg$/ };
  const seen = new Map();
  for (const t of map.values()) {
    const line = keyLine(t.path);
    try { for (const a of areas) resolveValue(map, t.value, a); } catch (e) { add(TOKENS, line, "token-ref", "error", `${t.path}: ${e.message}`); continue; }
    const raw = t.value;
    if (typeof raw === "string" && raw.startsWith("{")) continue;
    const bad = (() => {
      switch (t.type) {
        case "color": return parseColor(raw) ? "" : `"${raw}" is not a #rrggbb or #rrggbbaa colour`;
        case "dimension": case "duration": case "angle": return UNIT[t.type].test(raw) ? "" : `"${raw}" is not a valid ${t.type}`;
        case "fontWeight": return Number.isInteger(raw) && raw >= 100 && raw <= 900 ? "" : `${raw} is not a font weight`;
        case "number": return typeof raw === "number" ? "" : `${raw} is not a number`;
        case "fontFamily": return Array.isArray(raw) && raw.length > 1 ? "" : "font family needs a fallback stack";
        case "cubicBezier": return Array.isArray(raw) && raw.length === 4 && raw.every(n => typeof n === "number") ? "" : "cubicBezier needs 4 numbers";
        case "shadow": case "typography": return "";
        default: return `unknown $type ${t.type}`;
      }
    })();
    if (bad) add(TOKENS, line, "token-value", "error", `${t.path}: ${bad}`);
    if (t.type === "shadow" || t.type === "typography") continue;
    const k = `${t.path.split(".")[0]}|${JSON.stringify(raw).toLowerCase()}`;
    if (seen.has(k)) add(TOKENS, line, "token-duplicate", "error", `${t.path} repeats the raw value ${JSON.stringify(raw)} of ${seen.get(k)}: reference it instead`);
    else seen.set(k, t.path);
  }
}

/* ---------------- components: bindings + contrast ---------------- */
const compLine = (id, from = 0) => lineOf(compText, `"${id}"`, from);
if (comps && map.size) {
  const cfg = comps.contrast, areas = cfg.areas, backdropRef = cfg.backdrop.slice(1, -1);
  const refOf = s => (typeof s === "string" && /^\{.+\}$/.test(s) ? s.slice(1, -1) : null);
  const walkRefs = (o, fn) => { if (typeof o === "string") { const r = refOf(o); if (r) fn(r); } else if (o && typeof o === "object") Object.values(o).forEach(v => walkRefs(v, fn)); };
  for (const [id, c] of Object.entries(comps.components)) {
    const cl = compLine(id, compText.indexOf('"components"'));
    walkRefs({ tokens: c.tokens, variants: c.variants }, r => { if (!map.has(r)) add(COMPS, cl, "component-binding", "error", `${id}: unknown token {${r}}`); });
    for (const [vn, v] of Object.entries(c.variants || {})) for (const [sn, st] of Object.entries(v.states || {})) {
      if (st.exempt) continue;
      const pairs = [];
      if (st.text && st.background) pairs.push({ part: "text", fg: refOf(st.text), bg: refOf(st.background), kind: st.textSize === "large" ? "large" : "normal" });
      for (const u of st.ui || []) if (!u.decorative) pairs.push({ part: u.part, fg: refOf(u.color), bg: refOf(u.against), kind: "ui" });
      for (const p of pairs) {
        if (!map.has(p.fg) || !map.has(p.bg)) continue;
        let worstLc = Infinity, worstArea = "";
        const min = cfg.wcag[p.kind], amin = cfg.apcaWarn[p.kind];
        for (const a of areas) {
          let bg = parseColor(resolvePath(map, p.bg, a)), fg = parseColor(resolvePath(map, p.fg, a));
          if (!bg || !fg) continue;
          if (bg.a < 1) bg = over(bg, parseColor(resolvePath(map, backdropRef, a)));
          if (fg.a < 1) fg = over(fg, bg);
          const r = wcag(fg, bg), lc = Math.abs(apca(fg, bg));
          if (r < min) add(COMPS, cl, "contrast", "error", `${id}.${vn}.${sn} ${p.part} {${p.fg}} on {${p.bg}} in ${a}: ${r.toFixed(2)}:1 < ${min}:1`);
          if (lc < worstLc) { worstLc = lc; worstArea = a; }
        }
        // APCA is advisory: one warning per pair, naming the worst area
        if (worstLc < amin) add(COMPS, cl, "apca", "warn", `${id}.${vn}.${sn} ${p.part} {${p.fg}} on {${p.bg}}: APCA Lc ${worstLc.toFixed(0)} < ${amin} (worst in ${worstArea})`);
      }
    }
  }
}

/* ---------------- lock ---------------- */
if (!existsSync(LOCK)) add(LOCK, 1, "lock-stale", "error", "design/.lock missing: run node design/scripts/build.mjs");
else {
  const lock = readText(LOCK), want = sha256(tokText + "\n" + compText);
  if (!lock.includes(`combined sha256 ${want}`)) add(LOCK, 1, "lock-stale", "error", "tokens.json or components.json changed since the last build: run node design/scripts/build.mjs");
}

/* ---------------- product code ---------------- */
const allowedFamilies = new Set(["inherit", "initial", "unset", "serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "emoji", "math"]);
for (const t of map.values()) if (t.type === "fontFamily") for (const f of t.value) allowedFamilies.add(f.toLowerCase());
const spacePx = new Set([0, ...[...map.values()].filter(t => t.path.startsWith("space.") && /px$/.test(t.value)).map(t => parseFloat(t.value))]);
const selectorsKnown = new Set(comps ? Object.values(comps.components).flatMap(c => c.selectors || []) : []);
const NAMED = "aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgray|darkgreen|darkgrey|darkmagenta|darkorange|darkred|darkviolet|deeppink|deepskyblue|dimgray|dodgerblue|firebrick|forestgreen|fuchsia|gold|goldenrod|gray|green|greenyellow|grey|hotpink|indianred|indigo|ivory|khaki|lavender|lawngreen|lightblue|lightcoral|lightcyan|lightgray|lightgreen|lightgrey|lightpink|lime|limegreen|linen|magenta|maroon|navy|olive|orange|orangered|orchid|pink|plum|purple|rebeccapurple|red|royalblue|salmon|seagreen|sienna|silver|skyblue|slateblue|slategray|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen";
const COLOR_RE = new RegExp(`#[0-9a-fA-F]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\\(|\\b(?:${NAMED})\\b`, "i");
const COLOR_PROPS = /^(color|background(-color|-image)?|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|box-shadow|text-shadow|fill|stroke|accent-color|caret-color|text-decoration(-color)?|column-rule(-color)?|--[\w-]+)$/i;
const SPACE_PROPS = /^(margin|padding)(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|^(gap|row-gap|column-gap|inset(-(block|inline))?(-(start|end))?|top|right|bottom|left)$/i;

function checkDecl(file, line, prop, value, debtLines) {
  if (debtLines.has(line) || debtLines.has(line - 1)) return;
  const p = prop.trim().toLowerCase(), v = value.trim();
  if (/var\(--/.test(v) && !COLOR_RE.test(v.replace(/var\([^)]*\)/g, ""))) { /* token-bound */ }
  else if (COLOR_PROPS.test(p) && COLOR_RE.test(v) && !/^(transparent|currentcolor|inherit|none)$/i.test(v)) add(file, line, "hardcoded-color", "error", `${p}: ${v} (use a --color-* token from src/ui/tokens.css)`);
  if (SPACE_PROPS.test(p)) {
    for (const m of v.matchAll(/(-?\d*\.?\d+)px/g)) { const n = Math.abs(parseFloat(m[1])); if (!spacePx.has(n)) add(file, line, "off-scale-spacing", "error", `${p}: ${v} (${n}px is not on the space scale ${[...spacePx].join("/")})`); }
    if (/\d(vh|vw|vmin|vmax|em|rem)\b|\d%/.test(v.replace(/var\([^)]*\)/g, ""))) add(file, line, "off-scale-spacing", "warn", `${p}: ${v} (unscaled unit; use --space-* or --space-hud-*)`);
  }
  const famValue = p === "font-family" ? v : p === "font" ? v.replace(/^.*?\d+(px|em|rem|%|cqw)(\/[\d.]+\w*)?\s+/, "") : p.startsWith("--") && /\b(sans-serif|serif|monospace|system-ui)\b/.test(v) ? v : null;
  if (famValue && !/^var\(/.test(famValue)) for (const f of famValue.split(",").map(s => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean)) {
    if (/^var\(/.test(f)) continue;
    if (!allowedFamilies.has(f.toLowerCase())) add(file, line, "font-outside-scheme", "error", `${p}: "${f}" is not in font.family.* (Big Shoulders Display, Sofia Sans Condensed + fallbacks)`);
  }
  if (/^border(-[a-z-]+)?-radius$/.test(p) && !/^(0|0px|var\(--radius-none\))$/.test(v)) add(file, line, "off-scheme-radius", "warn", `${p}: ${v} (the scheme has no rounding; use slants and cuts)`);
}
function scanCss(file, css, lineOffset = 0, debt = new Set()) {
  const lines = css.split("\n");
  // pragmas
  lines.forEach((l, i) => { const m = /(?:\/\*|<!--)\s*design-ignore:\s*(.*?)\s*(?:\*\/|-->)/.exec(l); if (m) { debt.add(i + 1 + lineOffset); findings.push({ file: rel(file), line: i + 1 + lineOffset, rule: "design-ignore", severity: "debt", message: m[1] || "(no reason given)" }); } });
  const text = css.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, " "));
  // declarations
  const declRe = /([-\w]+)\s*:\s*([^;{}]+?)\s*(?=;|}|$)/gm;
  let depth = 0; const blocks = text.split(/([{}])/);
  let pos = 0;
  for (const part of blocks) {
    if (part === "{") { depth++; pos += 1; continue; }
    if (part === "}") { depth = Math.max(0, depth - 1); pos += 1; continue; }
    if (depth > 0) for (const m of part.matchAll(declRe)) {
      const line = text.slice(0, pos + m.index).split("\n").length + lineOffset;
      if (/^(https?|data)$/.test(m[1])) continue;
      checkDecl(file, line, m[1], m[2], debt);
      if (/url\(\s*["']?https?:/i.test(m[2])) add(file, line, "external-font-url", "error", `${m[1]}: ${m[2]} (self-host fonts in design/fonts/)`);
    } else {
      // selectors: component coverage
      for (const sel of part.split(",")) {
        const s = sel.trim(); if (!s || s.startsWith("@")) continue;
        const first = /^([a-z][a-z0-9-]*)?((\.[\w-]+)+)?/i.exec(s.split(/[\s>+~]/)[0]);
        const cls = first && first[2] ? first[2].split(".")[1] : null;
        if (cls && !/^(is|has)-/.test(cls) && !selectorsKnown.has("." + cls)) {
          const line = text.slice(0, pos + Math.max(0, part.indexOf(sel))).split("\n").length + lineOffset;
          if (!findings.some(f => f.rule === "component-missing" && f.message.startsWith(`.${cls} `))) add(file, line, "component-missing", "warn", `.${cls} is used but not defined in design/components.json`);
        }
      }
      if (/@import\s+url\(\s*["']?https?:|@import\s+["']https?:/i.test(part)) add(file, text.slice(0, pos).split("\n").length + lineOffset, "external-font-url", "error", "@import from the network");
    }
    pos += part.length;
  }
}
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) { if (n !== "node_modules") walk(p, out); } else out.push(p); }
  return out;
}
const productFiles = [...walk(resolve(REPO, "src")), resolve(REPO, "index.html")].filter(p => existsSync(p) && !EXEMPT.some(re => re.test(rel(p))));
for (const f of productFiles) {
  const text = readText(f);
  if (f.endsWith(".css")) scanCss(f, text);
  else if (f.endsWith(".html")) {
    const debt = new Set();
    text.split("\n").forEach((l, i) => {
      const m = /<!--\s*design-ignore:\s*(.*?)\s*-->/.exec(l); if (m) { debt.add(i + 1); findings.push({ file: rel(f), line: i + 1, rule: "design-ignore", severity: "debt", message: m[1] }); }
      if (!debt.has(i + 1) && !debt.has(i) && /fonts\.(googleapis|gstatic)\.com|use\.typekit\.net|fonts\.bunny\.net/i.test(l)) add(f, i + 1, "external-font-url", "error", l.trim().slice(0, 140));
      for (const s of l.matchAll(/style\s*=\s*"([^"]*)"/g)) for (const d of s[1].split(";")) { const [p, ...v] = d.split(":"); if (p && v.length) checkDecl(f, i + 1, p, v.join(":"), debt); }
    });
    for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) scanCss(f, m[1], text.slice(0, m.index).split("\n").length - 1, debt);
  } else if (f.endsWith(".ts")) {
    const debt = new Set();
    const CSS_PROP = "color|background(?:Color|Image)?|border\\w*|outline\\w*|boxShadow|textShadow|fontFamily|font|margin\\w*|padding\\w*|gap|top|left|right|bottom|inset|borderRadius";
    text.split("\n").forEach((l, i) => {
      const m = /\/\*\s*design-ignore:\s*(.*?)\s*\*\//.exec(l); if (m) { debt.add(i + 1); findings.push({ file: rel(f), line: i + 1, rule: "design-ignore", severity: "debt", message: m[1] }); }
      const js = new RegExp(`\\.style\\.(${CSS_PROP})\\s*=\\s*(["'\`])(.*?)\\2`).exec(l);
      if (js) checkDecl(f, i + 1, js[1].replace(/[A-Z]/g, c => "-" + c.toLowerCase()), js[3], debt);
      const sp = /\.style\.setProperty\(\s*["']([-\w]+)["']\s*,\s*(["'`])(.*?)\2/.exec(l);
      if (sp) checkDecl(f, i + 1, sp[1], sp[3], debt);
      for (const s of l.matchAll(/(?:style\s*=\s*\\?["']|cssText\s*=\s*["'`])([^"'`]*)/g)) for (const d of s[1].split(";")) { const [p, ...v] = d.split(":"); if (p && v.length && /^[\s-a-z]+$/i.test(p)) checkDecl(f, i + 1, p, v.join(":"), debt); }
    });
  }
}

/* ---------------- output ---------------- */
const order = { error: 0, warn: 1, debt: 2 };
findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
process.stdout.write(JSON.stringify(findings, null, 2) + "\n");
const count = s => findings.filter(f => f.severity === s).length;
const byRule = {}; for (const f of findings) if (f.severity !== "debt") byRule[`${f.rule} (${f.severity})`] = (byRule[`${f.rule} (${f.severity})`] || 0) + 1;
process.stderr.write(`verify-design: ${count("error")} errors, ${count("warn")} warnings, ${count("debt")} debt pragmas\n`);
if (process.argv.includes("--summary")) process.stderr.write(Object.entries(byRule).sort((a, b) => b[1] - a[1]).map(([k, n]) => `  ${n}  ${k}`).join("\n") + "\n");
process.exitCode = count("error") ? 1 : 0;
