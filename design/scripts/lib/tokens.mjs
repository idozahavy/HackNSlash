// Shared helpers for the design scripts: load and flatten tokens, resolve references
// (with per-area accents), emit CSS, compute WCAG 2.x and APCA contrast, and validate
// JSON against a small JSON Schema subset. Node standard library only, no network.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DESIGN = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const REPO = resolve(DESIGN, "..");
export const readText = p => readFileSync(p, "utf8").replace(/^﻿/, "");
export const readJson = p => JSON.parse(readText(p));
export const sha256 = text => createHash("sha256").update(text).digest("hex");
export const DEFAULT_AREA = "plaza";

/* ---------- tokens ---------- */
const isToken = n => n && typeof n === "object" && !Array.isArray(n) && "$value" in n;
const isRef = v => typeof v === "string" && /^\{[a-zA-Z0-9.-]+\}$/.test(v);
export const refPath = v => v.slice(1, -1);

/** Flatten the token tree into an ordered Map: path -> { path, value, type, description, decorative, ext } */
export function flatten(tree) {
  const out = new Map();
  (function walk(node, path, type) {
    const t = node.$type || type;
    for (const [k, child] of Object.entries(node)) {
      if (k.startsWith("$") || !child || typeof child !== "object") continue;
      const p = path ? `${path}.${k}` : k;
      if (isToken(child)) out.set(p, { path: p, value: child.$value, type: child.$type || t, description: child.$description || "", decorative: !!child.decorative, ext: child.$extensions || {} });
      else walk(child, p, t);
    }
  })(tree, "", undefined);
  return out;
}

/** The path a reference points to, redirected to another area when the reference names the default area set. */
function areaPath(p, area) {
  const pre = `color.area.${DEFAULT_AREA}.`;
  return area && area !== DEFAULT_AREA && p.startsWith(pre) ? `color.area.${area}.${p.slice(pre.length)}` : p;
}

/** Resolve a value (raw, reference, or composite) to raw values. Throws on missing refs and cycles. */
export function resolveValue(map, value, area, seen = []) {
  if (isRef(value)) {
    const p = areaPath(refPath(value), area);
    if (seen.includes(p)) throw new Error(`reference cycle: ${[...seen, p].join(" -> ")}`);
    const t = map.get(p);
    if (!t) throw new Error(`unresolved reference {${p}}`);
    return resolveValue(map, t.value, area, [...seen, p]);
  }
  if (Array.isArray(value)) return value.map(v => resolveValue(map, v, area, seen));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveValue(map, v, area, seen)]));
  return value;
}
export const resolvePath = (map, path, area) => resolveValue(map, `{${path}}`, area);

/** Does this token (transitively) depend on the per-area accent set? */
export function areaDependent(map, path, seen = new Set()) {
  if (path.startsWith(`color.area.${DEFAULT_AREA}.`)) return true;
  if (seen.has(path)) return false; seen.add(path);
  const t = map.get(path); if (!t) return false;
  const refs = []; (function collect(v) { if (isRef(v)) refs.push(refPath(v)); else if (Array.isArray(v)) v.forEach(collect); else if (v && typeof v === "object") Object.values(v).forEach(collect); })(t.value);
  return refs.some(r => areaDependent(map, r, seen));
}

/* ---------- CSS ---------- */
export const cssVar = path => "--" + path.replace(/\./g, "-").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "math", "emoji"]);
function cssOf(map, value, type, area) {
  if (isRef(value)) return `var(${cssVar(areaPath(refPath(value), area))})`;
  switch (type) {
    case "fontFamily": return (Array.isArray(value) ? value : [value]).map(f => GENERIC.has(f) ? f : `"${f}"`).join(", ");
    case "cubicBezier": return `cubic-bezier(${value.join(", ")})`;
    case "shadow": return (Array.isArray(value) ? value : [value]).map(l => [l.offsetX, l.offsetY, l.blur, parseFloat(l.spread) ? l.spread : "", cssOf(map, l.color, "color", area)].filter(Boolean).join(" ")).join(", ");
    default: return String(value);
  }
}
/** CSS declarations for one token: [[name, value], ...] (typography expands to several). */
export function tokenDecls(map, t, area) {
  if (t.type === "typography") {
    const v = t.value, base = cssVar(t.path), r = x => cssOf(map, x, "", area);
    const d = [[`${base}-family`, r(v.fontFamily)], [`${base}-weight`, r(v.fontWeight)], [`${base}-size`, r(v.fontSize)], [`${base}-line-height`, r(v.lineHeight)], [`${base}-tracking`, r(v.letterSpacing)],
      [`${base}-style`, v.fontStyle || "normal"], [`${base}-transform`, v.textTransform || "none"], [`${base}-numeric`, v.numeric || "normal"]];
    d.push([base, `var(${base}-style) var(${base}-weight) var(${base}-size)/var(${base}-line-height) var(${base}-family)`]);
    return d;
  }
  return [[cssVar(t.path), cssOf(map, t.value, t.type, area)]];
}

