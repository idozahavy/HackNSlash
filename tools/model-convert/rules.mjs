/**
 * Per-model conversion rules for npm run model-convert: what the contract text (design/models/contract.json,
 * "holds" / "restPose" / materials "use") says about where each part is, read into numbers the converter can
 * use. Everything is in glTF FILE space (metres, +Y up, facing +Z, the character's RIGHT at -X), rest pose.
 * Right-side specs are written once and mirrored (x negated, R <-> L names swapped).
 *
 * Points: [x, y, z], a contract node name ("shR" = its world position) or [node, [dx, dy, dz]].
 *
 *   orient     "upright" (characters, props: +Y up from the file, yaw found from the mirror-symmetry plane,
 *              front from the contract's FRONT material (eyes / target) or the toes) or "reference"
 *              (weapons: registered onto the approved v1 model, design/models/production/glb/<id>.glb).
 *   fit        upright models: sole height, top height (hair / horn tips), optional eye height (the FRONT
 *              material's centre: a steadier scale than the top when the eyes are found), and the height band
 *              whose horizontal centre goes to centre.x / centre.z (the feet: heel -0.08 to toe +0.18 -> 0.05).
 *   regions    per joint node: primitives whose normalised distance (1 = on the nominal surface) scores each
 *              face: seg (capsule chain; r = radius or [across, depth]; end = radius past the ends; hollow =
 *              faces deeper inside than this pay extra: a skirt around the thighs), ell (ellipsoid), box (a
 *              panel's volume; pad = falloff outside), ring (flat torus: the wisp halo).
 *   materialNodes  faces of these materials (inside the optional region) belong to that node, and only they.
 *   only       a node made of these materials only (soft: other colours pay a penalty there).
 *   bias       soft pull of faces of some materials (inside the optional box) toward a node.
 *   chains     limbs whose pose is measured and straightened (T / A / bent input -> the rest pose). Links
 *              rotate rigidly about their pivots (template = the rest-pose polyline the pose search fits;
 *              stations = the arc-length span it scores). root = the cut from the body: "lateral" (arms: the
 *              torso's side plane x = const) or "joint" (a plane through the pivot); joints = cuts between links
 *              (a plane at `point`, normal from a to b, turned with the links).
 *   cuts       planar body cuts (neck, waist): inside the region, faces labelled a or b go to b on the +normal
 *              side and to a on the other.
 *   allow      the nodes each material may appear on (contract "use" text); other faces take their nearest
 *              allowed material. { not: [...] } = every node except these.
 *   zones      where a material may appear in space ({ inside: region } / { outside: region }, rest pose):
 *              for materials that share a colour on one node (the dummy's sash and target disc).
 *   caps       per node: "inset" = the node is a decal-like patch (eyes) whose cap sinks inward and whose hole
 *              in the parent is closed flat.
 */

const POINT_KEYS = new Set(["point", "pivot", "ell", "ring"]);

function mirrorPoint(p, names) {
  if (typeof p === "string") return names[p] ?? p;
  if (Array.isArray(p) && typeof p[0] === "string") return [names[p[0]] ?? p[0], [-p[1][0], p[1][1], p[1][2]]];
  return [-p[0], p[1], p[2]];
}

/** Deep copy of a right-side spec as the left one: x negated on points / normals / boxes, R <-> L names. */
export function mirror(v, names, key = "") {
  if (typeof v === "string") return names[v] ?? v;
  if (typeof v === "number") return key === "side" || key === "x" ? -v : v;
  if (Array.isArray(v)) {
    if (POINT_KEYS.has(key) || (key === "c" && v.length === 3)) return mirrorPoint(v, names);
    if (key === "c" && v.length === 2) return [-v[0], v[1]]; // a vertical cylinder's (x, z)
    if (key === "seg" || key === "template") return v.map((p) => mirrorPoint(p, names));
    if (key === "normal") return [-v[0], v[1], v[2]];
    if (key === "box") return [[-v[1][0], v[0][1], v[0][2]], [-v[0][0], v[1][1], v[1][2]]];
    return v.map((x) => mirror(x, names));
  }
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mirror(x, names, k)]));
  return v;
}

const LR = (right, names) => [right, mirror(right, names)];
/** { node: prims } for a right-side node and its mirror. */
const regionLR = (node, prims, names) => ({ [node]: prims, [names[node]]: mirror(prims, names, "prims") });

/* ---------------------------------------------------------------- hero */

