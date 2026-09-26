import { Color3, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, type StandardMaterial } from "@babylonjs/core";
import type { Weapon } from "../../combat/types";
import type { Look } from "../looks";
import { hex, type Stage } from "../stage";

const DEG = Math.PI / 180;

/** Colours of the spell glow in the casting hand and of the drunk item's vial. */
export const CAST_COLORS: Record<string, string> = {
  fire: "#ff7a2a", ice: "#8fe6ff", thunder: "#fff27a", heal: "#6dffb0",
  potion: "#6dffb0", ether: "#6fb8ff", elixir: "#ffd36b", megaPotion: "#ff8ad8",
};

/** A spell's colour in a look: fire and thunder follow the look's palette, like their fireball and bolts. */
export function castColor(look: Look, id: string): string {
  if (id === "fire") return look.magic.fire;
  if (id === "thunder") return look.magic.thunder;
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
  private readonly gauntGlow: StandardMaterial;
  private readonly pistolGlow: StandardMaterial;
  private readonly vial: TransformNode;
  private readonly vialMat: StandardMaterial;
  private readonly castGlow: Mesh;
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
    this.pistolGlow = stage.emissive("pistolGlowM", look.magic.gun, 0.6);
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
      // gauntlet: armoured fist + cuff + a glowing knuckle bar (reads as a big fist at distance)
      const g = new TransformNode("gaunt" + side, scene);
      g.parent = hand;
      make(MeshBuilder.CreateSphere("gFist", { diameter: 0.22, segments: 10 }, scene), g, metal, [0, -0.02, 0.01]).scaling.set(1, 1.1, 1.25);
      make(MeshBuilder.CreateCylinder("gCuff", { diameterTop: 0.2, diameterBottom: 0.15, height: 0.18, tessellation: 10 }, scene), g, dark, [0, 0.12, 0]);
      make(MeshBuilder.CreateBox("gKnuckle", { width: 0.2, height: 0.05, depth: 0.06 }, scene), g, this.gauntGlow, [0, -0.1, 0.07], { outline: false, shadow: false });
      g.setEnabled(false);
      this.gaunts.push(g);
      // pistol: grip in the fist, barrel along the forearm line (local -y), sight up (+z)
      const pst = new TransformNode("pistol" + side, scene);
      pst.parent = hand;
      make(MeshBuilder.CreateBox("pSlide", { width: 0.07, height: 0.34, depth: 0.1 }, scene), pst, dark, [0, -0.16, 0.05]);
      make(MeshBuilder.CreateBox("pGrip", { width: 0.06, height: 0.07, depth: 0.14 }, scene), pst, dark, [0, 0.01, -0.02]);
      make(MeshBuilder.CreateBox("pStrip", { width: 0.02, height: 0.28, depth: 0.02 }, scene), pst, this.pistolGlow, [side === "R" ? 0.04 : -0.04, -0.16, 0.09], { outline: false, shadow: false });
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
    // item vial in the left hand
    this.vial = new TransformNode("vial", scene);
    this.vial.parent = handL;
    this.vial.position.set(0, -0.06, 0.05);
    this.vialMat = stage.emissive("vialM", "#6dffb0", 0.8);
    make(MeshBuilder.CreateCylinder("vBody", { diameterTop: 0.05, diameterBottom: 0.09, height: 0.14, tessellation: 10 }, scene), this.vial, this.vialMat, [0, -0.06, 0], { shadow: false });
    make(MeshBuilder.CreateCylinder("vCork", { diameter: 0.035, height: 0.04, tessellation: 8 }, scene), this.vial, dark, [0, -0.15, 0], { shadow: false });
    this.vial.setEnabled(false);
    // spell glow in the casting (left) hand
    this.castMat = stage.emissive("castGlowM", "#ffffff", 1);
    this.castGlow = make(MeshBuilder.CreateSphere("castGlow", { diameter: 0.2, segments: 10 }, scene), handL, this.castMat, [0, -0.04, 0.03], { outline: false, shadow: false });
    this.castGlow.setEnabled(false);
  }

  /**
   * @param weapon melee weapon equipped
   * @param gunsOut pistols in hand (shooting / charging)
   * @param gunCharge 0..1 charge progress, >= 1 = charged shot ready
   * @param bladeOut false while the thrown sword is away
   * @param vial item colour while drinking, else null
   * @param cast spell colour and strength 0..1 while casting, else null
   */
  update(t: number, weapon: Weapon, gunsOut: boolean, gunCharge: number, bladeOut: boolean, vial: string | null, cast: { color: string; k: number } | null): void {
    const gauntlets = weapon === "gauntlets";
    for (const g of this.gaunts) g.setEnabled(gauntlets && !gunsOut);
    for (const p of this.pistols) p.setEnabled(gunsOut);
    // the sword lives in the right hand only when the blade is the weapon and the pistols are away
    const home = weapon === "blade" && !gunsOut ? "hand" : "back";
    if (home !== this.swordHome) {
      this.swordHome = home;
      this.sword.parent = home === "hand" ? this.handR : this.back;
      this.sword.rotationQuaternion = home === "hand" ? Quaternion.Identity() : this.sheathQ.clone();
      this.sword.position.set(0, 0, 0);
    }
    this.sword.setEnabled(bladeOut);
    this.scabbard.setEnabled(home === "back");
    // pistol charge: the strips brighten and pulse as the charged shot builds, white-hot when ready
    const ready = gunCharge >= 1;
    const k = ready ? 2.6 + Math.sin(t * 30) * 0.8 : 0.6 + gunCharge * 1.4;
    hex(this.stage.look.magic.gun).scaleToRef(k, this.pistolGlow.emissiveColor);
    if (ready) this.pistolGlow.emissiveColor.addInPlaceFromFloats(0.4, 0.4, 0.4);
    this.vial.setEnabled(vial !== null);
    if (vial) hex(vial).scaleToRef(0.9, this.vialMat.emissiveColor);
    this.castGlow.setEnabled(cast !== null && cast.k > 0.02);
    if (cast) {
      Color3.FromHexString(cast.color).scaleToRef(0.6 + cast.k * 2, this.castColor);
      this.castMat.emissiveColor.copyFrom(this.castColor);
      this.castGlow.scaling.setAll(0.4 + cast.k * 1.1 + Math.sin(t * 40) * 0.08 * cast.k);
    }
  }

  get swordOnBack(): boolean {
    return this.swordHome === "back";
  }

  /** World position of the muzzle of one pistol (muzzle flashes). */
  muzzleWorld(side: "R" | "L", out: Vector3): Vector3 {
    this.muzzle[side].computeWorldMatrix(true);
    return out.copyFrom(this.muzzle[side].absolutePosition);
  }
}
