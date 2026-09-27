/**
 * Twilight lighting presets (decision: one world, one preset per area).
 * Plaza = hub / early stages, Neon = city missions, Golden = calm / tutorial, Eclipse = boss arenas.
 */
export type LookName = "plaza" | "neon" | "golden" | "eclipse";
export const LOOK_NAMES: readonly LookName[] = ["plaza", "neon", "golden", "eclipse"];

export interface Look {
  accent: string;
  sky: [string, string, string];
  /** true = a clear star field; "breaks" = a few larger stars in gaps of an overcast (rainy) sky. */
  stars: boolean | "breaks";
  sunDisc: string | null;
  eclipse: boolean;
  fog: string;
  fogDensity: number;
  hemi: { sky: string; ground: string; intensity: number };
  sun: { dir: [number, number, number]; color: string; intensity: number };
  rim: { color: string; power: number; bias: number };
  outline: { color: string; width: number };
  specular: number;
  walls: string[];
  windows: [string, string];
  windowGlow: number;
  neonSigns: boolean;
  neonLights: Array<[string, [number, number, number]]>;
  plazaLight: number;
  weather: "none" | "rain" | "embers";
  hero: { coat: string; body: string; skin: string; hair: string; blade: string; glow: string; trim: string; coatLength: number };
  /**
   * Character light (round 10 decision, src/view/charLight.ts): the hero and his weapons, enemies and training
   * dummies are lit by these three lights only (never the world's hemi / sun or the arena's lamps), scaled per group
   * and held under the bloom threshold, so the models' designed colours hold in every look and from every side.
   * Measured per material with `npm run charlight-check`.
   */
  character: {
    /** Ambient (a hemispheric light: sky from above, ground from below): the floor of the shade side. */
    hemi: { sky: string; ground: string; intensity: number };
    /** Camera-side key: lights whatever side of a character the camera sees (from up and left of the view). */
    key: { color: string; intensity: number };
    /** The world sun's direction at a character strength: the lit / shade side of the body. */
    sun: { color: string; intensity: number };
    /** Lit colour multiplier per group: the hero + weapons, enemy skins (dark palettes), props (dummies). */
    exposure: { hero: number; enemy: number; prop: number };
    /** Per group, 0..~0.3: dark lit colours rise more than bright ones (luminance^-lift, hue kept). */
    lift: { hero: number; enemy: number; prop: number };
    /**
     * Saturation kept in the lit colour, 0..1 (bright colours keep more): the look's ACES tone map and contrast
     * saturate mid tones (the cobalt coat came out royal blue), this hands the post chain less so the result matches.
     */
    saturation: number;
    /** Enemy rim fresnel: the look's rim colour times this. */
    rim: number;
    /** Lit colours stay under this share of the look's bloom threshold (a soft shoulder): no character halos. */
    bloomGuard: number;
  };
  enemy: { body: string; dark: string; eye: string; horn: string; eyeGlow: number };
  slash: [string, string];
  spark: [string, string, string];
  magic: { fire: string; thunder: string; surge: string; gun: string };
  post: { contrast: number; exposure: number; bloomThreshold: number; bloomWeight: number; vignette: number; vignetteColor: string; grain: number };
}

const plaza: Look = {
  accent: "#ff8a3d",
  sky: ["#1c0d30", "#6b2a6e", "#ff8a4a"],
  stars: true,
  sunDisc: "#ffb35a",
  eclipse: false,
  fog: "#5a2a55",
  fogDensity: 0.02,
  hemi: { sky: "#b07ad8", ground: "#3a1830", intensity: 0.55 },
  sun: { dir: [0.75, -0.55, -0.4], color: "#ffb070", intensity: 1.35 },
  rim: { color: "#ff7a3a", power: 1.6, bias: 0.05 },
  outline: { color: "#1c0d30", width: 0.014 },
  specular: 0.1,
  walls: ["#6a3a5e", "#8a4a4a", "#5a3a70", "#9a5a48", "#4a2e5a"],
  windows: ["#ffc070", "#7fe8ff"],
  windowGlow: 0.6,
  neonSigns: false,
  neonLights: [],
  plazaLight: 18,
  weather: "none",
  hero: { coat: "#1f1a2e", body: "#2b2140", skin: "#f2cfb8", hair: "#bdb6c9", blade: "#e8ecf8", glow: "#ff3d9a", trim: "#ff8a3d", coatLength: 0.7 },
  character: {
    hemi: { sky: "#e4dcf0", ground: "#403844", intensity: 0.6 },
    key: { color: "#f6f4ff", intensity: 1.45 },
    sun: { color: "#ffe6cc", intensity: 0.45 },
    exposure: { hero: 0.95, enemy: 1.2, prop: 0.95 },
    lift: { hero: 0.1, enemy: 0.25, prop: 0.1 },
    saturation: 0.6,
    rim: 0.7,
    bloomGuard: 0.95,
  },
  enemy: { body: "#3a2250", dark: "#1a0c26", eye: "#ff3d9a", horn: "#4de8ff", eyeGlow: 1.2 },
  slash: ["#ffffff", "#ff3d9a"],
  spark: ["#ffffff", "#ffd36b", "#ff3d9a"],
  magic: { fire: "#ff7a2a", thunder: "#4de8ff", surge: "#ff3d9a", gun: "#4de8ff" },
  post: { contrast: 1.3, exposure: 1.08, bloomThreshold: 0.6, bloomWeight: 0.6, vignette: 2.2, vignetteColor: "#1c0d30", grain: 6 },
};