const HERO = { shR: "shL", elR: "elL", wrR: "wrL", hipR: "hipL", knR: "knL", tailR: "tailL", armR: "armL", legR: "legL" };

const hero = {
  orient: "upright",
  fit: { soleY: -0.03, topY: 2.015, eyeY: 1.8, centre: { y: [-0.03, 0.09], x: 0, z: 0.05 } },
  regions: {
    head: [{ seg: [[0, 1.58, 0], [0, 1.72, 0]], r: 0.065, end: 0.04 }, { ell: [0, 1.84, -0.03], r: [0.19, 0.21, 0.19] }],
    torso: [{ seg: [[0, 1.04, 0.035], [0, 1.6, 0.035]], r: [0.2, 0.17], end: 0.06 }],
    hips: [{ seg: [[0, 0.9, 0.01], [0, 1.0, 0.01]], r: [0.18, 0.13], end: 0.05 }],
    ...regionLR("shR", [{ seg: [["shR", [0, 0.04, 0]], "elR"], r: 0.085, end: 0.05 }], HERO),
    ...regionLR("elR", [{ seg: ["elR", ["wrR", [0, 0.03, 0]]], r: 0.075, end: 0.035 }], HERO),
    ...regionLR("wrR", [{ ell: ["wrR", [0, -0.005, 0]], r: [0.095, 0.1, 0.095] }], HERO),
    ...regionLR("hipR", [{ seg: ["hipR", "knR"], r: 0.095, end: 0.05 }], HERO),
    ...regionLR("knR", [
      { seg: ["knR", ["knR", [0, -0.43, 0]]], r: 0.085, end: 0.04 },
      { seg: [["knR", [0, -0.47, -0.06]], ["knR", [0, -0.47, 0.15]]], r: 0.075, end: 0.04 },
    ], HERO),
    // coat tails: panels behind the legs from the waist down to y 0.33
    ...regionLR("tailR", [{ box: [[-0.3, 0.3, -0.34], [-0.01, 1.04, -0.09]], pad: 0.05 }], HERO),
  },
  materialNodes: [],
  // the tails are coat cloth (cobalt outside, ember lining inside): trousers and belt behind them are not;
  // the head is skin, hair and face details: the collar around the neck is not
  only: {
    tailR: ["heroCoat", "heroCoatLining"], tailL: ["heroCoat", "heroCoatLining"],
    head: ["heroSkin", "heroHair", "heroHairTip", "heroEyeWhite", "heroIris", "heroInk"],
  },
  bias: [
    // the coat below the belt is the tails (the concept's open front panels swing with them); behind the
    // body the tails reach up to the waist
    ...LR({ materials: ["heroCoat", "heroCoatLining"], box: [[-1, -1, -1], [0, 0.93, 0.3]], prefer: "tailR", weight: 1.5 }, HERO),
    ...LR({ materials: ["heroCoat", "heroCoatLining"], box: [[-1, 0.9, -1], [0, 1.0, -0.1]], prefer: "tailR", weight: 1.0 }, HERO),
    ...LR({ materials: ["heroBoots", "heroSoles"], box: [[-1, -1, -1], [0, 0.6, 1]], prefer: "knR", weight: 1.5 }, HERO),
    // (not heroHairTip: it shares the collar lining's colour; its place puts it on the head anyway)
    { materials: ["heroHair", "heroSkin", "heroEyeWhite", "heroIris"], prefer: "head", weight: 1.0 },
  ],
  chains: [
    ...LR({
      name: "armR", side: -1, abduct: [-15, 120], flex: [-45, 60],
      // the torso keeps |x| < 0.215 (chest 0.42 wide): past its side near the shoulder is the arm
      root: { kind: "lateral", x: -0.215, y: [1.15, 1.85], dome: 0.35 },
      links: [
        { node: "shR", pivot: "shR", template: ["shR", "elR"], stations: [0.1, 0.33], r: 0.085 },
        { node: "elR", carry: ["wrR"], pivot: "elR", template: ["elR", "wrR", ["wrR", [0, -0.09, 0]]], stations: [0.04, 0.42], r: 0.08 },
      ],
      joints: [
        // the sleeve's edge, just above the elbow joint
        { a: "shR", b: "elR", point: ["elR", [0, 0.01, 0]], normal: [0, -1, 0], linkA: 0, linkB: 1, radius: 0.13 },
        // the forearm runs "down to the wrist": its cuff hides the top of the fist (centred on wrR); the
        // fist is wider than the cuff, so the cut stays inside the cuff's tube
        { a: "elR", b: "wrR", point: ["wrR", [0, 0.025, 0]], normal: [0, -1, 0], linkA: 1, linkB: 1, radius: 0.12, tube: 0.068 },
      ],
    }, HERO),
    ...LR({
      name: "legR", side: -1, abduct: [-15, 40], flex: [-35, 45],
      // a vinyl figure's pelvis ends like briefs at the crotch and hides the top of the thigh (the joint is 8 cm up)
      root: { kind: "joint", a: "hips", b: "hipR", point: ["hipR", [0, -0.08, 0]], normal: [0, -1, 0], radius: 0.15, dome: 0.4 },
      links: [
        { node: "hipR", pivot: "hipR", template: ["hipR", "knR"], stations: [0.1, 0.46], r: 0.095 },
        { node: "knR", pivot: "knR", template: ["knR", ["knR", [0, -0.43, 0]], ["knR", [0, -0.47, 0.15]]], stations: [0.05, 0.55], r: 0.085 },
      ],
      // the trouser leg of the thigh ends just below the knee joint, over the top of the shin
      joints: [{ a: "hipR", b: "knR", point: ["knR", [0, -0.005, 0]], normal: [0, -1, 0], linkA: 0, linkB: 1, radius: 0.14 }],
    }, HERO),
  ],
  cuts: [
    // the neck from y 1.62 is the head's (its bottom hidden in the collar); the collar's inside (radius
    // 0.075 and out) stays with the torso
    { a: "torso", b: "head", point: [0, 1.615, 0], normal: [0, 1, 0], region: { cyl: { c: [0, 0], r: 0.07, y: [1.5, 1.74] } } },
    // the chest starts at y 1.00, the belt (hips) reaches a little over it
    { a: "hips", b: "torso", point: [0, 1.015, 0], normal: [0, 1, 0], region: { cyl: { c: [0, 0.02], r: 0.3, y: [0.9, 1.1] } } },
  ],
  allow: {
    heroSkin: ["head"], heroHair: ["head"], heroHairTip: ["head"], heroEyeWhite: ["head"], heroIris: ["head"], heroInk: ["head"],
    heroGlow: ["elR"], heroMetal: ["shR", "shL", "elR"], heroBoots: ["knR", "knL"], heroSoles: ["knR", "knL"],
    heroCoatLining: ["torso", "hips", "tailR", "tailL"],
    heroCoat: ["torso", "hips", "shR", "shL", "elR", "elL", "tailR", "tailL"],
    heroSuit: { not: ["head"] }, heroStrap: { not: ["head"] }, heroTrim: { not: ["head"] },
  },
};

