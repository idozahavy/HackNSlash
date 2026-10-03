/**
 * Pure helpers of the model turntable (`npm run model-turntable`: tools/model-turntable.mjs drives the page
 * tools/model-turntable.html + page.ts): the views of a contact sheet, the sheet layout, pixel counting and the
 * geometry checks. No Babylon, no DOM, so tests/model-turntable.test.ts runs them in Node.
 *
 * Space: the game's (left-handed, +y up); a model faces +z and its right side is +x (design/models/README.md).
 */

/** The game camera's lowest pitch, in degrees (src/view/cameraRig.ts PITCH_MIN = -0.25 rad): the lowest a player sees a character from. */
export const GAME_LOWEST_PITCH = -14;

/**
 * The 24 views of a sheet, in tile order: 16 azimuths every 22.5 deg at eye level, 4 from 45 deg above (front,
 * right, back, left) and 4 from below on the diagonals, alternating the game's lowest camera pitch and a steeper
 * -30 deg, so each side of the model is seen from under it at both angles (front-right / back-left at -14,
 * back-right / front-left at -30). az = where the camera stands around the model: 0 = in front of it (+z),
 * 90 = at its right side (+x), 180 = behind, 270 = at its left side.
 */
export function views() {
  const out = [];
  for (let i = 0; i < 16; i++) out.push({ az: i * 22.5, el: 0 });
  for (const az of [0, 90, 180, 270]) out.push({ az, el: 45 });
  out.push({ az: 45, el: GAME_LOWEST_PITCH }, { az: 135, el: -30 }, { az: 225, el: GAME_LOWEST_PITCH }, { az: 315, el: -30 });
  return out;
}

/** Camera position for a view around `target` at `distance` (degrees in, metres out). */
export function cameraPosition(target, distance, view) {
  const a = (view.az * Math.PI) / 180, e = (view.el * Math.PI) / 180;
  return [
    target[0] + distance * Math.cos(e) * Math.sin(a),
    target[1] + distance * Math.sin(e),
    target[2] + distance * Math.cos(e) * Math.cos(a),
  ];
}

/** Distance at which a sphere of `radius` fills a square view of vertical field of view `fov` (rad), with a margin. */
export function fitDistance(radius, fov, margin = 1.08) {
  if (!(radius > 0) || !(fov > 0) || fov >= Math.PI) throw new Error(`fitDistance: bad radius ${radius} or fov ${fov}`);
  return (radius / Math.sin(fov / 2)) * margin;
}

/** The label printed on a tile: "az 22.5  el +45". */
export function viewLabel(view) {
  const el = view.el > 0 ? `+${view.el}` : String(view.el);
  return `az ${Number.isInteger(view.az) ? view.az : view.az.toFixed(1)}  el ${el}`;
}

/** Where each tile of a contact sheet goes: `cols` per row under a header band. */
export function sheetLayout(count, tile, cols = 8, gap = 4, header = 46) {
  if (!(count > 0) || !(tile > 0) || !(cols > 0)) throw new Error("sheetLayout: count, tile and cols must be positive");
  const rows = Math.ceil(count / cols);
  const tiles = [];
  for (let i = 0; i < count; i++) tiles.push({ x: (i % cols) * (tile + gap), y: header + Math.floor(i / cols) * (tile + gap) });
  return { width: cols * tile + (cols - 1) * gap, height: header + rows * tile + (rows - 1) * gap, tiles };
}

/** Back faces in the neutral render are pure magenta (1, 0, 1): any pixel close to it counts (MSAA edges included). */
export function isMagenta(r, g, b) {
  return r >= 190 && b >= 190 && g <= 80;
}

/** Magenta pixels in RGBA bytes. */
export function countMagenta(rgba) {
  let n = 0;
  for (let i = 0; i < rgba.length; i += 4) if (isMagenta(rgba[i], rgba[i + 1], rgba[i + 2])) n++;
  return n;
}

/** Pixels that differ from the background colour by more than `tol` in any channel (the model's coverage). */
export function countCoverage(rgba, bg, tol = 24) {
  let n = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (Math.abs(rgba[i] - bg[0]) > tol || Math.abs(rgba[i + 1] - bg[1]) > tol || Math.abs(rgba[i + 2] - bg[2]) > tol) n++;
  }
  return n;
}

/** Pixels of two same-size RGBA frames that differ by more than `tol` in any channel (stale or leaked pixels). */
export function countDiff(a, b, tol = 3) {
  if (a.length !== b.length) throw new Error(`countDiff: frames of ${a.length} and ${b.length} bytes`);
  let n = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) > tol || Math.abs(a[i + 1] - b[i + 1]) > tol || Math.abs(a[i + 2] - b[i + 2]) > tol) n++;
  }
  return n;
}

/** Channel levels of the ID colours: 64 codes, 85 apart, so an MSAA edge blend never lands on a third ID. */
const LEVELS = [0, 85, 170, 255];
const code = (r, g, b) => Math.round(r / 85) * 16 + Math.round(g / 85) * 4 + Math.round(b / 85);