export const LOOKS: Record<LookName, Look> = {
  plaza,
  neon: {
    ...plaza,
    accent: "#ff3d9a",
    sky: ["#03040a", "#0e0c26", "#3a1840"],
    stars: "breaks", // rain: stars only through a few gaps in the cloud (user decision "Neon sky")
    sunDisc: null,
    fog: "#0c0a1e",
    fogDensity: 0.032,
    hemi: { sky: "#4a4ab8", ground: "#0a0614", intensity: 0.3 },
    sun: { dir: [0.4, -0.8, -0.4], color: "#6a78ff", intensity: 0.45 },
    rim: { color: "#4de8ff", power: 1.7, bias: 0.05 },
    specular: 0.9,
    walls: ["#2a2440", "#1f1a33", "#352a4a", "#2a2038", "#3a2c50"],
    windows: ["#ff5ab4", "#6ff0ff"],
    windowGlow: 1.1,
    neonSigns: true,
    neonLights: [["#ff3d9a", [-7, 2.5, 9]], ["#4de8ff", [8, 2.5, 6]], ["#ff3d9a", [3, 2.5, -9]]],
    weather: "rain",
    hero: { ...plaza.hero, coat: "#14121e", trim: "#4de8ff" },
    character: {
      hemi: { sky: "#c4ccff", ground: "#201c34", intensity: 0.6 },
      key: { color: "#eef4ff", intensity: 1.45 },
      sun: { color: "#ffb4dc", intensity: 0.45 },
      exposure: { hero: 0.95, enemy: 1.2, prop: 0.95 },
      lift: { hero: 0.1, enemy: 0.25, prop: 0.1 },
      saturation: 0.55,
      rim: 0.7,
      bloomGuard: 0.95,
    },
    post: { contrast: 1.35, exposure: 1.05, bloomThreshold: 0.5, bloomWeight: 0.8, vignette: 2.6, vignetteColor: "#05060f", grain: 10 },
  },
  golden: {
    ...plaza,
    accent: "#ffb347",
    sky: ["#2f5fa8", "#e8955a", "#f2b878"],
    stars: false,
    sunDisc: "#fff0c0",
    fog: "#f0b890",
    fogDensity: 0.011,
    hemi: { sky: "#ffe6c8", ground: "#7a4a5a", intensity: 0.85 },
    sun: { dir: [0.7, -0.6, -0.4], color: "#ffd9a0", intensity: 1.8 },
    rim: { color: "#ffcf70", power: 2, bias: 0.04 },
    walls: ["#e8a87c", "#d98a6a", "#c9a0b8", "#f0c08a", "#b88aa8"],
    windows: ["#fff0c8", "#ffe0a0"],
    windowGlow: 0.35,
    plazaLight: 6,
    hero: { ...plaza.hero, coat: "#2a2440", trim: "#ffb347" },
    character: {
      hemi: { sky: "#fff0dc", ground: "#5a4448", intensity: 0.6 },
      key: { color: "#fffaf0", intensity: 1.4 },
      sun: { color: "#ffe4c0", intensity: 0.5 },
      exposure: { hero: 0.95, enemy: 1.2, prop: 0.95 },
      lift: { hero: 0.1, enemy: 0.25, prop: 0.1 },
      saturation: 0.65,
      rim: 0.7,
      bloomGuard: 0.95,
    },
    slash: ["#ffffff", "#ffb347"],
    spark: ["#ffffff", "#ffe08a", "#ff8a3d"],
    magic: { ...plaza.magic, surge: "#ffb347", thunder: "#fff27a" },
    post: { contrast: 1.18, exposure: 1.0, bloomThreshold: 0.75, bloomWeight: 0.4, vignette: 1.6, vignetteColor: "#5a2a2a", grain: 4 },
  },
  eclipse: {
    ...plaza,
    accent: "#ff2a4a",
    sky: ["#040206", "#240a20", "#7a1426"],
    sunDisc: null,
    eclipse: true,
    fog: "#240818",
    fogDensity: 0.027,
    hemi: { sky: "#8a4a9a", ground: "#160610", intensity: 0.42 },
    sun: { dir: [0.3, -0.9, -0.4], color: "#ff6070", intensity: 1.25 },
    rim: { color: "#ff2a4a", power: 1.5, bias: 0.05 },
    walls: ["#2a1824", "#3a1a2a", "#241428", "#301a2c", "#1e1020"],
    windows: ["#ff6a4a", "#ffb0b8"],
    windowGlow: 0.8,
    weather: "embers",
    hero: { ...plaza.hero, coat: "#1a1016", trim: "#ff2a4a", glow: "#ff2a4a" },
    character: {
      hemi: { sky: "#f0d4e0", ground: "#301c24", intensity: 0.6 },
      key: { color: "#fff0f2", intensity: 1.45 },
      sun: { color: "#ffa8b0", intensity: 0.4 },
      // the eclipse enemy body (#2a1020) is half as bright as the other looks' (#3a2250): twice the lift to read
      exposure: { hero: 0.95, enemy: 2, prop: 0.95 },
      lift: { hero: 0.1, enemy: 0.25, prop: 0.1 },
      saturation: 0.55,
      rim: 0.7,
      bloomGuard: 0.95,
    },
    enemy: { ...plaza.enemy, body: "#2a1020", eye: "#ffd0a0", horn: "#ff2a4a" },
    slash: ["#ffffff", "#ff2a4a"],
    spark: ["#ffffff", "#ffb070", "#ff2a4a"],
    magic: { ...plaza.magic, surge: "#ff2a4a" },
    post: { contrast: 1.4, exposure: 1.0, bloomThreshold: 0.52, bloomWeight: 0.75, vignette: 3, vignetteColor: "#040206", grain: 12 },
  },
};
