import { Color3, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, type StandardMaterial } from "@babylonjs/core";
import { GUN_ORDER, type GunId } from "../../combat/guns";
import type { Weapon } from "../../combat/types";
import { AERO_COLOR, GRAVITY_COLOR, MAGNET_COLOR } from "../fx/spellFx";
import type { Look } from "../looks";
import { anchorAt, modelMaterials, nodeMeshes } from "../models/modelMeshes";
import type { V3 } from "../models/rebase";
import { hex, type Stage } from "../stage";
import { fitBackCarry, LowestPoint, type BackCarry, type BackFit } from "./backCarry";
import { buildScythe, SCYTHE, type ScytheParts } from "./scytheMesh";

const DEG = Math.PI / 180;

/**
 * Where each gun's muzzle flash, rocket backblast and left hand go, in the gun's frame (the right fist's: barrel
 * along -y, sight up +z). design/models/contract.json (pistol, shotgun, rocket, spread) mirrors these; a gun
 * file's own anchor nodes take over when present.
 */
export const GUN_ANCHORS = {
  pistol: { muzzle: [0, -0.36, 0.05] },
  shotgun: { muzzle: [0, -0.74, 0.165], support: [0, -0.36, 0.05] },
  rocket: { muzzle: [0, -0.72, 0.21], breech: [0, 0.48, 0.21], support: [0, -0.3, 0.02] },
  spread: { muzzle: [0, -0.44, 0.14], support: [0, -0.16, 0.05] },
} as const;

/** Colours of the spell glow in the casting hand and of the drunk item's vial. */
export const CAST_COLORS: Record<string, string> = {
  fire: "#ff7a2a", ice: "#8fe6ff", thunder: "#fff27a", heal: "#6dffb0",
  aero: AERO_COLOR, magnet: MAGNET_COLOR,
  potion: "#6dffb0", ether: "#6fb8ff", elixir: "#ffd36b", megaPotion: "#ff8ad8",
};

type TwoHandedGun = Exclude<GunId, "pistols">;
const TWO_HANDED: readonly TwoHandedGun[] = ["shotgun", "rocket", "spread"];

/**
 * Each gun's accent (strips, muzzle flash, tracers; round 9): the pistols keep the look's gun cyan,
 * the shotgun burns amber, the rocket launcher takes the look's fire, the spread burst a lime green
 * none of the other effects use, so the gun in hand reads from its colour alone.
 */
export function gunColor(look: Look, gun: GunId): string {
  if (gun === "pistols") return look.magic.gun;
  if (gun === "rocket") return look.magic.fire;
  return gun === "shotgun" ? "#ffb13d" : "#a8ff4a";
}

/** A spell's colour in a look: fire and thunder follow the look's palette, like their fireball and bolts. */
export function castColor(look: Look, id: string): string {
  if (id === "fire") return look.magic.fire;
  if (id === "thunder") return look.magic.thunder;
  if (id === "gravity") return GRAVITY_COLOR;
  return CAST_COLORS[id] ?? "#ffffff";
}

/**
 * Round 11 scythe on the back, strapped to the torso like the sword's scabbard, in the torso's frame (x right, y up,
 * z forward): the roll that tips the shaft off vertical (deg; local -y, the head, points up and LEFT: the shaft
 * crosses hero.glb's harness strap, which runs from the right shoulder to the left hip, in an X instead of continuing
 * its line), the scythe turned about its own shaft (flip) so the crescent still curls over the head (to the right), and
 * where the shaft's middle starts (x, y from the torso joint). The tilt, the depth and how far left the middle slides
 * are fitted to the body that was built (fitBackCarry): the shaft rests on the shoulder blades and the lower back, off
 * the torso by rest.torso and off the pelvis as it sits in the idle stance by rest.pelvis (negative: the pelvis turns
 * 25 deg under the strap there and may sink that deep into the shaft at the waist, out of sight between the two), and
 * clears the head by headClear in every stance pose (when no place does, it stays put and tilts as far forward from
 * tiltFallback as the head allows). Playtest 2: a carry in the hero root's frame that followed only part of the torso's
 * lean and twist floated 0.13-0.75 m off the back and swung through the body in the rolls and the air-jump somersault;
 * strapped with the old fixed 9 deg backward tilt it touched only at the waist, ~10 cm off the shoulder blades.
 */
