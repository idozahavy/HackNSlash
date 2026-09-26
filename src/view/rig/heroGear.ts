import { Color3, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, type StandardMaterial } from "@babylonjs/core";
import type { GunId } from "../../combat/guns";
import type { Weapon } from "../../combat/types";
import { GRAVITY_COLOR } from "../fx/spellFx";
import type { Look } from "../looks";
import { hex, type Stage } from "../stage";
import { buildScythe, type ScytheParts } from "./scytheMesh";

const DEG = Math.PI / 180;

/** Colours of the spell glow in the casting hand and of the drunk item's vial. */
export const CAST_COLORS: Record<string, string> = {
  fire: "#ff7a2a", ice: "#8fe6ff", thunder: "#fff27a", heal: "#6dffb0",
  aero: "#bff6ff", magnet: "#c26bff",
  potion: "#6dffb0", ether: "#6fb8ff", elixir: "#ffd36b", megaPotion: "#ff8ad8",
};

/** A spell's colour in a look: fire and thunder follow the look's palette, like their fireball and bolts. */
export function castColor(look: Look, id: string): string {
  if (id === "fire") return look.magic.fire;
  if (id === "thunder") return look.magic.thunder;
  if (id === "gravity") return GRAVITY_COLOR;
  return CAST_COLORS[id] ?? "#ffffff";
}

