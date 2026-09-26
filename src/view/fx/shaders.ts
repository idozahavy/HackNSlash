import { Color3, Constants, Effect, Mesh, ShaderMaterial, VertexData, type Scene } from "@babylonjs/core";

/**
 * Additive VFX shaders. Every effect is drawn with ONE+ONE blending and no depth write, so it glows
 * over the scene without sorting problems; bloom lifts the bright cores.
 */

// Trail ribbon: uv.x = age along the trail (0 = newest), uv.y = across (0 = blade base, 1 = tip).
Effect.ShadersStore.hnsTrailVertexShader = `
precision highp float;
attribute vec3 position; attribute vec2 uv;
uniform mat4 viewProjection;
varying vec2 vUV;
void main(void) { vUV = uv; gl_Position = viewProjection * vec4(position, 1.0); }`;
Effect.ShadersStore.hnsTrailFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 core; uniform vec3 edge; uniform float fade; uniform float gain;
void main(void) {
  float age = clamp(vUV.x, 0.0, 1.0), v = vUV.y;
  float along = pow(1.0 - age, 1.3);
  // a crescent: almost clear toward the hilt, a hot thin rim along the tip's path
  float across = v * v * v * (1.0 - 0.6 * smoothstep(0.97, 1.0, v));
  float rim = smoothstep(0.8, 0.975, v) * (1.0 - smoothstep(0.985, 1.0, v));
  float hot = rim * pow(1.0 - age, 1.8);
  vec3 col = mix(edge, core, hot);
  gl_FragColor = vec4(col * (along * across * 0.8 + hot * 1.4) * fade * gain, 1.0);
}`;

// Arc / ring: uv.x = along the arc (0..1), uv.y = inner (0) to outer (1) radius.
Effect.ShadersStore.hnsArcVertexShader = `
precision highp float;
attribute vec3 position; attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main(void) { vUV = uv; gl_Position = worldViewProjection * vec4(position, 1.0); }`;
Effect.ShadersStore.hnsArcFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform float head; uniform float tail; uniform float fade; uniform float gain;
uniform vec3 core; uniform vec3 edge;
void main(void) {
  float s = vUV.x, v = vUV.y;
  if (s > head) discard;
  float along = tail > 4.0 ? 1.0 : smoothstep(head - tail, head, s);
  float across = smoothstep(0.2, 0.9, v) * (1.0 - smoothstep(0.955, 1.0, v));
  across *= across;
  float hot = smoothstep(0.78, 0.97, v);
  vec3 col = mix(edge, core, hot);
  gl_FragColor = vec4(col * along * across * fade * gain, 1.0);
}`;

// Particles: pre-built camera-facing quads with a per-vertex colour; soft round falloff.
Effect.ShadersStore.hnsDotVertexShader = `
precision highp float;
attribute vec3 position; attribute vec2 uv; attribute vec4 color;
uniform mat4 viewProjection;
varying vec2 vUV; varying vec4 vColor;
void main(void) { vUV = uv; vColor = color; gl_Position = viewProjection * vec4(position, 1.0); }`;
Effect.ShadersStore.hnsDotFragmentShader = `
precision highp float;
varying vec2 vUV; varying vec4 vColor;
void main(void) {
  vec2 q = vUV * 2.0 - 1.0;
  float d = dot(q, q);
  if (d > 1.0) discard;
  float k = 1.0 - d;
  k *= k;
#ifdef ADD
  gl_FragColor = vec4(vColor.rgb * vColor.a * k, 1.0);
#else
  gl_FragColor = vec4(vColor.rgb, vColor.a * k);
#endif
}`;

function base(m: ShaderMaterial, additive: boolean): ShaderMaterial {
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.alphaMode = additive ? Constants.ALPHA_ONEONE : Constants.ALPHA_COMBINE;
  return m;
}

