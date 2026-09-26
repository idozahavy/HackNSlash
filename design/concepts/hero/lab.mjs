// Shading calibration: primitives through the toon filters. Not part of the sheet.
import { part, tube, spline, taper, toonFilter } from "./ink.mjs";

const skin = { c: "#f7d9c4", ln: "#7a3b3b" };
const navy = { c: "#2f4272", ln: "#0f1426" };
const boot = { c: "#5a2233", ln: "#1a0810" };

export function lab() {
  const circ = (cx, cy, r) => `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
  let defs = "", body = "";
  const Rs = [14, 24, 36], Ts = [0.25, 0.5, 0.8];
  let i = 0;
  for (const R of Rs) for (const t of Ts) {
    const id = `lab${i}`;
    defs += toonFilter(id, R, { soft: t, gloss: true, deepD: R * 0.3 });
    const x = 90 + (i % 9) * 170;
    body += part(circ(x, 90, 70), skin, { v: "__" + id }).replace(`url(#tn-__${id})`, `url(#${id})`);
    body += part(circ(x, 250, 70), navy, { v: "__" + id }).replace(`url(#tn-__${id})`, `url(#${id})`);
    body += part(tube([[x - 20, 350], [x + 10, 430], [x - 5, 510]], [60, 50, 34]), boot, { v: "__" + id }).replace(`url(#tn-__${id})`, `url(#${id})`);
    body += `<text x="${x}" y="560" fill="#fff" font-size="16" text-anchor="middle">D${R} soft${t}</text>`;
    i++;
  }
  return `<defs>${defs}</defs>${body}`;
}