const SCYTHE_BACK: Omit<BackFit, "half" | "radius"> = {
  roll: -170,
  flip: Quaternion.RotationAxis(Vector3.Up(), Math.PI),
  x: -0.08,
  y: 0.5,
  rest: { torso: 0.005, pelvis: -0.005 },
  tilts: [-14, 8],
  slide: 0.14,
  headClear: 0.015,
  tiltFallback: -9,
  zFallback: -0.276,
};
/**
 * A 2.2 m pole strapped to his back goes through the ground when he rolls over his head or lies knocked down. The
 * carried scythe is hidden for the whole ground roll (dodge, Quick Run's burst) and back the first frame after it that
 * all of it is `clear` m above the floor he stands on. Otherwise it hides from the frame any of it would be drawn under
 * that floor and shows again once it has stayed `clear` above it for `hold` s. Playtest 2 follow-ups: a single 3 cm
 * cut-off blinked with hero.glb's lying sway (its blade rocks 0.3-3.2 cm under the floor), and a floor check alone
 * popped the crescent in for one frame mid-roll (the butt dips 1-2 cm under the floor again as he rises).
 */
const SCYTHE_FLOOR = { clear: 0.02, hold: 0.1 } as const;

/**
 * What the hero carries besides the rig itself: gauntlets on both fists (gauntlets equipped), the
 * sword sheathed across the back whenever it is not in the right hand, the gun in hand while shooting
 * (twin pistols in both hands, or one two-handed gun), a vial for items and a glow in the casting hand. Also the fist trail
 * anchors. Pure presentation, driven by HeroRig every frame.
 */
export class HeroGear {
  readonly back: TransformNode;
  readonly fistBase: Record<"R" | "L", TransformNode>;
  readonly fistTip: Record<"R" | "L", TransformNode>;
  readonly muzzle: Record<"R" | "L", TransformNode>;
  private readonly gaunts: TransformNode[] = [];
  private readonly pistols: TransformNode[] = [];
  /** Two-handed guns (round 9): one mesh each, right hand only. */
  private readonly twoHanded: Record<TwoHandedGun, TransformNode>;
  private readonly gunMuzzle: Record<TwoHandedGun, TransformNode>;
  /** Where the left hand holds each two-handed gun (pump, front grip, under the body). */
  readonly support: Record<TwoHandedGun, TransformNode>;
  /** The rocket tube's back end (backblast). */
  private readonly breech: TransformNode;
  private readonly gauntGlow: StandardMaterial;
  /** Accent strip material per gun (round 9: each gun its own colour; the rocket's also carries the charge glow). */
  private readonly gunGlow = {} as Record<GunId, StandardMaterial>;
  private readonly gunGlowBase = {} as Record<GunId, Color3>;
  private readonly vial: TransformNode;
  private readonly vialMat: StandardMaterial;
  private readonly castGlow: TransformNode;
  private readonly castRing: Mesh;
  private readonly castMat: StandardMaterial;
  private readonly castColor = new Color3();
  private readonly castBase = new Color3();
  private castHex = "";
  private swordHome: "hand" | "back" = "hand";
  private readonly scabbard: TransformNode;
  // blade (local -y) pointing down-left across the back: roll -32 degrees about the torso z axis
  private readonly sheathQ = Quaternion.RotationYawPitchRoll(0, 0, -32 * DEG);

