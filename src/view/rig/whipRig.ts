import { Color3, Mesh, MeshBuilder, TransformNode, Vector3, VertexBuffer, VertexData, type StandardMaterial } from "@babylonjs/core";
import type { FighterView, MoveDef } from "../../combat/types";
import { anchorAt, modelMaterials, nodeMeshes } from "../models/modelMeshes";
import { hex, type Stage } from "../stage";
import { anchorsOf } from "./moveAnims";
import { LASH_LAG, REST_LASH, WHIP_LASH, type LashKey } from "./whipAnims";

/** Rest length of the whip (m): at full reach the lash is taut, shorter throws sag and drape on the floor. */
export const WHIP_LENGTH = 6.2;
/** Where the lash leaves the handle, in the handle's frame (grip at the origin, collar down -y). contract.json (whip) mirrors it. */
export const WHIP_LASH_START = [0, -0.3, 0] as const;
/** Points along the whip (handle end to tip) and sides of the tube around them. */
const N = 30;
const SIDES = 6;
/** Tube radius at the handle and at the tip (thick enough to read at gameplay distance, thinner than the hitbox). */
const R0 = 0.062;
const R1 = 0.026;
/** The whip leaves the handle along it for this far before bending toward the tip. */
const HANDLE_LEAD = 0.9;
/** Sag of a slack whip, as a share of the slack; a slack whip also snakes sideways (S-curve) by WAVE of it. */
const SAG = 0.55;
const WAVE = 0.1;
/** Most a slack whip droops (m): more read as a pole hanging off the hand when airborne. */
const SAG_MAX = 1.4;
/** A move start / end cross-fades the whip shape (s). */
const BLEND = 0.09;
/** Drawing the whip (swap to it): it unrolls out of the fist over this long (s), then cracks. */
const UNFURL = 0.24;
/** The whip draws taut to a latched target over this long (s). */
const ANCHOR_IN = 0.05;
/** Charge stance: the whip twirls overhead like a lasso (turns per second at level 0 / 1 / 2). */
const TWIRL = [1.1, 1.8, 2.8];
/** The twirl is flung out taut: only this share of the slack sags. */
const TWIRL_SAG = 0.25;

interface Lash { ang: number; y: number; r: number }

/**
 * The whip: a short handle in the right fist and a tapered tube bent along a keyed lash curve. Pure view:
 * the curve comes from the move's frame data (whipAnims.ts LASH keys in anchor space), never from the sim's
 * state, so captures are deterministic.
 *
 * Shape model: WHIP_LASH gives where the tip is at every move frame. A point at `s` along the whip (0 =
 * handle, 1 = tip) sits on the line from the hand to where the tip will be LASH_LAG * (1 - s) frames later,
 * so the part near the hand leads and the tip trails: a sweep bends the whip into a curve behind its motion
 * and an overhead crack rolls a loop out to the tip. The whip leaves the handle along it (HANDLE_LEAD) and
 * sags with its slack when the tip is closer than its length. While the lash has caught something (a pull or
 * a reel) the whip draws taut from the hand to the victim instead.
 */