/**
 * `n` flat ID colours (RGB 0..255) for the per-part ID render: none near black / white (backgrounds), the back-face
 * magenta or `avoid` (the ink colour). Throws past the 50-odd colours there are.
 */
export function idPalette(n, avoid = []) {
  const bad = [[0, 0, 0], [255, 255, 255], [255, 0, 255], ...avoid].map((c) => code(c[0], c[1], c[2]));
  const out = [];
  for (const r of LEVELS) for (const g of LEVELS) for (const b of LEVELS) {
    if (bad.includes(code(r, g, b))) continue;
    out.push([r, g, b]);
  }
  // spread consecutive IDs over the cube (neighbouring parts get unlike colours): a stride coprime to the count
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const stride = gcd(23, out.length) === 1 ? 23 : 1;
  const spread = [];
  for (let k = 0; k < out.length; k++) spread.push(out[(k * stride) % out.length]);
  if (n > spread.length) throw new Error(`idPalette: ${n} ids asked, ${spread.length} available`);
  return spread.slice(0, n);
}

/**
 * Per pixel of an ID render: the palette index, `ink` (-2) for the ink outline colour, -1 for anything else
 * (background, blended edges). `maxDist` is the largest per-channel distance accepted.
 */
export function classify(rgba, palette, ink, maxDist = 30) {
  const byCode = new Int16Array(64).fill(-1);
  palette.forEach((c, i) => { byCode[code(c[0], c[1], c[2])] = i; });
  const out = new Int16Array(rgba.length / 4);
  for (let p = 0, i = 0; i < rgba.length; i += 4, p++) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (ink && Math.abs(r - ink[0]) <= 12 && Math.abs(g - ink[1]) <= 12 && Math.abs(b - ink[2]) <= 12) { out[p] = -2; continue; }
    const id = byCode[code(r, g, b)];
    if (id >= 0) {
      const c = palette[id];
      if (Math.abs(r - c[0]) <= maxDist && Math.abs(g - c[1]) <= maxDist && Math.abs(b - c[2]) <= maxDist) { out[p] = id; continue; }
    }
    out[p] = -1;
  }
  return out;
}

/**
 * What the ink outline takes from each part: per ID, the pixels where the part is the visible surface with the
 * outline off (`visible`), and how many of those show something else with it on (`hidden`: ink, or a part that
 * was behind it). Pixels that classify as nothing in either render are skipped.
 */
export function hiddenByOutline(off, on, n) {
  const visible = new Array(n).fill(0), hidden = new Array(n).fill(0);
  for (let p = 0; p < off.length; p++) {
    const id = off[p];
    if (id < 0) continue;
    const now = on[p];
    if (now === -1) continue;
    visible[id]++;
    if (now !== id) hidden[id]++;
  }
  return { visible, hidden };
}

/**
 * The ink line along a model's silhouette, from two ID renders (classify: part ids >= 0, ink -2, other -1) of size
 * w x h: `perimeter` = model pixels (outline off) with a 4-neighbour outside the model, `outer` = ink pixels outside
 * the model (the ring past the silhouette), `inner[d - 1]` = ink pixels inside the model at 4-step distance d from
 * its outside (d = 1..maxD: ink over the model's own surface near its edge). outer / perimeter is the ring's mean
 * width in pixels.
 */
export function silhouetteInk(off, on, w, h, maxD = 12) {
  const n = w * h, dist = new Int16Array(n).fill(-1), queue = new Int32Array(n);
  let head = 0, tail = 0, perimeter = 0, outer = 0;
  const inside = (p) => off[p] >= 0;
  for (let p = 0; p < n; p++) {
    if (!inside(p)) { if (on[p] === -2) outer++; continue; }
    const x = p % w, y = (p / w) | 0;
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !inside(p - 1) || !inside(p + 1) || !inside(p - w) || !inside(p + w);
    if (edge) { perimeter++; dist[p] = 1; queue[tail++] = p; }
  }
  // distance from the outside, inward, up to maxD
  while (head < tail) {
    const p = queue[head++], d = dist[p];
    if (d >= maxD) continue;
    const x = p % w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
      if (q < 0 || q >= n || dist[q] !== -1 || !inside(q)) continue;
      dist[q] = d + 1;
      queue[tail++] = q;
    }
  }
  const inner = new Array(maxD).fill(0);
  for (let p = 0; p < n; p++) if (on[p] === -2 && dist[p] > 0) inner[dist[p] - 1]++;
  return { perimeter, outer, inner };
}

/**
 * Open-shell check of one triangle mesh: positions are welded within `eps` first (split normals or seams are not
 * holes), then every edge is counted. `boundary` edges belong to one triangle (a hole or an open card),
 * `nonManifold` ones to three or more.
 */