  constructor(private readonly stage: Stage, torso: TransformNode, private readonly handR: TransformNode, handL: TransformNode, private readonly sword: TransformNode) {
    const { scene, look } = stage;
    // sheath: diagonally across the back, hilt behind the right shoulder
    this.back = new TransformNode("heroBack", scene);
    this.back.parent = torso;
    this.back.position.set(0.2, 0.62, -0.2);
    const metal = stage.mat("gauntM", look.hero.trim, { spec: 0.8, power: 90 });
    const dark = stage.mat("gauntDark", "#2a2833", { spec: 0.6 });
    this.gauntGlow = stage.emissive("gauntGlowM", look.hero.glow, 0.6);
    const pistolGlow = (this.gunGlow.pistols = stage.emissive("gunGlowM_pistols", gunColor(look, "pistols"), 0.8));
    const make = (m: Mesh, parent: TransformNode, mat: StandardMaterial, pos: [number, number, number], o: { outline?: boolean; shadow?: boolean } = {}) => {
      m.parent = parent;
      m.material = mat;
      m.position.set(...pos);
      m.isPickable = false;
      if (o.outline !== false) stage.outline(m);
      if (o.shadow !== false) stage.caster(m);
      return m;
    };
    // external models (design/models/README.md): each file present replaces its weapon's primitives; the game's
    // nodes and anchors stay (anchors take the file's positions, which the contract keeps within 1 cm of the code's)
    const models = stage.models;
    const bladeM = models.get("blade"), gauntM = models.get("gauntlets"), pistolM = models.get("pistol");
    // scabbard on the back, shown while the sword is sheathed: the bright steel blade hanging bare
    // down the back read as a stray pole from the side
    this.scabbard = new TransformNode("scabbard", scene);
    this.scabbard.parent = this.back;
    this.scabbard.rotationQuaternion = this.sheathQ.clone();
    if (bladeM) nodeMeshes(stage, bladeM, "scabbard", this.scabbard, "scabbard", modelMaterials(stage, "scabbard", bladeM, () => stage.emissive("scabbardGlowM", look.hero.glow, 0.25), ["scabbard"]));
    else {
      make(MeshBuilder.CreateBox("sheath", { width: 0.21, height: 1.06, depth: 0.085 }, scene), this.scabbard, dark, [0, -0.7, 0]);
      make(MeshBuilder.CreateBox("sheathMouth", { width: 0.24, height: 0.07, depth: 0.1 }, scene), this.scabbard, metal, [0, -0.2, 0]);
      make(MeshBuilder.CreateBox("sheathTip", { width: 0.16, height: 0.08, depth: 0.09 }, scene), this.scabbard, metal, [0, -1.22, 0]);
    }
    this.scabbard.setEnabled(false);
    const gauntMats = gauntM ? modelMaterials(stage, "gauntlets", gauntM, () => this.gauntGlow) : null;
    const pistolMats = pistolM ? modelMaterials(stage, "pistol", pistolM, () => pistolGlow) : null;
    const fb = {} as Record<"R" | "L", TransformNode>, ft = {} as Record<"R" | "L", TransformNode>, mz = {} as Record<"R" | "L", TransformNode>;
    for (const [side, hand] of [["R", handR], ["L", handL]] as const) {
      // gauntlet: an angular plated fist (a block with a knuckle ridge, not a ball: round dark shapes
      // are the imps' and the brute's language), a flared cuff and a glowing knuckle bar
      const g = new TransformNode("gaunt" + side, scene);
      g.parent = hand;
      if (gauntM && gauntMats) nodeMeshes(stage, gauntM, "gauntlet" + side, g, "gauntlet" + side, gauntMats);
      else {
        make(MeshBuilder.CreateBox("gFist", { width: 0.19, height: 0.2, depth: 0.22 }, scene), g, metal, [0, -0.03, 0.01]);
        make(MeshBuilder.CreateBox("gRidge", { width: 0.21, height: 0.07, depth: 0.12 }, scene), g, dark, [0, -0.11, 0.07]);
        make(MeshBuilder.CreateCylinder("gCuff", { diameterTop: 0.24, diameterBottom: 0.16, height: 0.2, tessellation: 6 }, scene), g, dark, [0, 0.13, 0]);
        make(MeshBuilder.CreateBox("gKnuckle", { width: 0.2, height: 0.04, depth: 0.05 }, scene), g, this.gauntGlow, [0, -0.15, 0.08], { outline: false, shadow: false });
      }
      g.setEnabled(false);
      this.gaunts.push(g);
      // pistol: grip in the fist, barrel along the forearm line (local -y), sight up (+z); pistol.glb is a
      // right-hand gun, mirrored for the left hand
      const pst = new TransformNode("pistol" + side, scene);
      pst.parent = hand;
      const m = new TransformNode("muzzle" + side, scene);
      m.parent = pst;
      m.position.set(...GUN_ANCHORS.pistol.muzzle);
      if (pistolM && pistolMats) {
        nodeMeshes(stage, pistolM, "pistol", pst, "pistol" + side, pistolMats, { mirror: side === "L" });
        const a = anchorAt(pistolM, "muzzle", GUN_ANCHORS.pistol.muzzle);
        m.position.set(side === "L" ? -a[0] : a[0], a[1], a[2]);
      } else {
        make(MeshBuilder.CreateBox("pSlide", { width: 0.07, height: 0.34, depth: 0.1 }, scene), pst, dark, [0, -0.16, 0.05]);
        make(MeshBuilder.CreateBox("pGrip", { width: 0.06, height: 0.07, depth: 0.14 }, scene), pst, dark, [0, 0.01, -0.02]);
        make(MeshBuilder.CreateBox("pStrip", { width: 0.02, height: 0.28, depth: 0.02 }, scene), pst, pistolGlow, [side === "R" ? 0.04 : -0.04, -0.16, 0.09], { outline: false, shadow: false });
      }
      mz[side] = m;
      pst.setEnabled(false);
      this.pistols.push(pst);
      // fist trail anchors: across the fist, so a punch sweeps a short bright band
      fb[side] = new TransformNode("fistBase" + side, scene);
      fb[side].parent = hand;
      fb[side].position.set(-0.11, -0.03, 0);
      ft[side] = new TransformNode("fistTip" + side, scene);
      ft[side].parent = hand;
      ft[side].position.set(0.11, -0.03, 0);
    }
    this.fistBase = fb;
    this.fistTip = ft;
    this.muzzle = mz;

    // Two-handed guns (round 9): one mesh each in the right hand, built in the hand's frame (barrel
    // along -y, sight up +z, stock / breech toward +y); HeroRig's gun layer puts the left hand on the
    // support point (pump, front grip) and the whole gun on the shoulder or at the chest. Each gun
    // has its own accent material (strips, charge glow) and muzzle.
    const accent = (id: GunId) => {
      const m = stage.emissive("gunGlowM_" + id, gunColor(look, id), 0.8);
      this.gunGlow[id] = m;
      return m;
    };
    const glow = { outline: false, shadow: false } as const;
    const tip = (parent: TransformNode, name: string, pos: Readonly<V3>) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(...pos);
      return n;
    };
    // the gun's model file (shotgun.glb, rocket.glb, spread.glb) replaces the primitives below; its glow is the gun's accent
    const fromModel = (id: TwoHandedGun, node: TransformNode, glowMat: StandardMaterial): boolean => {
      const gm = models.get(id);
      if (!gm) return false;
      nodeMeshes(stage, gm, id, node, id, modelMaterials(stage, id, gm, () => glowMat));
      return true;
    };
    // shotgun: pump action, stock to the shoulder, the left hand on the pump
    const shotgun = new TransformNode("shotgun", scene);
    shotgun.parent = handR;
    const sgGlow = accent("shotgun");
    if (!fromModel("shotgun", shotgun, sgGlow)) {
      make(MeshBuilder.CreateBox("sgGrip", { width: 0.05, height: 0.07, depth: 0.13 }, scene), shotgun, dark, [0, 0.02, 0.04]);
      make(MeshBuilder.CreateBox("sgReceiver", { width: 0.085, height: 0.24, depth: 0.1 }, scene), shotgun, metal, [0, -0.04, 0.14]);
      make(MeshBuilder.CreateCylinder("sgBarrel", { diameter: 0.05, height: 0.56, tessellation: 8 }, scene), shotgun, dark, [0, -0.44, 0.165]);
      make(MeshBuilder.CreateCylinder("sgMag", { diameter: 0.04, height: 0.42, tessellation: 8 }, scene), shotgun, dark, [0, -0.37, 0.115]);
      make(MeshBuilder.CreateBox("sgPump", { width: 0.075, height: 0.17, depth: 0.075 }, scene), shotgun, metal, [0, -0.36, 0.105]);
      const stock = make(MeshBuilder.CreateBox("sgStock", { width: 0.065, height: 0.3, depth: 0.09 }, scene), shotgun, dark, [0, 0.23, 0.1]);
      stock.rotation.x = -0.12;
      for (const sx of [-1, 1]) make(MeshBuilder.CreateBox("sgStrip", { width: 0.012, height: 0.18, depth: 0.025 }, scene), shotgun, sgGlow, [sx * 0.046, -0.04, 0.15], glow);
      make(MeshBuilder.CreateCylinder("sgBead", { diameter: 0.07, height: 0.03, tessellation: 10 }, scene), shotgun, sgGlow, [0, -0.71, 0.165], glow);
    }
    shotgun.setEnabled(false);
    // rocket launcher: a shoulder tube (back end over the shoulder), pistol grip + front grip below it
    const rocket = new TransformNode("rocket", scene);
    rocket.parent = handR;
    const rkGlow = accent("rocket");
    if (!fromModel("rocket", rocket, rkGlow)) {
      make(MeshBuilder.CreateCylinder("rkTube", { diameter: 0.2, height: 1.0, tessellation: 12 }, scene), rocket, dark, [0, -0.16, 0.21]);
      make(MeshBuilder.CreateCylinder("rkMouth", { diameter: 0.25, height: 0.09, tessellation: 12 }, scene), rocket, metal, [0, -0.64, 0.21]);
      make(MeshBuilder.CreateCylinder("rkVenturi", { diameterTop: 0.29, diameterBottom: 0.2, height: 0.13, tessellation: 12 }, scene), rocket, metal, [0, 0.4, 0.21]);
      make(MeshBuilder.CreateCylinder("rkWarhead", { diameterTop: 0.15, diameterBottom: 0, height: 0.17, tessellation: 10 }, scene), rocket, rkGlow, [0, -0.76, 0.21], glow);
      make(MeshBuilder.CreateBox("rkGrip", { width: 0.05, height: 0.07, depth: 0.13 }, scene), rocket, dark, [0, 0.02, 0.06]);
      make(MeshBuilder.CreateBox("rkFore", { width: 0.05, height: 0.06, depth: 0.13 }, scene), rocket, dark, [0, -0.3, 0.07]);
      make(MeshBuilder.CreateBox("rkSight", { width: 0.05, height: 0.12, depth: 0.07 }, scene), rocket, metal, [-0.12, -0.12, 0.26]);
      for (const y of [-0.42, 0.14]) make(MeshBuilder.CreateTorus("rkBand", { diameter: 0.205, thickness: 0.028, tessellation: 18 }, scene), rocket, rkGlow, [0, y, 0.21], glow);
    }
    rocket.setEnabled(false);
    // spread burst: a stubby three-barrel fan gun held at the chest, the left hand under its body
    const spread = new TransformNode("spread", scene);
    spread.parent = handR;
    const spGlow = accent("spread");
    if (!fromModel("spread", spread, spGlow)) {
      make(MeshBuilder.CreateBox("spGrip", { width: 0.05, height: 0.07, depth: 0.13 }, scene), spread, dark, [0, 0.02, 0.04]);
      make(MeshBuilder.CreateBox("spBody", { width: 0.15, height: 0.26, depth: 0.12 }, scene), spread, metal, [0, -0.08, 0.13]);
      for (const [bx, rz] of [[-0.05, -0.3], [0, 0], [0.05, 0.3]] as const) {
        const b = make(MeshBuilder.CreateCylinder("spBarrel", { diameter: 0.045, height: 0.2, tessellation: 8 }, scene), spread, dark, [bx, -0.3, 0.14]);
        b.rotation.z = rz;
      }
      make(MeshBuilder.CreateBox("spPlate", { width: 0.22, height: 0.03, depth: 0.1 }, scene), spread, spGlow, [0, -0.4, 0.14], glow);
      for (const sx of [-1, 1]) make(MeshBuilder.CreateBox("spStrip", { width: 0.012, height: 0.2, depth: 0.03 }, scene), spread, spGlow, [sx * 0.078, -0.08, 0.14], glow);
    }
    spread.setEnabled(false);