export class WhipRig {
  private readonly handle: TransformNode;
  private readonly lashStart: TransformNode;
  private readonly mesh: Mesh;
  private readonly popper: Mesh;
  private readonly mat: StandardMaterial;
  /** whip.glb's glow ring on the collar (null with the primitive handle): follows the lash's glow. */
  private handleGlow: StandardMaterial | null = null;
  private readonly pos: Float32Array;
  private readonly nrm: Float32Array;
  private readonly pts: Vector3[] = [];
  private readonly from: Vector3[] = [];
  private blendT = 1;
  private blendDur = BLEND;
  /** Unrolling after a swap: crack when the unfurl finishes. */
  private unfurling = false;
  /** What the shape comes from: a whip move, the charge twirl, the rest pose (or nothing drawn yet). */
  private src: object | null = null;
  private anchorK = 0;
  private lastF = -1;
  private lastMove: MoveDef | null = null;
  private readonly glowBase: Color3;
  private readonly glowHot: Color3;
  private glow = 0.3;
  /** Tip and a point 1.3 m back along the whip, world space, after the last update (trail / crack anchors). */
  readonly tip = new Vector3();
  readonly tipBase = new Vector3();
  /** A crack happened this frame (the tip reached full speed in an active window) at `crackAt`; the view sparks it. */
  crack = false;
  crackHeavy = false;
  readonly crackAt = new Vector3();
  private unfurlNext = false;
  /** The whip is drawn taut to a caught victim (no trail). */
  anchored = false;
  visible = false;
  // scratch
  private readonly l: Lash = { ang: 0, y: 0, r: 0 };
  private readonly H = new Vector3();
  private readonly hd = new Vector3();
  private readonly T = new Vector3();
  private readonly t1 = new Vector3();
  private readonly t2 = new Vector3();
  private readonly nA = new Vector3();
  private readonly nB = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  constructor(private readonly stage: Stage, hand: TransformNode) {
    const { scene, look } = stage;
    this.handle = new TransformNode("whipHandle", scene);
    this.handle.parent = hand;
    this.lashStart = new TransformNode("whipLashStart", scene);
    this.lashStart.parent = this.handle;
    const wm = stage.models.get("whip");
    if (wm) {
      // whip.glb: the handle only (the lash stays the game's tube); its glow ring burns with the lash (update)
      const glow = (this.handleGlow = stage.emissive("whipHandleGlowM", look.hero.glow, 0.3));
      nodeMeshes(stage, wm, "whipHandle", this.handle, "whipHandle", modelMaterials(stage, "whip", wm, () => glow));
      this.lashStart.position.set(...anchorAt(wm, "lashStart", WHIP_LASH_START));
    } else {
      const leather = stage.mat("whipGrip", "#2a2230", { spec: 0.3 });
      const trim = stage.mat("whipTrim", look.hero.trim, { spec: 0.7, power: 90 });
      const part = (m: Mesh, mat: StandardMaterial, y: number) => {
        m.parent = this.handle;
        m.material = mat;
        m.position.y = y;
        m.isPickable = false;
        stage.outline(m);
        stage.caster(m);
        return m;
      };
      // grip in the fist, a pommel above it, a metal collar where the lash leaves the handle
      part(MeshBuilder.CreateCylinder("whipGripM", { diameterTop: 0.075, diameterBottom: 0.06, height: 0.34, tessellation: 8 }, scene), leather, -0.1);
      part(MeshBuilder.CreateSphere("whipPommel", { diameter: 0.1, segments: 6 }, scene), trim, 0.08);
      part(MeshBuilder.CreateCylinder("whipCollar", { diameter: 0.09, height: 0.06, tessellation: 8 }, scene), trim, -0.28);
      this.lashStart.position.set(...WHIP_LASH_START);
    }

    for (let i = 0; i < N; i++) {
      this.pts.push(new Vector3());
      this.from.push(new Vector3());
    }
    this.pos = new Float32Array(N * SIDES * 3);
    this.nrm = new Float32Array(N * SIDES * 3);
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) {
      for (let k = 0; k < SIDES; k++) {
        const a = i * SIDES + k, b = i * SIDES + ((k + 1) % SIDES), c = a + SIDES, d = b + SIDES;
        idx.push(a, c, b, b, c, d);
      }
    }
    const m = (this.mesh = new Mesh("whipLash", scene));
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.normals = this.nrm;
    vd.indices = idx;
    vd.applyToMesh(m, true);
    m.parent = stage.root;
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true; // bounds change every frame
    this.mat = stage.mat("whipLashM", "#1d1a24", { spec: 0.35, power: 40, rimScale: 0.6 });
    this.glowBase = hex(look.hero.glow).scale(0.3);
    this.glowHot = hex(look.slash[1]);
    this.mat.emissiveColor.copyFrom(this.glowBase);
    m.material = this.mat;
    stage.outline(m);
    stage.caster(m);
    // the cracker: a bright bead at the tip, so the end of the lash always reads
    this.popper = MeshBuilder.CreateSphere("whipPopper", { diameter: 0.13, segments: 6 }, scene);
    this.popper.parent = stage.root;
    this.popper.isPickable = false;
    this.popper.material = stage.emissive("whipPopperM", look.slash[1], 1.2);
    // the lash hangs from the stage root, outside the hero: the character light by hand (the handle comes with him)
    stage.chars.tag(m, "hero");
    this.setVisible(false);
  }

  private setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    if (on) this.unfurlNext = true;
    this.handle.setEnabled(on);
    this.mesh.setEnabled(on);
    this.popper.setEnabled(on);
  }

  /**
   * @param on the whip is in hand (weapon whip, no gun out)
   * @param move the move acted out (or null), `f` its fractional frame
   * @param state fighter state (charge stance twirls the whip overhead)
   * @param anchor the caught victim's centre (world) while a pull / reel holds it, else null
   */
  update(dt: number, t: number, on: boolean, move: MoveDef | null, f: number, state: FighterView["state"], chargeLevel: 0 | 1 | 2, rootPos: Vector3, yaw: number, anchor: Vector3 | null): void {
    this.setVisible(on);
    this.crack = false;
    if (!on) {
      this.src = null;
      this.lastMove = null;
      return;
    }
    const whipMove = move && WHIP_LASH[move.anim] ? move : null;
    this.handStart();
    const src = whipMove ?? (state === "charge" ? SRC_CHARGE : SRC_REST);
    const restarted = whipMove !== null && whipMove === this.lastMove && f + 0.5 < this.lastF;
    if (this.unfurlNext) {
      // drawn: the lash starts rolled up at the fist and unrolls into whatever it is doing
      this.unfurlNext = false;
      for (let i = 0; i < N; i++) this.from[i]!.copyFrom(this.H).addInPlace(this.hd.scale(0.25 * (i / (N - 1))));
      this.blendT = 0;
      this.blendDur = UNFURL;
      this.unfurling = true;
      this.src = src;
      this.lastF = -1;
    } else if (src !== this.src || restarted) {
      if (this.src !== null) {
        for (let i = 0; i < N; i++) this.from[i]!.copyFrom(this.pts[i]!);
        this.blendT = 0;
        this.blendDur = BLEND;
      } else this.blendT = 1;
      this.src = src;
      this.lastF = -1;
    }
    this.anchorK = anchor ? Math.min(1, this.anchorK + dt / ANCHOR_IN) : Math.max(0, this.anchorK - dt / ANCHOR_IN);
    this.anchored = anchor !== null;

    // the shape this frame
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1);
      if (whipMove) lashAt(WHIP_LASH[whipMove.anim]!, whipMove, f + LASH_LAG * (1 - s), this.l);
      else if (state === "charge") this.twirl(t - (LASH_LAG * (1 - s)) / 60, chargeLevel);
      else restLash(this.l);
      this.place(this.l, rootPos, yaw, this.T);
      if (anchor && this.anchorK > 0) Vector3.LerpToRef(this.T, anchor, this.anchorK, this.T);
      this.point(s, this.T, this.pts[i]!);
    }
    this.sag(this.pts, (1 - this.anchorK) * (src === SRC_CHARGE ? TWIRL_SAG : 1));
    if (this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + dt / this.blendDur);
      const u = this.blendT;
      // an unfurl rolls out from the hand: points further along the whip start later
      for (let i = 0; i < N; i++) {
        const s = i / (N - 1);
        const k = this.unfurling ? Math.max(0, Math.min(1, u * 1.6 - s * 0.6)) : u;
        Vector3.LerpToRef(this.from[i]!, this.pts[i]!, 1 - (1 - k) ** 3, this.pts[i]!);
      }
    }
    this.tip.copyFrom(this.pts[N - 1]!);
    if (this.unfurling && this.blendT >= 1) {
      this.unfurling = false;
      this.crack = true;
      this.crackHeavy = false;
      this.crackAt.copyFrom(this.tip);
    }
    this.tipBase.copyFrom(this.pts[Math.round((N - 1) * 0.78)]!);

    // cracks: once per hit (per tick for multi-hits), 60 % into the window, when the tip is fastest
    if (whipMove && whipMove === this.lastMove && this.lastF >= 0) {
      for (const h of whipMove.hits) {
        const step = h.every ?? h.to - h.from;
        for (let c = h.from + 0.6 * Math.min(step, h.to - h.from); c < h.to; c += step) {
          if (this.lastF < c && f >= c) {
            this.crack = true;
            this.crackHeavy = h.heavy === true;
            this.crackAt.copyFrom(this.tip);
          }
        }
      }
    }
    this.lastMove = whipMove;
    this.lastF = f;

    // glow: hot inside active windows (like the blade's edge), cool at rest
    let want = 0.3;
    if (whipMove) for (const h of whipMove.hits) if (f >= h.from - 1 && f < h.to + 2) want = 1;
    if (state === "charge") want = 0.5 + chargeLevel * 0.45;
    this.glow += (want - this.glow) * (1 - Math.exp(-20 * dt));
    Color3.LerpToRef(this.glowBase, this.glowHot, Math.max(0, Math.min(1, (this.glow - 0.3) / 0.7)), this.mat.emissiveColor);
    this.handleGlow?.emissiveColor.copyFrom(this.mat.emissiveColor).scaleInPlace(2.5);
    this.popper.position.copyFrom(this.tip);
    this.popper.scaling.setAll(0.55 + this.glow * 0.7);
    this.writeTube();
  }

  /**
   * One point of the whip at move frame `f` (trail samples): the hand as it is now moved by the root's
   * displacement, the lash at `f`. `root` is where the rig root was at that frame.
   */
  pointAt(m: MoveDef, f: number, s: number, root: Vector3, nowRoot: Vector3, yaw: number, out: Vector3): Vector3 {
    const keys = WHIP_LASH[m.anim];
    if (!keys) return out.copyFrom(this.tip);
    // the tip first: the sag of a point depends on how slack the whole whip is
    lashAt(keys, m, f, this.l);
    this.place(this.l, root, yaw, this.t1);
    const hx = this.H.x + root.x - nowRoot.x, hy = this.H.y + root.y - nowRoot.y, hz = this.H.z + root.z - nowRoot.z;
    const chord = Math.hypot(this.t1.x - hx, this.t1.y - hy, this.t1.z - hz);
    lashAt(keys, m, f + LASH_LAG * (1 - s), this.l);
    this.place(this.l, root, yaw, this.t2);
    const b = HANDLE_LEAD * 3 * s * (1 - s) * (1 - s);
    out.set(hx + (this.t2.x - hx) * s + this.hd.x * b, hy + (this.t2.y - hy) * s + this.hd.y * b, hz + (this.t2.z - hz) * s + this.hd.z * b);
    out.y -= Math.min(SAG_MAX, Math.max(0, WHIP_LENGTH - chord) * SAG) * Math.sin(Math.PI * s);
    const floor = this.stage.ground.floorAt(out.x, out.z, hy) + 0.03; // the floor under it (a slope on the field), not y = 0
    if (out.y < floor) out.y = floor;
    return out;
  }

  /** Hand end of the lash and the handle direction, world space (forces the arm chain's matrices). */
  private handStart(): void {
    this.lashStart.computeWorldMatrix(true);
    this.H.copyFrom(this.lashStart.absolutePosition);
    this.handle.computeWorldMatrix(true);
    this.hd.copyFrom(this.H).subtractInPlace(this.handle.absolutePosition).normalize();
  }

  private twirl(time: number, level: 0 | 1 | 2): void {
    const l = this.l;
    l.ang = time * TWIRL[level]! * 360;
    l.y = 2.3 + level * 0.15;
    l.r = 3.4 + level * 0.6;
  }

  /** Root-space lash (angle, height, reach) to world. */
  private place(l: Lash, root: Vector3, yaw: number, out: Vector3): void {
    const a = (l.ang * Math.PI) / 180;
    const lx = Math.sin(a) * l.r, lz = Math.cos(a) * l.r;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    out.set(root.x + lx * c + lz * s, root.y + l.y, root.z - lx * s + lz * c);
  }

  /** Point `s` of the whip on the line from the hand toward `T`, leaving the handle along it. */
  private point(s: number, T: Vector3, out: Vector3): void {
    const H = this.H, b = HANDLE_LEAD * 3 * s * (1 - s) * (1 - s);
    out.set(H.x + (T.x - H.x) * s + this.hd.x * b, H.y + (T.y - H.y) * s + this.hd.y * b, H.z + (T.z - H.z) * s + this.hd.z * b);
  }

  /**
   * A whip shorter than its length between hand and tip droops and snakes sideways in an S (weight `k`: 0 when
   * drawn taut); never under the floor.
   */
  private sag(p: Vector3[], k: number): void {
    const tip = p[N - 1]!;
    const slack = Math.max(0, WHIP_LENGTH - Vector3.Distance(this.H, tip)) * k;
    // sideways = horizontal perpendicular of the hand -> tip chord
    let sx = -(tip.z - this.H.z), sz = tip.x - this.H.x;
    const sl = Math.hypot(sx, sz);
    if (sl > 1e-4) { sx /= sl; sz /= sl; } else { sx = 1; sz = 0; }
    for (let i = 0; i < N; i++) {
      const v = p[i]!, s = i / (N - 1);
      v.y -= Math.min(SAG_MAX, slack * SAG) * Math.sin(Math.PI * s);
      const w = slack * WAVE * Math.sin(Math.PI * 2 * s) * s;
      v.x += sx * w;
      v.z += sz * w;
      const floor = this.stage.ground.floorAt(v.x, v.z, this.H.y) + 0.03; // lies on a slope / ruin top, never in it
      if (v.y < floor) v.y = floor;
    }
  }

  /** Rings of SIDES vertices round each point, oriented by a frame carried along the curve (no twist flips). */
  private writeTube(): void {
    const P = this.pts, pos = this.pos, nrm = this.nrm;
    const T = this.t1, nA = this.nA, nB = this.nB;
    for (let i = 0; i < N; i++) {
      const a = P[Math.max(0, i - 1)]!, b = P[Math.min(N - 1, i + 1)]!;
      T.copyFrom(b).subtractInPlace(a);
      if (T.lengthSquared() < 1e-10) T.set(0, 0, 1);
      T.normalize();
      if (i === 0) {
        // first frame: any normal perpendicular to the tangent
        Vector3.CrossToRef(T, Math.abs(T.y) > 0.9 ? Vector3.RightReadOnly : this.up, nA);
        nA.normalize();
      } else {
        // carry the previous normal: remove its component along the new tangent
        const d = Vector3.Dot(nA, T);
        nA.x -= T.x * d; nA.y -= T.y * d; nA.z -= T.z * d;
        if (nA.lengthSquared() < 1e-8) Vector3.CrossToRef(T, this.up, nA);
        nA.normalize();
      }
      Vector3.CrossToRef(T, nA, nB);
      const s = i / (N - 1);
      const r = R0 + (R1 - R0) * Math.pow(s, 0.7);
      const c = P[i]!;
      for (let k = 0; k < SIDES; k++) {
        const th = (k / SIDES) * Math.PI * 2;
        const cs = Math.cos(th), sn = Math.sin(th);
        const nx = nA.x * cs + nB.x * sn, ny = nA.y * cs + nB.y * sn, nz = nA.z * cs + nB.z * sn;
        const o = (i * SIDES + k) * 3;
        pos[o] = c.x + nx * r; pos[o + 1] = c.y + ny * r; pos[o + 2] = c.z + nz * r;
        nrm[o] = nx; nrm[o + 1] = ny; nrm[o + 2] = nz;
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, pos, false, false);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, nrm, false, false);
  }
}

