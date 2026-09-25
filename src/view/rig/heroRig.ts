import { MeshBuilder, Mesh, PointLight, Quaternion, TransformNode, Vector3, type AbstractMesh, type Material } from "@babylonjs/core";
import { hex, type Stage } from "../stage";
import { JOINTS, POSE_QUATS, aimQuat, clonePose, eulerQuat, type Joint, type PoseName, type PoseQuats } from "./poses";

const easeOut3 = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The hero built from primitives: long coat, swept hair, sword in the right hand.
 * Drawn from sim state only (position, yaw, motion); it never changes the sim.
 */
export class HeroRig {
  readonly root: TransformNode;
  private readonly hips: TransformNode;
  private readonly tails = {} as Record<"R" | "L", TransformNode>;
  private legSwing = 0;
  private readonly j = {} as Record<Joint, TransformNode>;
  private cur: PoseQuats = clonePose(POSE_QUATS.idle);
  private from: PoseQuats | null = null;
  private pose: PoseName = "idle";
  private poseT = 0;
  private poseDur = 0.15;
  private run = 0;

  constructor(private readonly stage: Stage) {
    const { scene, look } = stage;
    const h = look.hero;
    this.root = new TransformNode("hero", scene);
    this.root.parent = stage.root;
    const hips = (this.hips = new TransformNode("hips", scene));
    hips.parent = this.root;
    hips.position.y = 0.98;
    // soft key light that only lights the hero, so the player character always reads first
    // (lighting the floor too made a bright hot spot around the feet)
    const key = new PointLight("heroKey", new Vector3(0.6, 2.6, -1.8), scene);
    key.parent = this.root;
    key.diffuse = hex(look.heroLight.color);
    key.intensity = look.heroLight.intensity;
    key.range = 6;
    key.specular = hex("#000000");
    const heroMeshes: AbstractMesh[] = [];

    const body = stage.mat("heroBody", h.body), coat = stage.mat("heroCoat", h.coat), skin = stage.mat("heroSkin", h.skin);
    const hair = stage.mat("heroHair", h.hair), trim = stage.mat("heroTrim", h.trim, { spec: 0.6 });
    const part = <T extends AbstractMesh>(mesh: T, parent: TransformNode, mat: typeof body, pos?: [number, number, number]): T => {
      mesh.parent = parent;
      mesh.material = mat;
      mesh.isPickable = false;
      if (pos) mesh.position.set(...pos);
      stage.caster(mesh);
      stage.outline(mesh);
      heroMeshes.push(mesh);
      return mesh;
    };
    const node = (name: string, parent: TransformNode, pos: [number, number, number]) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(...pos);
      n.rotationQuaternion = Quaternion.Identity();
      return n;
    };
    const J = this.j;
    J.torso = node("torso", hips, [0, 0.02, 0]);
    part(MeshBuilder.CreateCapsule("chest", { height: 0.66, radius: 0.19, tessellation: 12 }, scene), J.torso, body, [0, 0.3, 0]).scaling.set(1.12, 1, 0.8);
    part(MeshBuilder.CreateCylinder("coatTop", { diameterTop: 0.5, diameterBottom: 0.42, height: 0.5, tessellation: 14 }, scene), J.torso, coat, [0, 0.36, -0.01]).scaling.z = 0.78;
    part(MeshBuilder.CreateCylinder("collar", { diameterTop: 0.36, diameterBottom: 0.44, height: 0.16, tessellation: 14 }, scene), J.torso, coat, [0, 0.62, -0.02]);
    part(MeshBuilder.CreateTorus("belt", { diameter: 0.38, thickness: 0.05, tessellation: 18 }, scene), J.torso, trim, [0, 0.07, 0]).scaling.z = 0.8;
    J.head = node("head", J.torso, [0, 0.72, 0]);
    part(MeshBuilder.CreateSphere("skull", { diameter: 0.3, segments: 14 }, scene), J.head, skin, [0, 0.1, 0.01]).scaling.set(0.92, 1.05, 1);
    part(MeshBuilder.CreateSphere("hairCap", { diameter: 0.33, segments: 12, slice: 0.62 }, scene), J.head, hair, [0, 0.13, -0.02]);
    for (const [x, y, z, rx, rz] of [[0.06, 0.22, -0.1, -70, -12], [-0.06, 0.22, -0.1, -70, 12], [0, 0.26, -0.06, -60, 0], [0.12, 0.16, -0.1, -85, -35], [-0.12, 0.16, -0.1, -85, 35]] as const) {
      const s = part(MeshBuilder.CreateCylinder("spike", { diameterTop: 0, diameterBottom: 0.1, height: 0.3, tessellation: 6 }, scene), J.head, hair, [x, y, z]);
      s.rotation.set((rx * Math.PI) / 180, 0, (rz * Math.PI) / 180);
    }
    for (const side of ["R", "L"] as const) {
      const sx = side === "R" ? 1 : -1;
      const sh = (J[`sh${side}`] = node(`sh${side}`, J.torso, [sx * 0.29, 0.58, 0]));
      part(MeshBuilder.CreateSphere("pauldron", { diameter: 0.2, segments: 10 }, scene), sh, coat);
      part(MeshBuilder.CreateCapsule("upper", { height: 0.36, radius: 0.07, tessellation: 10 }, scene), sh, coat, [0, -0.17, 0]);
      const el = (J[`el${side}`] = node(`el${side}`, sh, [0, -0.33, 0]));
      part(MeshBuilder.CreateCapsule("fore", { height: 0.33, radius: 0.058, tessellation: 10 }, scene), el, body, [0, -0.15, 0]);
      const hand = node(`hand${side}`, el, [0, -0.33, 0]);
      part(MeshBuilder.CreateSphere("fist", { diameter: 0.12, segments: 8 }, scene), hand, skin);
      if (side === "R") this.buildSword(hand);
      const hip = (J[`hip${side}`] = node(`hip${side}`, hips, [sx * 0.11, -0.02, 0]));
      part(MeshBuilder.CreateCapsule("thigh", { height: 0.5, radius: 0.085, tessellation: 10 }, scene), hip, body, [0, -0.23, 0]);
      const kn = (J[`kn${side}`] = node(`kn${side}`, hip, [0, -0.46, 0]));
      part(MeshBuilder.CreateCapsule("shin", { height: 0.5, radius: 0.07, tessellation: 10 }, scene), kn, body, [0, -0.23, 0]);
      part(MeshBuilder.CreateBox("boot", { width: 0.14, height: 0.12, depth: 0.26 }, scene), kn, coat, [0, -0.47, 0.05]);
    }
    // Coat: two back panels that overlap at the spine, each swinging with its own leg so the
    // run reads through the coat (one solid skirt hid the legs completely).
    const tailMat = stage.mat("heroCoatTail", h.coat, { rimScale: 0.25 }); // double-sided: a full rim would glow on the inside
    const ARC = 0.3; // fraction of a full cylinder per panel
    for (const side of ["R", "L"] as const) {
      const panelNode = new TransformNode(`tail${side}`, scene);
      panelNode.parent = hips;
      panelNode.position.set(0, 0.05, -0.02);
      const panel = part(MeshBuilder.CreateCylinder(`tail${side}`, { diameterTop: 0.44, diameterBottom: 0.44 + h.coatLength * 0.55, height: h.coatLength, tessellation: 12, arc: ARC, enclose: false, sideOrientation: Mesh.DOUBLESIDE }, scene), panelNode, tailMat, [0, -h.coatLength / 2, 0]);
      // Babylon's cylinder arc starts at +X and sweeps toward -Z; rotate so the panel's centre points back-left/right.
      const c = ARC * Math.PI;
      const want = Math.atan2(side === "R" ? 0.57 : -0.57, -0.82);
      panel.rotation.y = want - Math.atan2(Math.cos(c), -Math.sin(c));
      this.tails[side] = panelNode;
    }
    // Assign after building: Babylon treats an empty include list as "light everything" and
    // only resyncs the list's meshes on later pushes, which left the floor lit.
    key.includedOnlyMeshes = heroMeshes;
  }

  private buildSword(hand: TransformNode): void {
    const { scene, look } = this.stage;
    const sword = new TransformNode("sword", scene);
    sword.parent = hand;
    const mk = (m: Mesh, mat: Material, pos: [number, number, number]) => {
      m.parent = sword;
      m.material = mat;
      m.position.set(...pos);
      m.isPickable = false;
      this.stage.caster(m);
      return m;
    };
    mk(MeshBuilder.CreateCylinder("grip", { diameter: 0.045, height: 0.24 }, scene), this.stage.mat("grip", look.hero.body), [0, -0.02, 0]);
    mk(MeshBuilder.CreateBox("guard", { width: 0.34, height: 0.05, depth: 0.07 }, scene), this.stage.mat("guardM", look.hero.trim, { spec: 0.6 }), [0, -0.13, 0]);
    mk(MeshBuilder.CreateBox("blade", { width: 0.1, height: 1.15, depth: 0.025 }, scene), this.stage.mat("bladeM", "#b9bfcc", { spec: 0.7, power: 160, rimScale: 0.4 }), [0, -0.72, 0]);
    mk(MeshBuilder.CreateBox("edge", { width: 0.02, height: 1.1, depth: 0.03 }, scene), this.stage.emissive("edgeM", look.hero.glow, 0.25), [0.055, -0.72, 0]);
  }

  setPose(name: PoseName, dur = 0.12): void {
    if (name === this.pose && !this.from) return;
    this.from = clonePose(this.cur);
    this.pose = name;
    this.poseT = 0;
    this.poseDur = Math.max(dur, 0.001);
  }

  /**
   * @param speed horizontal speed (m/s) for the run cycle and coat flutter
   * @param airborne whether the hero is off the ground
   */
  update(dt: number, t: number, pos: Vector3, yaw: number, speed: number, airborne: boolean): void {
    if (this.from) {
      this.poseT += dt;
      const k = easeOut3(Math.min(1, this.poseT / this.poseDur));
      const to = POSE_QUATS[this.pose];
      for (const jn of JOINTS) Quaternion.SlerpToRef(this.from[jn], to[jn], k, this.cur[jn]);
      this.cur.crouch = lerp(this.from.crouch, to.crouch, k);
      if (k >= 1) this.from = null;
    }
    for (const jn of JOINTS) this.j[jn].rotationQuaternion!.copyFrom(this.cur[jn]);
    const breathe = this.pose === "idle" ? Math.sin(t * 2.2) * 0.012 : 0;
    this.hips.position.y = 0.98 - this.cur.crouch * 0.42 + breathe;
    // run cycle layered over the pose, scaled by speed
    this.run = lerp(this.run, !airborne && speed > 0.5 ? Math.min(1, speed / 7.5) : 0, 1 - Math.exp(-12 * dt));
    if (this.run > 0.01) {
      const ph = t * 15;
      const s = this.run;
      const swing = Math.sin(ph);
      this.legSwing = swing * s;
      this.j.hipR.rotationQuaternion = aimQuat([0.1, -1, swing * 0.9 * s]);
      this.j.hipL.rotationQuaternion = aimQuat([-0.1, -1, -swing * 0.9 * s]);
      this.j.knR.rotationQuaternion = eulerQuat([Math.max(0, Math.cos(ph)) * 80 * s]);
      this.j.knL.rotationQuaternion = eulerQuat([Math.max(0, -Math.cos(ph)) * 80 * s]);
      // the free (left) arm swings against the legs; the sword arm only bobs so the blade stays readable
      this.j.shL.rotationQuaternion = aimQuat([-0.3, -1, swing * 0.8 * s]);
      this.j.elL.rotationQuaternion = eulerQuat([-40 - Math.max(0, swing) * 40 * s]);
      this.j.torso.rotationQuaternion!.multiplyInPlace(eulerQuat([0, swing * 8 * s, 0]));
      this.hips.position.y += Math.abs(Math.sin(ph)) * 0.06 * s;
    }
    // Coat flare. Capped well below horizontal: past ~60 degrees the open coat pointed at the
    // camera and its inside faces caught the full rim light as a white streak on the floor.
    if (this.run <= 0.01) this.legSwing = 0;
    const flutter = Math.min(1, speed / 10);
    const base = Math.min(1.0, 0.1 + flutter * 0.75 + (airborne ? 0.3 : 0)) + Math.sin(t * 9) * 0.05 * (0.3 + flutter);
    // each panel is pushed forward by its leg (positive swing = right leg forward)
    this.tails.R.rotation.x = base - this.legSwing * 0.45;
    this.tails.L.rotation.x = base + this.legSwing * 0.45;
    this.root.position.copyFrom(pos);
    this.root.rotation.y = yaw;
  }
}
