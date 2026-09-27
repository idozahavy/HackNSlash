import { DynamicTexture, Texture, type Scene } from "@babylonjs/core";
import type { Look } from "./looks";
import { Rng } from "../core/rng";

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

/**
 * A canvas-drawn texture. It REPEATS by default: Babylon's DynamicTexture clamps its UVs, so any surface
 * whose UVs leave 0..1 (a tiled wall, `uScale` 3, a `vScale` -1 flip) drew the texture's edge row as a flat
 * colour (round 11: the field's walls, the arena's sky dome and stars). Pass `clamp` only for a texture
 * that must not bleed across its edges (the particle dot, the sky gradient) and keep its UVs inside 0..1.
 */
export function canvasTexture(name: string, w: number, h: number, draw: Draw, scene: Scene, opts: { mips?: boolean; alpha?: boolean; clamp?: boolean } = {}): DynamicTexture {
  const t = new DynamicTexture(name, { width: w, height: h }, scene, opts.mips ?? true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  draw(g, w, h);
  t.update(true);
  t.hasAlpha = !!opts.alpha;
  t.wrapU = t.wrapV = opts.clamp ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
  return t;
}

/**
 * Vertical sky gradient (clamped: the zenith and horizon rows must not blend into each other). The dome
 * flips it with `vScale` -1 AND `vOffset` 1 so its UVs stay in 0..1: a bare `vScale` -1 put every UV at
 * v <= 0, which the clamp turned into one flat horizon colour over the whole sky.
 */
export function skyTexture(look: Look, scene: Scene): DynamicTexture {
  return canvasTexture("sky", 64, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, look.sky[0]);
    gr.addColorStop(0.42, look.sky[1]);
    gr.addColorStop(0.5, look.sky[2]);
    gr.addColorStop(1, look.sky[2]);
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }, scene, { mips: false, clamp: true });
}

export function starTexture(scene: Scene): DynamicTexture {
  const r = new Rng(7);
  return canvasTexture("stars", 1024, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      const s = r.next() < 0.06 ? 1.6 : 0.8;
      g.fillStyle = `rgba(255,255,255,${0.25 + r.next() * 0.75})`;
      g.fillRect(r.next() * w, r.next() * h * 0.5, s, s);
    }
  }, scene, { alpha: true });
}

/** Soft round dot used by every particle system. */
export function dotTexture(scene: Scene): DynamicTexture {
  return canvasTexture("dot", 64, 64, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.25, "rgba(255,255,255,.85)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, w);
  }, scene, { alpha: true, clamp: true });
}

/** Warm cobblestone plaza with a painted ring (Twilight family floor). */
export function cobbleTexture(look: Look, scene: Scene): DynamicTexture {
  const r = new Rng(42);
  const t = canvasTexture("cobble", 2048, 2048, (g, S) => {
    const c = S / 2;
    g.fillStyle = "#3c2438";
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 46) {
      for (let x = (y / 46) % 2 ? 23 : 0; x < S; x += 46) {
        g.fillStyle = `hsl(${330 + r.next() * 25} 18% ${34 + r.next() * 14}%)`;
        roundRect(g, x + 3, y + 3, 40, 40, 11);
        g.fill();
      }
    }
    // painted plaza ring: kept faint so it never competes with the lock-on ring
    g.strokeStyle = hexA(look.accent, 0.3);
    g.lineWidth = 8;
    g.beginPath();
    g.arc(c, c, 520, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = "rgba(77,232,255,.18)";
    g.lineWidth = 4;
    g.setLineDash([40, 30]);
    g.beginPath();
    g.arc(c, c, 560, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }, scene);
  t.anisotropicFilteringLevel = 16; // the camera sees the floor at a grazing angle
  return t;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