/* ---------------------------------------------------------------- imp */

const IMP = { impArmR: "impArmL", impLegR: "impLegL", armR: "armL", legR: "legL" };
const impArmTemplate = ["impArmR", ["impArmR", [-0.03, -0.25, -0.02]], ["impArmR", [-0.02, -0.5, 0.1]], ["impArmR", [-0.02, -0.6, 0.14]]];
const impLegTemplate = ["impLegR", ["impLegR", [-0.03, -0.21, 0.1]], ["impLegR", [-0.02, -0.4, -0.04]], ["impLegR", [-0.02, -0.43, 0.13]]];

const imp = {
  orient: "upright",
  fit: { soleY: 0.003, topY: 1.175, eyeY: 1.006, centre: { y: [0.0, 0.1], x: 0, z: 0.05 } },
  regions: {
    // "optional small hip piece only", under the waist (the body is the torso "from the waist up")
    impPelvis: [{ ell: [0, 0.43, 0], r: [0.11, 0.085, 0.085] }],
    impBody: [
      { seg: [[0, 0.52, -0.01], [0, 0.8, 0.02]], r: [0.17, 0.15], end: 0.07 },
      { ell: [0, 0.97, 0.07], r: [0.21, 0.19, 0.19] },
      { ell: [0, 1.1, -0.02], r: [0.28, 0.16, 0.2] },
      { ell: [0, 0.72, -0.17], r: [0.08, 0.1, 0.08] },
    ],
    impEyes: [{ ell: [0, 1.006, 0.226], r: [0.14, 0.035, 0.03] }],
    impTail: [{ seg: ["impTail", ["impTail", [0.04, -0.07, -0.22]], ["impTail", [0.1, -0.05, -0.42]]], r: 0.035, end: 0.03 }],
    ...regionLR("impArmR", [{ seg: impArmTemplate, r: 0.055, end: 0.04 }], IMP),
    ...regionLR("impLegR", [
      { seg: impLegTemplate.slice(0, 3), r: 0.06, end: 0.04 },
      { seg: [["impLegR", [-0.02, -0.42, -0.05]], ["impLegR", [-0.02, -0.42, 0.14]]], r: 0.05, end: 0.03 },
    ], IMP),
  },
  materialNodes: [{ materials: ["glow"], node: "impEyes" }],
  bias: [],
  chains: [
    ...LR({
      name: "armR", side: -1, abduct: [-15, 120], flex: [-45, 60],
      root: { kind: "joint", a: "impBody", b: "impArmR", point: ["impArmR", [0, 0.015, 0]], normal: [-0.12, -0.99, -0.08], radius: 0.08, dome: 0.4 },
      links: [{ node: "impArmR", pivot: "impArmR", template: impArmTemplate, stations: [0.07, 0.62], r: 0.06 }],
      joints: [],
    }, IMP),
    ...LR({
      name: "legR", side: -1, abduct: [-10, 30], flex: [-25, 25],
      // "the whole leg must be below the node" (the game squashes it along Y): a flat cut at the node's height
      root: { kind: "joint", a: "impPelvis", b: "impLegR", labels: ["impPelvis", "impBody", "impLegR"], point: "impLegR", normal: [0, -1, 0], radius: 0.085, dome: 0 },
      links: [{ node: "impLegR", pivot: "impLegR", template: impLegTemplate, stations: [0.06, 0.6], r: 0.06 }],
      joints: [],
    }, IMP),
  ],
  cuts: [
    // the waist: the body node's height
    { a: "impPelvis", b: "impBody", point: "impBody", normal: [0, 1, 0], region: { cyl: { c: [0, 0], r: 0.17, y: [0.36, 0.58] } } },
    { a: "impPelvis", b: "impTail", point: "impTail", normal: [0.17, -0.3, -0.94], region: { sphere: { c: "impTail", r: 0.07 } } },
  ],
  allow: { glow: ["impEyes"], horn: ["impBody", "impTail"], body: { not: ["impEyes"] }, dark: { not: ["impEyes"] } },
  caps: { impEyes: "inset" },
};