/**
 * What the hero carries besides the rig itself: gauntlets on both fists (gauntlets equipped), the
 * sword sheathed across the back whenever it is not in the right hand, twin pistols that appear in
 * both hands while shooting, a vial for items and a glow in the casting hand. Also the fist trail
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
  private readonly twoHanded: Record<"shotgun" | "rocket" | "spread", TransformNode>;
  private readonly muzzleShotgun: TransformNode;
  private readonly muzzleSpread: TransformNode;
  private readonly muzzleRocket: TransformNode;
  private readonly gauntGlow: StandardMaterial;
  /** Shared accent strip material for whichever gun is equipped (charge glow, round 9). */
  private readonly gunGlow: StandardMaterial;
  private readonly vial: TransformNode;
  private readonly vialMat: StandardMaterial;
  private readonly castGlow: TransformNode;
  private readonly castRing: Mesh;
  private readonly castMat: StandardMaterial;
  private readonly castColor = new Color3();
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
    this.gunGlow = stage.emissive("gunGlowM", look.magic.gun, 0.6);
    const make = (m: Mesh, parent: TransformNode, mat: StandardMaterial, pos: [number, number, number], o: { outline?: boolean; shadow?: boolean } = {}) => {
      m.parent = parent;
      m.material = mat;
      m.position.set(...pos);
      m.isPickable = false;
      if (o.outline !== false) stage.outline(m);
      if (o.shadow !== false) stage.caster(m);
      return m;
    };
    // scabbard on the back, shown while the sword is sheathed: the bright steel blade hanging bare
    // down the back read as a stray pole from the side
    this.scabbard = new TransformNode("scabbard", scene);
    this.scabbard.parent = this.back;
    this.scabbard.rotationQuaternion = this.sheathQ.clone();
    make(MeshBuilder.CreateBox("sheath", { width: 0.21, height: 1.06, depth: 0.085 }, scene), this.scabbard, dark, [0, -0.7, 0]);
    make(MeshBuilder.CreateBox("sheathMouth", { width: 0.24, height: 0.07, depth: 0.1 }, scene), this.scabbard, metal, [0, -0.2, 0]);
    make(MeshBuilder.CreateBox("sheathTip", { width: 0.16, height: 0.08, depth: 0.09 }, scene), this.scabbard, metal, [0, -1.22, 0]);
    this.scabbard.setEnabled(false);
    const fb = {} as Record<"R" | "L", TransformNode>, ft = {} as Record<"R" | "L", TransformNode>, mz = {} as Record<"R" | "L", TransformNode>;
    for (const [side, hand] of [["R", handR], ["L", handL]] as const) {
      // gauntlet: an angular plated fist (a block with a knuckle ridge, not a ball: round dark shapes
      // are the imps' and the brute's language), a flared cuff and a glowing knuckle bar
      const g = new TransformNode("gaunt" + side, scene);
      g.parent = hand;
      make(MeshBuilder.CreateBox("gFist", { width: 0.19, height: 0.2, depth: 0.22 }, scene), g, metal, [0, -0.03, 0.01]);
      make(MeshBuilder.CreateBox("gRidge", { width: 0.21, height: 0.07, depth: 0.12 }, scene), g, dark, [0, -0.11, 0.07]);
      make(MeshBuilder.CreateCylinder("gCuff", { diameterTop: 0.24, diameterBottom: 0.16, height: 0.2, tessellation: 6 }, scene), g, dark, [0, 0.13, 0]);
      make(MeshBuilder.CreateBox("gKnuckle", { width: 0.2, height: 0.04, depth: 0.05 }, scene), g, this.gauntGlow, [0, -0.15, 0.08], { outline: false, shadow: false });
      g.setEnabled(false);
      this.gaunts.push(g);
      // pistol: grip in the fist, barrel along the forearm line (local -y), sight up (+z)
      const pst = new TransformNode("pistol" + side, scene);
      pst.parent = hand;
      make(MeshBuilder.CreateBox("pSlide", { width: 0.07, height: 0.34, depth: 0.1 }, scene), pst, dark, [0, -0.16, 0.05]);
      make(MeshBuilder.CreateBox("pGrip", { width: 0.06, height: 0.07, depth: 0.14 }, scene), pst, dark, [0, 0.01, -0.02]);
      make(MeshBuilder.CreateBox("pStrip", { width: 0.02, height: 0.28, depth: 0.02 }, scene), pst, this.gunGlow, [side === "R" ? 0.04 : -0.04, -0.16, 0.09], { outline: false, shadow: false });
      const m = new TransformNode("muzzle" + side, scene);
      m.parent = pst;
      m.position.set(0, -0.36, 0.05);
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

    // Two-handed guns (round 9): one mesh each, right hand only (both arms converge on it in the pose
    // layer); a shared muzzle out past the longest barrel.
    const shotgun = new TransformNode("shotgun", scene);
    shotgun.parent = handR;
    // receiver at the grip, barrel butted against its front edge, pump on the barrel, stock behind
    make(MeshBuilder.CreateBox("sgReceiver", { width: 0.1, height: 0.13, depth: 0.22 }, scene), shotgun, metal, [0, -0.02, -0.06]);
    make(MeshBuilder.CreateCylinder("sgBarrel", { diameter: 0.06, height: 0.5, tessellation: 8 }, scene), shotgun, dark, [0, -0.34, 0.06]);
    make(MeshBuilder.CreateBox("sgPump", { width: 0.09, height: 0.1, depth: 0.16 }, scene), shotgun, dark, [0, -0.33, 0.07]);
    make(MeshBuilder.CreateBox("sgStock", { width: 0.07, height: 0.09, depth: 0.24 }, scene), shotgun, dark, [0, 0.02, -0.17]);
    make(MeshBuilder.CreateBox("sgStrip", { width: 0.11, height: 0.02, depth: 0.02 }, scene), shotgun, this.gunGlow, [0, -0.02, 0.06], { outline: false, shadow: false });
    shotgun.setEnabled(false);

    const rocket = new TransformNode("rocket", scene);
    rocket.parent = handR;
    make(MeshBuilder.CreateCylinder("rkTube", { diameter: 0.24, height: 0.85, tessellation: 10 }, scene), rocket, dark, [0, -0.48, 0.02]);
    make(MeshBuilder.CreateCylinder("rkNose", { diameterTop: 0, diameterBottom: 0.24, height: 0.14, tessellation: 10 }, scene), rocket, metal, [0, -0.97, 0.02]);
    make(MeshBuilder.CreateCylinder("rkTail", { diameter: 0.28, height: 0.12, tessellation: 10 }, scene), rocket, metal, [0, 0.02, 0.02]);
    make(MeshBuilder.CreateTorus("rkStrip", { diameter: 0.26, thickness: 0.02, tessellation: 14 }, scene), rocket, this.gunGlow, [0, -0.2, 0.02], { outline: false, shadow: false });
    rocket.setEnabled(false);

    const spread = new TransformNode("spread", scene);
    spread.parent = handR;
    make(MeshBuilder.CreateBox("spBody", { width: 0.16, height: 0.15, depth: 0.28 }, scene), spread, metal, [0, -0.16, 0]);
    for (const bx of [-0.055, 0, 0.055]) make(MeshBuilder.CreateCylinder("spBarrel", { diameter: 0.05, height: 0.24, tessellation: 8 }, scene), spread, dark, [bx, -0.32, 0.02]);
    make(MeshBuilder.CreateBox("spStrip", { width: 0.14, height: 0.02, depth: 0.02 }, scene), spread, this.gunGlow, [0, -0.05, 0.14], { outline: false, shadow: false });
    spread.setEnabled(false);

    this.twoHanded = { shotgun, rocket, spread };
    // each gun gets its own muzzle at its barrel's actual tip (they differ in length)
    this.muzzleShotgun = new TransformNode("muzzleShotgun", scene);
    this.muzzleShotgun.parent = handR;
    this.muzzleShotgun.position.set(0, -0.6, 0.06);
    this.muzzleSpread = new TransformNode("muzzleSpread", scene);
    this.muzzleSpread.parent = handR;
    this.muzzleSpread.position.set(0, -0.45, 0.02);
    this.muzzleRocket = new TransformNode("muzzleRocket", scene);
    this.muzzleRocket.parent = handR;
    this.muzzleRocket.position.set(0, -0.98, 0.02);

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
    // scythe (round 9): in the right hand while it is the weapon (hidden while a gun is out or it is thrown)
    this.scythe = buildScythe(stage, "heroScythe");
    this.scythe.root.parent = handR;
    this.scythe.root.setEnabled(false);
  }

  /** The scythe in the right hand (round 9), its trail anchors and its edge glow material. */
  readonly scythe: ScytheParts;

  /** Shows / hides the scythe in the hand. */
  showScythe(on: boolean): void {
    if (this.scythe.root.isEnabled() !== on) this.scythe.root.setEnabled(on);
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
    const gauntlets = weapon === "gauntlets";
    for (const g of this.gaunts) g.setEnabled(gauntlets && !gunsOut);
    for (const p of this.pistols) p.setEnabled(gunsOut && gun === "pistols");
    for (const id of ["shotgun", "rocket", "spread"] as const) this.twoHanded[id].setEnabled(gunsOut && gun === id);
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
    // strip(s) on the equipped gun brighten and pulse as the charge builds, white-hot when ready
    const ready = gunCharge >= 1;
    const k = ready ? 2.6 + Math.sin(t * 30) * 0.8 : 0.6 + gunCharge * 1.4;
    hex(this.stage.look.magic.gun).scaleToRef(k, this.gunGlow.emissiveColor);
    if (ready) this.gunGlow.emissiveColor.addInPlaceFromFloats(0.4, 0.4, 0.4);
    this.vial.setEnabled(vial !== null);
    if (vial) hex(vial).scaleToRef(0.9, this.vialMat.emissiveColor);
    this.castGlow.setEnabled(cast !== null && cast.k > 0.02);
    if (cast) {
      // coloured, not white-hot: the gathered spell keeps its hue
      Color3.FromHexString(cast.color).scaleToRef(0.5 + cast.k * 1.0, this.castColor);
      this.castMat.emissiveColor.copyFrom(this.castColor);
      this.castGlow.scaling.setAll(0.5 + cast.k * 0.9 + Math.sin(t * 40) * 0.06 * cast.k);
      this.castRing.rotation.set(t * 5.1, t * 3.7, t * 2.3);
    }
  }

  get swordOnBack(): boolean {
    return this.swordHome === "back";
  }

  /** World position of the current gun's muzzle (muzzle flashes): pistols alternate hands, the rest is one two-handed weapon. */
  muzzleWorld(gun: GunId, side: "R" | "L", out: Vector3): Vector3 {
    const n = gun === "pistols" ? this.muzzle[side] : gun === "rocket" ? this.muzzleRocket : gun === "shotgun" ? this.muzzleShotgun : this.muzzleSpread;
    n.computeWorldMatrix(true);
    return out.copyFrom(n.absolutePosition);
  }
}