    this.twoHanded = { shotgun, rocket, spread };
    // muzzles, the rocket's breech and the support points (where the left hand takes hold, HeroRig's gun layer):
    // GUN_ANCHORS, or the gun file's anchor nodes
    const at = (id: TwoHandedGun, anchor: "muzzle" | "support" | "breech", code: Readonly<V3>): Readonly<V3> => {
      const gm = models.get(id);
      return gm ? anchorAt(gm, anchor, code) : code;
    };
    const A = GUN_ANCHORS;
    this.gunMuzzle = { shotgun: tip(shotgun, "muzzleShotgun", at("shotgun", "muzzle", A.shotgun.muzzle)), rocket: tip(rocket, "muzzleRocket", at("rocket", "muzzle", A.rocket.muzzle)), spread: tip(spread, "muzzleSpread", at("spread", "muzzle", A.spread.muzzle)) };
    this.breech = tip(rocket, "rocketBreech", at("rocket", "breech", A.rocket.breech));
    this.support = { shotgun: tip(shotgun, "sgSupport", at("shotgun", "support", A.shotgun.support)), rocket: tip(rocket, "rkSupport", at("rocket", "support", A.rocket.support)), spread: tip(spread, "spSupport", at("spread", "support", A.spread.support)) };
    for (const id of GUN_ORDER) this.gunGlowBase[id] = hex(gunColor(look, id));