/* ---------------------------------------------------------------- wisp */

const WISP = { wispHandR: "wispHandL" };
const wisp = {
  orient: "upright",
  // it floats: the tail tip is the lowest point, the hood the highest
  fit: { soleY: 0.035, topY: 0.9, centre: { y: [0.5, 0.8], x: 0, z: 0.055 } },
  regions: {
    wispCore: [{ ell: [0, 0.5, 0], r: [0.37, 0.37, 0.37] }, { ell: [0, 0.66, -0.04], r: [0.37, 0.26, 0.36] }, { ell: [0, 0.52, 0.3], r: [0.3, 0.3, 0.16] }],
    wispEyes: [{ ell: [0, 0.59, 0.43], r: [0.16, 0.04, 0.04] }],
    wispHalo: [{ ring: [0, 0.52, 0], R: 0.49, r: 0.04 }],
    wispTail0: [{ ell: "wispTail0", r: [0.17, 0.17, 0.17] }],
    wispTail1: [{ ell: "wispTail1", r: [0.125, 0.125, 0.125] }],
    wispTail2: [{ ell: "wispTail2", r: [0.085, 0.085, 0.085] }],
    ...regionLR("wispHandR", [{ ell: ["wispHandR", [0, 0, 0.04]], r: [0.09, 0.07, 0.15] }], WISP),
  },
  // the halo and the tail tip share a colour: the ring's place decides
  materialNodes: [
    { materials: ["glow"], node: "wispEyes" },
    { materials: ["halo", "horn"], node: "wispHalo", region: { cyl: { c: [0, 0], r: 0.62, y: [0.44, 0.6] } }, minRadius: 0.38 },
  ],
  bias: [],
  chains: [],
  cuts: [],
  allow: { glow: ["wispEyes"], halo: ["wispHalo"], horn: ["wispTail2"], mask: ["wispCore", "wispHandR", "wispHandL"], body: { not: ["wispEyes", "wispHalo"] }, dark: { not: ["wispEyes", "wispHalo"] } },
  caps: { wispEyes: "inset" },
};

/* ---------------------------------------------------------------- brute */

