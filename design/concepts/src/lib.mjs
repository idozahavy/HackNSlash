// Drawing helpers for the art-direction sheets. The shapes themselves are hand-authored paths in
// the per-style modules; these helpers only wrap them in fill + clipped shade + ink outline.

let clipId = 0;

/**
 * A style's pen: ink colour and line weight shared by every part of every figure in that style.
 * P(d, fill, shades, opts): a filled part. `shades` are [d, fill] shapes clipped to the part, so
 * shadow/highlight shapes can be drawn loosely and still stay inside the part. Outline drawn last.
 * L(d, w, color): an interior ink line (fold, seam, lid). Poly(points, fill): flat facet.
 */
export function pen({ ink, w, prefix }) {
  const P = (d, fill, shades = [], o = {}) => {
    const sw = o.w ?? w;
    let out = `<path d="${d}" fill="${fill}"/>`;
    const rims = o.rims ?? [];
    if (shades.length || rims.length) {
      const id = `${prefix}c${++clipId}`;
      // rims: [d, width, colour] strokes along an edge; clipped, only the inner half shows (a crisp rim light)
      out = `<clipPath id="${id}"><path d="${d}"/></clipPath>` + out +
        `<g clip-path="url(#${id})">${shades.map(([sd, sf, op]) => `<path d="${sd}" fill="${sf}"${op != null ? ` opacity="${op}"` : ""}/>`).join("")}` +
        rims.map(([rd, rw, rc]) => `<path d="${rd}" fill="none" stroke="${rc ?? o.rimColor}" stroke-width="${rw}" stroke-linecap="round" stroke-linejoin="round"/>`).join("") + `</g>`;
    }
    if (sw > 0) out += `<path d="${d}" fill="none" stroke="${o.ink ?? ink}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
    return out;
  };
  const L = (d, lw = w * 0.6, color = ink, o = "") =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"${o}/>`;
  const F = (d, fill, o = "") => `<path d="${d}" fill="${fill}"${o}/>`;
  const Poly = (pts, fill, edge) =>
    `<polygon points="${pts}" fill="${fill}" stroke="${edge ?? fill}" stroke-width="${edge ? 0.9 : 0.6}" stroke-linejoin="round"/>`;
  return { P, L, F, Poly, ink, w };
}

/** Group with an optional transform. */
export const G = (t, ...kids) => `<g${t ? ` transform="${t}"` : ""}>${kids.join("")}</g>`;