const SRC_CHARGE = {};
const SRC_REST = {};

function restLash(out: Lash): void {
  out.ang = REST_LASH[1];
  out.y = REST_LASH[2];
  out.r = REST_LASH[3];
}

const inWindow = (p: number): number => {
  const w = Math.floor((p - 1) / 2 + 1e-9);
  return w >= 0 && p >= 2 * w + 1 - 1e-9 && p <= 2 * w + 2 + 1e-9 ? w : -1;
};

/** The lash at fractional move frame `f`: anchor phase (linear inside windows, like the hitbox), then the keys. */
export function lashAt(keys: readonly LashKey[], m: MoveDef, f: number, out: Lash): void {
  const an = anchorsOf(m);
  let ph = an.length - 1;
  if (f <= 0) ph = 0;
  else {
    for (let i = 0; i < an.length - 1; i++) {
      const s = an[i]!, e = an[i + 1]!;
      if (f < e) {
        ph = i + (e > s ? (f - s) / (e - s) : 0);
        break;
      }
    }
  }
  const k0 = keys[0]!;
  if (ph <= k0[0]) return set(out, k0);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!, b = keys[i + 1]!;
    if (ph < b[0]) {
      let u = (ph - a[0]) / (b[0] - a[0]);
      const w = inWindow(a[0]);
      if (!(w >= 0 && w === inWindow(b[0]))) u = u * u * (3 - 2 * u);
      out.ang = a[1] + (b[1] - a[1]) * u;
      out.y = a[2] + (b[2] - a[2]) * u;
      out.r = a[3] + (b[3] - a[3]) * u;
      return;
    }
  }
  set(out, keys[keys.length - 1]!);
}

function set(out: Lash, k: LashKey): void {
  out.ang = k[1];
  out.y = k[2];
  out.r = k[3];
}