const BRUTE = { bruteShR: "bruteShL", bruteElR: "bruteElL", bruteLegR: "bruteLegL" };
const brute = {
  orient: "upright",
  fit: { soleY: 0, topY: 2.47, centre: { y: [0, 0.15], x: 0, z: 0.05 } },
  regions: {
    bruteHips: [{ seg: [[0, 0.75, 0], [0, 1.15, 0]], r: [0.46, 0.3], end: 0.1 }],
    // the hump is huge: hollow, so the arms and the shield against it are not swallowed
    bruteTorso: [{ seg: [[0, 1.25, -0.02], [0, 1.95, -0.06]], r: [0.85, 0.47], end: 0.3, hollow: 0.75 }],
    bruteHead: [{ ell: [0, 2.25, 0.42], r: [0.28, 0.21, 0.23] }],
    // the tower shield, grip straps included: its space overlaps the left forearm that holds it, so its
    // interior scores a little weaker than a limb's surface (the skin-free rule below does the rest)
    bruteShield: [{ box: [[0.25, 0.43, -0.14], [1.39, 2.23, 0.47]], pad: 0.05, inside: 0.85 }],
    ...regionLR("bruteShR", [{ seg: [["bruteShR", [0, 0.03, 0]], "bruteElR"], r: 0.29, end: 0.12 }], BRUTE),
    bruteElR: [{ seg: ["bruteElR", ["bruteElR", [0, -0.5, 0.02]]], r: 0.26, end: 0.1 }, { ell: ["bruteElR", [0, -0.66, 0.02]], r: [0.28, 0.28, 0.28] }],
    bruteElL: [{ seg: ["bruteElL", ["bruteElL", [0, -0.5, 0]]], r: 0.26, end: 0.1 }, { ell: ["bruteElL", [0, -0.66, 0]], r: [0.22, 0.22, 0.22] }],
    ...regionLR("bruteLegR", [
      { seg: ["bruteLegR", ["bruteLegR", [-0.04, -0.46, 0.08]], ["bruteLegR", [-0.02, -0.86, 0]]], r: 0.2, end: 0.1 },
      { seg: [["bruteLegR", [-0.02, -0.98, -0.12]], ["bruteLegR", [-0.02, -0.98, 0.3]]], r: 0.13, end: 0.08 },
    ], BRUTE),
  },
  materialNodes: [],
  // the shield is armour plates, rim and emblem: no skin
  only: { bruteShield: ["dark", "horn", "glow"] },
  bias: [],
  chains: [],
  cuts: [
    // the belt armour (hips) reaches the chest a little over the torso joint
    { a: "bruteHips", b: "bruteTorso", point: [0, 1.2, 0], normal: [0, 1, 0], region: { cyl: { c: [0, 0], r: 0.6, y: [0.95, 1.3] } } },
    ...LR({ a: "bruteShR", b: "bruteElR", point: "bruteElR", normal: [0, -1, 0], region: { sphere: { c: "bruteElR", r: 0.3 } } }, BRUTE),
  ],
  allow: { glow: ["bruteHead", "bruteShield"] },
};

/* ---------------------------------------------------------------- gunner */