    // item vial in the left hand
    this.vial = new TransformNode("vial", scene);
    this.vial.parent = handL;
    this.vial.position.set(0, -0.06, 0.05);
    this.vialMat = stage.emissive("vialM", "#6dffb0", 0.8);
    make(MeshBuilder.CreateCylinder("vBody", { diameterTop: 0.05, diameterBottom: 0.09, height: 0.14, tessellation: 10 }, scene), this.vial, this.vialMat, [0, -0.06, 0], { shadow: false });
    make(MeshBuilder.CreateCylinder("vCork", { diameter: 0.035, height: 0.04, tessellation: 8 }, scene), this.vial, dark, [0, -0.15, 0], { shadow: false });
    this.vial.setEnabled(false);
    // spell glow in the casting (left) hand: a small core inside a spinning rune ring (a ring reads
    // as magic; a plain glowing ball read as a prop or an enemy eye)
    this.castMat = stage.emissive("castGlowM", "#ffffff", 1);
    this.castGlow = new TransformNode("castGlow", scene);
    this.castGlow.parent = handL;
    this.castGlow.position.set(0, -0.06, 0.03);
    make(MeshBuilder.CreateSphere("castCore", { diameter: 0.1, segments: 8 }, scene), this.castGlow, this.castMat, [0, 0, 0], { outline: false, shadow: false });
    this.castRing = make(MeshBuilder.CreateTorus("castRing", { diameter: 0.3, thickness: 0.018, tessellation: 20 }, scene), this.castGlow, this.castMat, [0, 0, 0], { outline: false, shadow: false });
    this.castGlow.setEnabled(false);
    // scythe (round 9): in the right hand while it is the weapon (hidden while a gun is out or it is thrown);
    // round 11 (decision "Scythe carry"): on the back whenever it is not attacking
    this.scythe = buildScythe(stage, "heroScythe");
    this.scythe.root.parent = handR;
    this.scythe.root.setEnabled(false);
    // shaft diagonal across the back, the head up behind the left shoulder and the crescent curving over the head
    // to the right (the reaper silhouette from the chase camera), the butt down behind the right hip; the blade lies
    // flat against the back. Strapped to the torso like the sword: it leans, twists, rolls and falls with him.
    this.scytheBack = new TransformNode("heroScytheBack", scene);
    this.scytheBack.parent = torso;
    const head = torso.getChildTransformNodes(true, (n) => n.name === "head")[0] ?? null;
    this.backCarry = fitBackCarry(torso, head, { ...SCYTHE_BACK, half: (SCYTHE.head + SCYTHE.butt) / 2, radius: SCYTHE.shaft / 2 });
    this.scytheBack.rotationQuaternion = this.backCarry.rotation.clone();
    this.scytheBack.position.set(this.backCarry.x, this.backCarry.y, this.backCarry.z);
    this.scytheLow = new LowestPoint(this.scythe.root);
    this.backChain = [torso.parent!.parent as TransformNode, torso.parent as TransformNode, torso, this.scytheBack];
  }

  /** The scythe (round 9): in the right hand or on the back, its trail anchors and its edge glow material. */
  readonly scythe: ScytheParts;
  /** Where the scythe hangs on the back (round 11), as fitted to this body. */
  private readonly scytheBack: TransformNode;
  readonly backCarry: BackCarry;
  /** The scythe's lowest point (floor check) and the nodes from the hero root down to the carry. */
  private readonly scytheLow: LowestPoint;
  private readonly backChain: TransformNode[];
  private scytheWhere: "hand" | "back" | "off" = "off";
  /** On the back but hidden: it went under the floor and has not yet stayed clear of it (SCYTHE_FLOOR) since. */
  private scytheSunk = false;
  /** How long (s) the hidden scythe has been clear, and the view time of this frame and of the last placeScythe. */
  private scytheClearFor = 0;
  private now = 0;
  private placedAt = 0;

  /**
   * The scythe in the right hand, on the back (round 11: not attacking) or not shown (another weapon, thrown). Call
   * every frame after the pose is applied: on the back it hides while he rolls on the ground (`rolling`) and while it
   * would be drawn in the floor (SCYTHE_FLOOR).
   */
  placeScythe(where: "hand" | "back" | "off", rolling = false): void {
    const r = this.scythe.root;
    if (where !== this.scytheWhere) {
      this.scytheWhere = where;
      if (where !== "off") {
        r.parent = where === "hand" ? this.handR : this.scytheBack;
        // on the back the scythe's frame is shifted so the shaft's middle sits at the carry node
        r.position.set(0, where === "back" ? (SCYTHE.head - SCYTHE.butt) / 2 : 0, 0);
        r.rotationQuaternion = Quaternion.Identity();
      }
    }
    if (where !== "back") this.scytheSunk = false;
    else if (rolling) {
      // the hold is already served: the first frame after the roll that it is clear, it is back
      this.scytheSunk = true;
      this.scytheClearFor = SCYTHE_FLOOR.hold;
    } else if (!this.scytheSunk) this.scytheSunk = !this.aboveFloor(0);
    else {
      this.scytheClearFor = this.aboveFloor(SCYTHE_FLOOR.clear) ? this.scytheClearFor + Math.max(0, this.now - this.placedAt) : 0;
      if (this.scytheClearFor >= SCYTHE_FLOOR.hold) this.scytheSunk = false;
    }
    if (!this.scytheSunk) this.scytheClearFor = 0;
    this.placedAt = this.now;
    r.setEnabled(where === "hand" || (where === "back" && !this.scytheSunk));
  }

  /** Whether all of the scythe on the back is at least `margin` (m) above the floor under the hero. */
  private aboveFloor(margin: number): boolean {
    for (const n of this.backChain) n.computeWorldMatrix(true);
    const hero = this.backChain[0]!.getWorldMatrix().m;
    const floor = this.stage.ground.floorAt(hero[12]!, hero[14]!, hero[13]!);
    return this.scytheLow.above(this.scythe.root.computeWorldMatrix(true), floor + margin);
  }

  /**
   * @param weapon melee weapon equipped
   * @param gun current gun (round 9: pistols, shotgun, rocket, spread)
   * @param gunsOut a gun in hand (shooting / the rocket launcher charging)
   * @param gunCharge 0..1 charge progress (rocket launcher only), >= 1 = the big shot is ready
   * @param bladeOut false while the thrown sword is away
   * @param vial item colour while drinking, else null
   * @param cast spell colour and strength 0..1 while casting, else null
   * @param stow sword on the back even with the blade equipped (gliding: the arms are wings)
   */
  update(t: number, weapon: Weapon, gun: GunId, gunsOut: boolean, gunCharge: number, bladeOut: boolean, vial: string | null, cast: { color: string; k: number } | null, stow = false): void {
    this.now = t;
    const gauntlets = weapon === "gauntlets";
    for (const g of this.gaunts) g.setEnabled(gauntlets && !gunsOut);
    for (const p of this.pistols) p.setEnabled(gunsOut && gun === "pistols");
    for (const id of TWO_HANDED) this.twoHanded[id].setEnabled(gunsOut && gun === id);
    // the sword lives in the right hand only when the blade is the weapon and no gun is out
    const home = weapon === "blade" && !gunsOut && !stow ? "hand" : "back";
    if (home !== this.swordHome) {
      this.swordHome = home;
      this.sword.parent = home === "hand" ? this.handR : this.back;
      this.sword.rotationQuaternion = home === "hand" ? Quaternion.Identity() : this.sheathQ.clone();
      this.sword.position.set(0, 0, 0);
    }
    // with the scythe equipped the sword is put away entirely: a sword on the back cluttered the reaper
    // silhouette (and cost ~40 draw calls for meshes nobody reads)
    const scythe = weapon === "scythe";
    this.sword.setEnabled(bladeOut && !scythe);
    this.scabbard.setEnabled(home === "back" && !scythe);
    // gun charge (rocket launcher, round 9 - same feedback the pistols' charged shot used): the
    // equipped gun's accent brightens and pulses as the charge builds, white-hot when ready
    const ready = gunCharge >= 1;
    const k = ready ? 2.6 + Math.sin(t * 30) * 0.8 : 0.8 + gunCharge * 1.4;
    const gm = this.gunGlow[gun];
    this.gunGlowBase[gun].scaleToRef(k, gm.emissiveColor);
    if (ready) gm.emissiveColor.addInPlaceFromFloats(0.4, 0.4, 0.4);
    this.vial.setEnabled(vial !== null);
    if (vial) hex(vial).scaleToRef(0.9, this.vialMat.emissiveColor);
    this.castGlow.setEnabled(cast !== null && cast.k > 0.02);
    if (cast) {
      // coloured, not white-hot: the gathered spell keeps its hue
      if (cast.color !== this.castHex) {
        this.castHex = cast.color;
        this.castBase.copyFrom(hex(cast.color));
      }
      this.castBase.scaleToRef(0.5 + cast.k * 1.0, this.castColor);
      this.castMat.emissiveColor.copyFrom(this.castColor);
      this.castGlow.scaling.setAll(0.5 + cast.k * 0.9 + Math.sin(t * 40) * 0.06 * cast.k);
      this.castRing.rotation.set(t * 5.1, t * 3.7, t * 2.3);
    }
  }

  get swordOnBack(): boolean {
    return this.swordHome === "back";
  }

  /**
   * World position of the current gun's muzzle (muzzle flashes): the pistol in hand `side`, or the one two-handed weapon.
   * The whole chain from the hero's root is recomputed: the pose moved joints after their matrices were cached this frame.
   */
  muzzleWorld(gun: GunId, side: "R" | "L", out: Vector3): Vector3 {
    const n = gun === "pistols" ? this.muzzle[side] : this.gunMuzzle[gun];
    return out.copyFrom(worldOf(n));
  }

  /** World position of the rocket tube's back end (the launch's backblast). */
  breechWorld(out: Vector3): Vector3 {
    return out.copyFrom(worldOf(this.breech));
  }
}

const CHAIN: TransformNode[] = [];

/** `n`'s world position with every matrix from its root down recomputed (fresh after a pose change this frame). */
function worldOf(n: TransformNode): Vector3 {
  CHAIN.length = 0;
  for (let x: TransformNode | null = n; x; x = x.parent as TransformNode | null) CHAIN.push(x);
  for (let i = CHAIN.length - 1; i >= 0; i--) CHAIN[i]!.computeWorldMatrix(true);
  CHAIN.length = 0;
  return n.absolutePosition;
}