export function trailMaterial(scene: Scene, name: string, core: Color3, edge: Color3, gain: number): ShaderMaterial {
  const m = new ShaderMaterial(name, scene, { vertex: "hnsTrail", fragment: "hnsTrail" }, {
    attributes: ["position", "uv"], uniforms: ["viewProjection", "core", "edge", "fade", "gain"], needAlphaBlending: true,
  });
  m.setColor3("core", core);
  m.setColor3("edge", edge);
  m.setFloat("fade", 1);
  m.setFloat("gain", gain);
  return base(m, true);
}

export function arcMaterial(scene: Scene, name: string, core: Color3, edge: Color3): ShaderMaterial {
  const m = new ShaderMaterial(name, scene, { vertex: "hnsArc", fragment: "hnsArc" }, {
    attributes: ["position", "uv"], uniforms: ["worldViewProjection", "head", "tail", "fade", "gain", "core", "edge"], needAlphaBlending: true,
  });
  m.setColor3("core", core);
  m.setColor3("edge", edge);
  m.setFloat("head", 1.001);
  m.setFloat("tail", 10);
  m.setFloat("fade", 1);
  m.setFloat("gain", 2);
  return base(m, true);
}

export function dotMaterial(scene: Scene, name: string, additive: boolean): ShaderMaterial {
  const m = new ShaderMaterial(name, scene, { vertex: "hnsDot", fragment: "hnsDot" }, {
    attributes: ["position", "uv", "color"], uniforms: ["viewProjection"], needAlphaBlending: true, defines: additive ? ["#define ADD"] : [],
  });
  return base(m, additive);
}

/**
 * Ring sector (annulus piece) mesh. Angle 0 = +z (plane "xz", lying flat) or +y (plane "xy",
 * standing up); positive angles go toward +x. uv.x runs along the arc, uv.y from r0 to r1.
 */
export function arcMesh(scene: Scene, name: string, r0: number, r1: number, a0: number, a1: number, seg: number, plane: "xz" | "xy"): Mesh {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const s = i / seg, a = ((a0 + (a1 - a0) * s) * Math.PI) / 180;
    const sx = Math.sin(a), c = Math.cos(a);
    if (plane === "xz") pos.push(sx * r0, 0, c * r0, sx * r1, 0, c * r1);
    else pos.push(sx * r0, c * r0, 0, sx * r1, c * r1, 0);
    uv.push(s, 0, s, 1);
    if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const m = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.uvs = uv;
  vd.indices = idx;
  vd.applyToMesh(m);
  m.isPickable = false;
  return m;
}

// Beam: a camera-facing strip. uv.x = along (0 = start, 1 = end), uv.y = across (0..1).
Effect.ShadersStore.hnsBeamVertexShader = Effect.ShadersStore.hnsTrailVertexShader!;
Effect.ShadersStore.hnsBeamFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 core; uniform vec3 edge; uniform float fade; uniform float gain; uniform float falloff;
void main(void) {
  float across = 1.0 - abs(vUV.y * 2.0 - 1.0);
  float body = across * across;
  float hot = smoothstep(0.55, 1.0, across);
  float along = pow(1.0 - clamp(vUV.x, 0.0, 1.0), falloff);
  vec3 col = mix(edge, core, hot);
  gl_FragColor = vec4(col * (body * 0.7 + hot) * along * fade * gain, 1.0);
}`;

export function beamMaterial(scene: Scene, name: string, core: Color3, edge: Color3): ShaderMaterial {
  const m = new ShaderMaterial(name, scene, { vertex: "hnsBeam", fragment: "hnsBeam" }, {
    attributes: ["position", "uv"], uniforms: ["viewProjection", "core", "edge", "fade", "gain", "falloff"], needAlphaBlending: true,
  });
  m.setColor3("core", core);
  m.setColor3("edge", edge);
  m.setFloat("fade", 1);
  m.setFloat("gain", 2);
  m.setFloat("falloff", 0.6);
  return base(m, true);
}
