import { AbstractMesh, Mesh, Quaternion, TransformNode, type Node, type StandardMaterial } from "@babylonjs/core";
import { type Stage } from "../stage";

const GHOST_TIME = 0.55; // s the afterimage takes to fade

/**
 * Perfect-dodge afterimage: a translucent cyan copy of the hero frozen in the pose he had when the
 * attack would have landed. The copy is cloned ONCE from the hero's hierarchy (shared geometry, one
 * ghost material) and kept hidden; showing it copies every node's local transform, visibility and
 * parent (the sword moves between hand and back), so no meshes are created during play.
 */
export class HeroGhost {
  private readonly root: TransformNode;
  private readonly pairs: [Node, Node][] = [];
  private readonly map = new Map<Node, Node>();
  private readonly mat: StandardMaterial;
  private t = -1;

  constructor(stage: Stage, private readonly hero: TransformNode) {
    this.mat = stage.emissive("heroGhostM", "#9fe8ff", 1);
    this.mat.alpha = 0.4;
    this.mat.backFaceCulling = true;
    // clone node by node (one level at a time): a whole-tree clone would also copy the hero's key light
    const cloneTree = (src: Node, parent: TransformNode | null): TransformNode | null => {
      if (!(src instanceof TransformNode)) return null;
      const d: TransformNode = src instanceof Mesh ? src.clone(src.name + "Ghost", parent, true) : src.clone(src.name + "Ghost", parent, true)!;
      this.pairs.push([src, d]);
      this.map.set(src, d);
      if (d instanceof AbstractMesh) {
        d.material = this.mat;
        d.renderOutline = false;
        d.isPickable = false;
        d.receiveShadows = false;
        stage.noGlow(d);
      }
      for (const c of src.getChildren()) cloneTree(c, d);
      return d;
    };
    this.root = cloneTree(hero, hero.parent as TransformNode | null)!;
    this.root.setEnabled(false);
  }

  /** Leaves the afterimage where the hero is now, in his current pose. */
  show(): void {
    for (const [s, d] of this.pairs) {
      if (s instanceof TransformNode && d instanceof TransformNode) {
        const sp = s.parent ? this.map.get(s.parent) : null;
        if (sp && d.parent !== sp) d.parent = sp;
        d.position.copyFrom(s.position);
        d.scaling.copyFrom(s.scaling);
        if (s.rotationQuaternion) (d.rotationQuaternion ??= new Quaternion()).copyFrom(s.rotationQuaternion);
        else d.rotation.copyFrom(s.rotation);
      }
      if (s !== this.hero) d.setEnabled(s.isEnabled(false));
    }
    this.root.position.copyFrom(this.hero.position);
    this.root.rotation.copyFrom(this.hero.rotation);
    this.t = 0;
    this.root.setEnabled(true);
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const k = this.t / GHOST_TIME;
    if (k >= 1) {
      this.t = -1;
      this.root.setEnabled(false);
      return;
    }
    // bright at first, then thins out while drifting a touch upward
    this.mat.alpha = 0.45 * (1 - k) * (1 - k);
    this.mat.emissiveColor.set(0.62 + 0.3 * (1 - k), 0.9, 1).scaleInPlace(1 + (1 - k));
    this.root.position.y += dt * 0.25;
  }

}
