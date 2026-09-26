/**
 * Colour side of the model converter (npm run model-convert): sRGB / linear / OKLab maths (Bjorn Ottosson's
 * OKLab: perceptual, so "nearest colour" matches what the eye calls nearest) and the --colors map
 * (design/models/README.md, "From an image-to-3D tool"). Pure; tools/model-convert/py/colorspace.py mirrors
 * the maths for the sampled source colours.
 */

const HEX = /^#[0-9a-f]{6}$/i;

export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** "#rrggbb" -> linear [r, g, b] (0..1). Throws on anything else. */
export function hexToLinear(hex) {
  if (typeof hex !== "string" || !HEX.test(hex)) throw new Error(`not a colour: ${JSON.stringify(hex)} (use "#rrggbb")`);
  return [1, 3, 5].map((i) => srgbToLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
}

/** linear [r, g, b] -> OKLab [L, a, b]. */
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export const hexToOklab = (hex) => linearToOklab(hexToLinear(hex));

/** OKLab distance with the lightness weighted by wl (shading in a baked texture moves L more than a / b). */
export function labDistance(p, q, wl = 1) {
  const dl = (p[0] - q[0]) * wl, da = p[1] - q[1], db = p[2] - q[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

/** The closest of `refs` ([{ name, labs: [[L,a,b], ...] }]) to an OKLab colour. */
export function nearest(lab, refs, wl = 1) {
  let best = null, d = Infinity;
  for (const r of refs) for (const q of r.labs) {
    const e = labDistance(lab, q, wl);
    if (e < d) { d = e; best = r.name; }
  }
  return { name: best, distance: d };
}

const MAX_ENTRIES = 256;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x));

/**
 * Validates a --colors map against one contract model and returns it normalised:
 *   { palette: { material: [[L,a,b], ...] }, remap: [{ to, from?, nodes?, near?, within, box? }], allow: { material: [nodes] } }
 * Format (every key optional):
 *   "palette": { "<material>": "#rrggbb" | ["#rrggbb", ...] }   extra source colours that mean this material
 *   "remap": [{ "to": "<material>", "from": "<material>" | [...], "nodes": ["<node>", ...],
 *               "near": "#rrggbb", "within": 0.08, "box": { "min": [x,y,z], "max": [x,y,z] } }]
 *            applied in order after the cut: a face that matches every condition given takes `to`
 *   "allow": { "<material>": ["<node>", ...] }   the only nodes that material may appear on (replaces the default)
 * @param {unknown} json parsed JSON
 * @param {{ materials: {name: string}[], nodes: {name: string}[] }} model contract entry
 * @param {string[]} meshNodes nodes that hold geometry
 */
export function parseColorMap(json, model, meshNodes) {
  if (!isObj(json)) throw new Error("--colors: the file must hold a JSON object");
  const mats = new Set(model.materials.map((m) => m.name));
  const nodes = new Set(meshNodes);
  const known = new Set(["palette", "remap", "allow", "about"]);
  for (const k of Object.keys(json)) if (!known.has(k)) throw new Error(`--colors: unknown key "${k}" (palette, remap, allow)`);
  const mat = (m, where) => {
    if (typeof m !== "string" || !mats.has(m)) throw new Error(`--colors ${where}: "${m}" is not a material of ${model.id ?? "this model"} (${[...mats].join(", ")})`);
    return m;
  };
  const nodeList = (v, where) => {
    if (!Array.isArray(v) || v.length === 0 || v.length > MAX_ENTRIES) throw new Error(`--colors ${where}: expected a list of node names`);
    for (const n of v) if (typeof n !== "string" || !nodes.has(n)) throw new Error(`--colors ${where}: "${n}" is not a node that holds geometry (${[...nodes].join(", ")})`);
    return [...v];
  };
  const out = { palette: {}, remap: [], allow: {} };
  if (json.palette !== undefined) {
    if (!isObj(json.palette)) throw new Error("--colors palette: expected { material: colour(s) }");
    for (const [m, v] of Object.entries(json.palette)) {
      mat(m, "palette");
      const list = Array.isArray(v) ? v : [v];
      if (list.length === 0 || list.length > MAX_ENTRIES) throw new Error(`--colors palette.${m}: 1 to ${MAX_ENTRIES} colours`);
      out.palette[m] = list.map((h) => hexToOklab(h));
    }
  }
  if (json.remap !== undefined) {
    if (!Array.isArray(json.remap) || json.remap.length > MAX_ENTRIES) throw new Error(`--colors remap: expected a list (at most ${MAX_ENTRIES})`);
    json.remap.forEach((r, i) => {
      const where = `remap[${i}]`;
      if (!isObj(r)) throw new Error(`--colors ${where}: expected an object`);
      for (const k of Object.keys(r)) if (!["to", "from", "nodes", "near", "within", "box"].includes(k)) throw new Error(`--colors ${where}: unknown key "${k}"`);
      const rule = { to: mat(r.to, where + ".to") };
      if (r.from !== undefined) rule.from = (Array.isArray(r.from) ? r.from : [r.from]).map((m) => mat(m, where + ".from"));
      if (r.nodes !== undefined) rule.nodes = nodeList(r.nodes, where + ".nodes");
      if (r.near !== undefined) {
        rule.near = hexToOklab(r.near);
        const w = r.within ?? 0.08;
        if (typeof w !== "number" || !(w > 0 && w <= 1)) throw new Error(`--colors ${where}.within: a number in (0, 1] (OKLab distance)`);
        rule.within = w;
      } else if (r.within !== undefined) throw new Error(`--colors ${where}: "within" needs "near"`);
      if (r.box !== undefined) {
        if (!isObj(r.box) || !vec3(r.box.min) || !vec3(r.box.max) || r.box.min.some((v, k) => v > r.box.max[k])) throw new Error(`--colors ${where}.box: { "min": [x,y,z], "max": [x,y,z] } with min <= max`);
        rule.box = { min: [...r.box.min], max: [...r.box.max] };
      }
      if (!rule.from && !rule.nodes && !rule.near && !rule.box) throw new Error(`--colors ${where}: give at least one condition (from, nodes, near, box)`);
      out.remap.push(rule);
    });
  }
  if (json.allow !== undefined) {
    if (!isObj(json.allow)) throw new Error("--colors allow: expected { material: [nodes] }");
    for (const [m, v] of Object.entries(json.allow)) out.allow[mat(m, "allow")] = nodeList(v, `allow.${m}`);
  }
  return out;
}