export function shellCheck(positions, indices, eps = 1e-5) {
  const weld = new Map(), id = new Int32Array(positions.length / 3);
  for (let v = 0; v < id.length; v++) {
    const k = `${Math.round(positions[v * 3] / eps)},${Math.round(positions[v * 3 + 1] / eps)},${Math.round(positions[v * 3 + 2] / eps)}`;
    let w = weld.get(k);
    if (w === undefined) weld.set(k, (w = weld.size));
    id[v] = w;
  }
  const edges = new Map();
  let degenerate = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = id[indices[t]], b = id[indices[t + 1]], c = id[indices[t + 2]];
    if (a === b || b === c || a === c) { degenerate++; continue; }
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const k = p < q ? p * 4194304 + q : q * 4194304 + p;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  }
  let boundary = 0, nonManifold = 0;
  for (const n of edges.values()) {
    if (n === 1) boundary++;
    else if (n > 2) nonManifold++;
  }
  return { triangles: indices.length / 3, vertices: weld.size, boundary, nonManifold, degenerate, closed: boundary === 0 };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
}

/**
 * Surfaces lying closer than the outline `width` to another layer: per layer (one draw of the model: a mesh in the
 * game), the vertices that sit OUTSIDE an outlined other layer (on the side its normals point to) within `width` of
 * its surface. Those are what an outline drawn as an inflated hull with depth (Babylon's own) inks over or hides.
 * Layers: { name, outlined, positions, normals, indices } in one shared space (the model at rest, metres).
 * Returns per layer { name, vertices, close, share, nearest } (nearest = the layer most of its close vertices hug).
 */
export function closeLayers(layers, width) {
  if (!(width > 0)) throw new Error("closeLayers: width must be positive");
  // one grid of the outlined layers' triangles; each triangle sits in every cell its box (grown by width) touches,
  // so the cell of a vertex holds every triangle within width of it
  let edgeSum = 0, edgeN = 0;
  for (const l of layers) {
    if (!l.outlined) continue;
    for (let t = 0; t < l.indices.length && edgeN < 20000; t += 3) {
      const a = l.indices[t] * 3, b = l.indices[t + 1] * 3;
      edgeSum += Math.hypot(l.positions[a] - l.positions[b], l.positions[a + 1] - l.positions[b + 1], l.positions[a + 2] - l.positions[b + 2]);
      edgeN++;
    }
  }
  const cell = Math.max(width * 2, edgeN ? (edgeSum / edgeN) * 1.5 : width * 2);
  // integer cell keys (a model spans far fewer than 2^12 cells per axis)
  const key = (x, y, z) => ((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048);
  const grid = new Map();
  const tris = [];
  layers.forEach((l, li) => {
    if (!l.outlined) return;
    const P = l.positions, N = l.normals, I = l.indices;
    for (let t = 0; t < I.length; t += 3) {
      const ia = I[t] * 3, ib = I[t + 1] * 3, ic = I[t + 2] * 3;
      const a = [P[ia], P[ia + 1], P[ia + 2]], b = [P[ib], P[ib + 1], P[ib + 2]], c = [P[ic], P[ic + 1], P[ic + 2]];
      const n = [N[ia] + N[ib] + N[ic], N[ia + 1] + N[ib + 1] + N[ic + 1], N[ia + 2] + N[ib + 2] + N[ic + 2]];
      const lo = [0, 1, 2].map((k) => Math.min(a[k], b[k], c[k]));
      const hi = [0, 1, 2].map((k) => Math.max(a[k], b[k], c[k]));
      const ti = tris.length;
      tris.push({ layer: li, a, b, c, n, lo, hi });
      const c0 = lo.map((v) => Math.floor((v - width) / cell)), c1 = hi.map((v) => Math.floor((v + width) / cell));
      for (let x = c0[0]; x <= c1[0]; x++) for (let y = c0[1]; y <= c1[1]; y++) for (let z = c0[2]; z <= c1[2]; z++) {
        const k = key(x, y, z);
        const list = grid.get(k);
        if (list) list.push(ti);
        else grid.set(k, [ti]);
      }
    }
  });
  return layers.map((l, li) => {
    const P = l.positions, nv = P.length / 3;
    let close = 0;
    const hugs = new Map();
    for (let v = 0; v < nv; v++) {
      const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
      const list = grid.get(key(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)));
      if (!list) continue;
      let best = width, bestLayer = -1, outside = false;
      for (const ti of list) {
        const t = tris[ti];
        if (t.layer === li) continue;
        // cheap reject: farther from the triangle's box than the best so far
        const dx = Math.max(t.lo[0] - p[0], 0, p[0] - t.hi[0]), dy = Math.max(t.lo[1] - p[1], 0, p[1] - t.hi[1]), dz = Math.max(t.lo[2] - p[2], 0, p[2] - t.hi[2]);
        if (dx * dx + dy * dy + dz * dz >= best * best) continue;
        const q = closestOnTriangle(p, t.a, t.b, t.c);
        const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        if (d < best) { best = d; bestLayer = t.layer; outside = dot(sub(p, q), t.n) > 0; }
      }
      if (bestLayer >= 0 && outside) {
        close++;
        hugs.set(bestLayer, (hugs.get(bestLayer) ?? 0) + 1);
      }
    }
    let nearest = null, most = 0;
    for (const [k, n] of hugs) if (n > most) { most = n; nearest = layers[k].name; }
    return { name: l.name, vertices: nv, close, share: nv ? close / nv : 0, nearest };
  });
}