const GUN = { gunShR: "gunShL", gunElR: "gunElL", gunHipR: "gunHipL", gunKneeR: "gunKneeL", armR: "armL", legR: "legL" };
const gunArm = (forearm) => ({
  name: "armR", side: -1, abduct: [-15, 120], flex: [-45, 70],
  root: { kind: "lateral", x: -0.185, y: [1.2, 1.75], dome: 0.35 },
  links: [{ node: "gunShR", pivot: "gunShR", template: ["gunShR", "gunElR"], stations: [0.08, 0.3], r: 0.08 }, forearm],
  joints: [{ a: "gunShR", b: "gunElR", point: "gunElR", normal: [0, -1, 0], linkA: 0, linkB: 1, radius: 0.13 }],
});
const gunTemplate = ["gunElR", ["gunElR", [0, -0.3, 0.03]], ["gunElR", [0, -1.01, 0.08]]];
const gunner = {
  orient: "upright",
  fit: { soleY: -0.03, topY: 1.93, centre: { y: [-0.03, 0.08], x: 0, z: 0.045 } },
  regions: {
    gunHead: [{ ell: [0, 1.8, 0.01], r: [0.155, 0.16, 0.15] }, { seg: [[0, 1.64, 0], [0, 1.73, 0]], r: 0.06, end: 0.03 }],
    gunTorso: [{ seg: [[0, 1.03, 0.01], [0, 1.6, 0.01]], r: [0.19, 0.14], end: 0.06 }],
    // the long coat skirt is a shell around the thighs: hollow, so the thighs inside stay thighs
    gunHips: [{ seg: [[0, 0.88, 0], [0, 1.0, 0]], r: [0.2, 0.12], end: 0.05 }, { seg: [[0, 0.4, 0], [0, 0.88, 0]], r: [0.27, 0.15], end: 0.06, hollow: 0.9 }],
    ...regionLR("gunShR", [{ seg: [["gunShR", [0, 0.03, 0]], "gunElR"], r: 0.08, end: 0.04 }], GUN),
    gunElR: [{ seg: gunTemplate, r: 0.09, end: 0.04 }],
    gunElL: [{ seg: ["gunElL", ["gunElL", [0, -0.37, 0]]], r: 0.07, end: 0.04 }, { ell: ["gunElL", [0, -0.35, 0.01]], r: [0.07, 0.08, 0.08] }],
    ...regionLR("gunHipR", [{ seg: ["gunHipR", "gunKneeR"], r: 0.08, end: 0.04 }], GUN),
    ...regionLR("gunKneeR", [
      { seg: ["gunKneeR", ["gunKneeR", [0, -0.41, 0]]], r: 0.075, end: 0.04 },
      { seg: [["gunKneeR", [0, -0.44, -0.07]], ["gunKneeR", [0, -0.44, 0.16]]], r: 0.07, end: 0.04 },
    ], GUN),
  },
  materialNodes: [],
  // the long coat skirt (body) belongs to the hips, the under-suit legs (dark) to the thighs
  bias: [{ materials: ["body"], box: [[-0.4, 0.3, -0.3], [0.4, 0.95, 0.3]], prefer: "gunHips", weight: 1.2 }],
  // arms only: the skirt hides the thighs, so a leg pose cannot be measured (the legs must come straight;
  // "in game the knees are slightly bent" anyway)
  chains: [
    gunArm({ node: "gunElR", pivot: "gunElR", template: gunTemplate, stations: [0.04, 1.0], r: 0.09 }),
    mirror(gunArm({ node: "gunElR", pivot: "gunElR", template: ["gunElR", ["gunElR", [0, -0.3, 0]], ["gunElR", [0, -0.4, 0.01]]], stations: [0.04, 0.4], r: 0.08 }), GUN),
  ],
  cuts: [
    { a: "gunTorso", b: "gunHead", point: [0, 1.65, 0], normal: [0, 1, 0], region: { cyl: { c: [0, 0], r: 0.08, y: [1.55, 1.75] } } },
    { a: "gunHips", b: "gunTorso", point: [0, 1.02, 0], normal: [0, 1, 0], region: { cyl: { c: [0, 0], r: 0.25, y: [0.9, 1.1] } } },
    ...LR({ a: "gunHips", b: "gunHipR", point: "gunHipR", normal: [0, -1, 0], region: { sphere: { c: "gunHipR", r: 0.09 } } }, GUN),
    ...LR({ a: "gunHipR", b: "gunKneeR", point: "gunKneeR", normal: [0, -1, 0], region: { sphere: { c: "gunKneeR", r: 0.13 } } }, GUN),
  ],
  allow: { glow: ["gunHead", "gunElR"] },
};

/* ---------------------------------------------------------------- dummy, weapons */

// one rigid node: only orientation, fit and colours apply. The sash and the target disc share a colour: the
// disc is "0.26 across, centred at (0, 1.2, 0.23)", the sash "at y 0.95"
const dummy = {
  orient: "upright",
  fit: { soleY: 0, topY: 1.95, eyeY: 1.2, centre: { y: [0, 0.1], x: 0, z: 0 } },
  zones: { target: { inside: { sphere: { c: [0, 1.2, 0.2], r: 0.17 } } }, sash: { outside: { sphere: { c: [0, 1.2, 0.2], r: 0.17 } } } },
};
// weapons: registered onto the approved v1 file (grip origin, axes and anchors come with it)
const weapon = { orient: "reference" };

export const RULES = {
  hero, imp, wisp, brute, gunner, dummy,
  blade: weapon, gauntlets: weapon, whip: weapon, scythe: weapon, pistol: weapon, shotgun: weapon, rocket: weapon, spread: weapon,
};