/* ---------- colour + contrast ---------- */
export function parseColor(s) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(s).trim());
  if (!m) return null;
  let h = m[1]; if (h.length === 3) h = [...h].map(c => c + c).join("");
  const n = i => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}
export const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
export const hex = c => "#" + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
export const luminance = c => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
export function wcag(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
/** APCA-W3 0.0.98G-4g Lc (signed; positive = dark text on light). */
export function apca(txt, bg) {
  const Y = c => 0.2126729 * Math.pow(c.r / 255, 2.4) + 0.7151522 * Math.pow(c.g / 255, 2.4) + 0.0721750 * Math.pow(c.b / 255, 2.4);
  const clamp = y => (y > 0.022 ? y : y + Math.pow(0.022 - y, 1.414));
  const yt = clamp(Y(txt)), yb = clamp(Y(bg));
  if (Math.abs(yb - yt) < 0.0005) return 0;
  let out;
  if (yb > yt) { const s = (Math.pow(yb, 0.56) - Math.pow(yt, 0.57)) * 1.14; out = s < 0.1 ? 0 : s - 0.027; }
  else { const s = (Math.pow(yb, 0.65) - Math.pow(yt, 0.62)) * 1.14; out = s > -0.1 ? 0 : s + 0.027; }
  return out * 100;
}

/* ---------- a small JSON Schema validator (type, enum, pattern, required, properties,
   patternProperties, additionalProperties, items, minItems, anyOf, $ref) ---------- */
export function validateSchema(schema, data) {
  const errors = [];
  const typeOk = (t, v) => t === "object" ? v && typeof v === "object" && !Array.isArray(v) : t === "array" ? Array.isArray(v) : t === "integer" ? Number.isInteger(v) : t === "number" ? typeof v === "number" : t === "string" ? typeof v === "string" : t === "boolean" ? typeof v === "boolean" : t === "null" ? v === null : true;
  const deref = s => { if (!s.$ref) return s; const parts = s.$ref.replace(/^#\//, "").split("/"); return parts.reduce((o, k) => o[k], schema); };
  function check(s, v, path, errs) {
    s = deref(s);
    if (s.type && !(Array.isArray(s.type) ? s.type : [s.type]).some(t => typeOk(t, v))) { errs.push(`${path || "/"}: expected ${s.type}`); return; }
    if (s.enum && !s.enum.includes(v)) errs.push(`${path}: ${JSON.stringify(v)} not in ${JSON.stringify(s.enum)}`);
    if (s.pattern && typeof v === "string" && !new RegExp(s.pattern).test(v)) errs.push(`${path}: "${v}" does not match ${s.pattern}`);
    if (s.minItems && Array.isArray(v) && v.length < s.minItems) errs.push(`${path}: fewer than ${s.minItems} items`);
    if (s.items && Array.isArray(v)) v.forEach((x, i) => check(s.items, x, `${path}/${i}`, errs));
    if (s.anyOf) { const sub = s.anyOf.map(a => { const e = []; check(a, v, path, e); return e; }); if (!sub.some(e => !e.length)) errs.push(`${path}: matches none of anyOf (${sub.map(e => e[0]).join(" | ")})`); }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const r of s.required || []) if (!(r in v)) errs.push(`${path}: missing ${r}`);
      for (const [k, x] of Object.entries(v)) {
        const p = `${path}/${k}`;
        if (s.properties && k in s.properties) { check(s.properties[k], x, p, errs); continue; }
        const pp = Object.entries(s.patternProperties || {}).find(([re]) => new RegExp(re).test(k));
        if (pp) { check(pp[1], x, p, errs); continue; }
        if (s.additionalProperties === false) errs.push(`${p}: property not allowed`);
        else if (s.additionalProperties && typeof s.additionalProperties === "object") check(s.additionalProperties, x, p, errs);
      }
    }
  }
  check(schema, data, "", errors);
  return errors;
}

/* ---------- misc ---------- */
export const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function lineOf(text, needle, from = 0) { const i = text.indexOf(needle, from); return i < 0 ? 1 : text.slice(0, i).split("\n").length; }
