"""Scores a converted selftest model against the v1 model it was made from (npm run model-convert -- --selftest).

  blender -b --factory-startup -P tools/model-convert/selftest/evaluate.py -- --spec <eval.json>

eval.json: { out (converted .glb), src (v1 .glb), caps (caps.json from --debug), input (the synthetic input),
truth (its per-face v1 node and material, from make_input), transforms (transforms.json from --debug),
chains: [{ name, pivot, nodes }], result }

Every triangle of the output that came from the source surface (the caps that close the cuts are left out:
they are new geometry) is followed back to where it came from: rest pose -> the input's pose (the converter's
own limb rotations) -> the input file (its orientation / scale), onto the nearest input face, whose v1 node and
material are known. "assigned" = the output node is that original node, "colour" = the output material is
that original material. The pose is scored separately (arms: the direction from the shoulder pivot to the
centroid of the last link's faces, output vs v1: 0 = straightened exactly back to the rest pose). For
reference, "overlap*" scores the same against the nearest v1 face in the rest pose after a scale + offset
alignment (it also counts every millimetre of pose error).
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "py"))

import numpy as np  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import bl  # noqa: E402
import glbio  # noqa: E402
from meshops import tri_normals  # noqa: E402


def source_truth(spec, out, onode, ref):
    """v1 node and material of the input face every output face came from (via the converter's transforms)."""
    tr = json.load(open(spec["transforms"], encoding="utf8"))
    A, t = np.asarray(tr["A"], float), np.asarray(tr["t"], float)
    src = bl.import_source(spec["input"])
    truth = np.load(spec["truth"])
    if len(truth) != len(src["F"]):
        raise ValueError(f"the input has {len(src['F'])} faces, its truth {len(truth)}")
    tree = BVHTree.FromPolygons([tuple(v) for v in src["V"]], [tuple(f) for f in src["F"].tolist()], all_triangles=True)
    P = out["V"][out["F"]].mean(axis=1)
    for node, u in tr["unpose"].items():
        s = onode == node
        P[s] = (P[s] - np.asarray(u["pivotRest"])) @ np.asarray(u["R"]).T + np.asarray(u["pivotPosed"])
    P = (P - t) @ np.linalg.inv(A).T
    idx = np.array([tree.find_nearest(tuple(p))[2] for p in P])
    names = np.array(ref["node_names"])
    mats = np.array(ref["mat_names"])
    return names[truth[idx, 0]], mats[truth[idx, 1]]


def visible_truth(tree, C, fn, reach=0.008):
    """The v1 face seen from just outside each point along its normal (the outer layer where v1 stacks thin
    shells: hair over the skull, straps on the coat), else the nearest v1 face. Returns indices, distances."""
    idx = np.empty(len(C), np.int64)
    dist = np.empty(len(C))
    for i, (c, n) in enumerate(zip(C, fn)):
        o = c + n * reach
        hit = tree.ray_cast(tuple(o), tuple(-n), 2 * reach)
        if hit[2] is not None:
            idx[i], dist[i] = hit[2], abs(hit[3] - reach)
        else:
            near = tree.find_nearest(tuple(c))
            idx[i], dist[i] = near[2], near[3]
    return idx, dist


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    spec = json.load(open(argv[argv.index("--spec") + 1], encoding="utf8"))
    out = glbio.read_contract(spec["out"])
    ref = glbio.read_contract(spec["src"])
    caps = json.load(open(spec["caps"], encoding="utf8")) if spec.get("caps") and os.path.exists(spec["caps"]) else {}
    # cap mask in read order: nodes in file order, primitives in order
    is_cap = np.zeros(len(out["F"]), bool)
    pos = 0
    with open(spec["out"], "rb") as fh:
        doc, _ = glbio._parse(fh.read())
    for n in doc["nodes"]:
        if "mesh" not in n:
            continue
        masks = caps.get(n["name"], [])
        for k, p in enumerate(doc["meshes"][n["mesh"]]["primitives"]):
            cnt = doc["accessors"][p["indices"]]["count"] // 3
            if k < len(masks) and len(masks[k]) == cnt:
                is_cap[pos:pos + cnt] = np.frombuffer(masks[k].encode(), np.uint8) == ord("1")
            pos += cnt
    tree = BVHTree.FromPolygons([tuple(v) for v in ref["V"]], [tuple(f) for f in ref["F"].tolist()])
    C = out["V"][out["F"]].mean(axis=1)
    fn, area = tri_normals(out["V"], out["F"])
    on = ~is_cap
    # placement and scale are not what is scored here: the converter places the model by the contract's rules
    # (soles on the ground, eye height, the size box), v1 is one realisation of them (the v1 imp floats 3 cm
    # above the ground); the contract check covers placement. So the output is first aligned onto v1 by a
    # uniform scale and an offset (no rotation: the pose and facing ARE scored), then the truth is read.
    s, shift = 1.0, np.zeros(3)
    sample = np.nonzero(on)[0][:: max(1, int(on.sum() // 4000))]
    P = C[sample]
    for _ in range(10):
        X = P * s + shift
        Q = np.array([tree.find_nearest(tuple(x))[0] for x in X])
        pc, qc = P.mean(0), Q.mean(0)
        s2 = float(((P - pc) * (Q - qc)).sum() / ((P - pc) ** 2).sum())
        shift2 = qc - s2 * pc
        done = abs(s2 - s) < 1e-5 and np.linalg.norm(shift2 - shift) < 1e-5
        s, shift = s2, shift2
        if done:
            break
    C = C * s + shift
    idx, dist = visible_truth(tree, C, fn)
    onode = np.array([out["node_names"][i] for i in out["face_node"]])
    rnode = np.array([ref["node_names"][i] for i in ref["face_node"][idx]])
    omat = np.array([out["mat_names"][i] for i in out["face_mat"]])
    rmat = np.array([ref["mat_names"][i] for i in ref["face_mat"][idx]])
    overlap_node_ok = onode == rnode
    overlap_mat_ok = omat == rmat
    # the truth where each face came from (see the header)
    snode, smat = source_truth(spec, out, onode, ref)
    node_ok = onode == snode
    mat_ok = omat == smat
    res = {
        "faces": int(len(out["F"])),
        "capFaces": int(is_cap.sum()),
        "assigned": round(float(node_ok[on].mean()) * 100, 2),
        "assignedByArea": round(float((node_ok[on] * area[on]).sum() / area[on].sum()) * 100, 2),
        "colour": round(float(mat_ok[on].mean()) * 100, 2),
        "colourByArea": round(float((mat_ok[on] * area[on]).sum() / area[on].sum()) * 100, 2),
        "overlapAssigned": round(float(overlap_node_ok[on].mean()) * 100, 2),
        "overlapColour": round(float(overlap_mat_ok[on].mean()) * 100, 2),
        "surfaceGapMm": round(float(np.median(dist[on])) * 1000, 2),
        "alignedByMm": [round(float(x) * 1000, 2) for x in shift],
        "alignedScale": round(s, 5),
    }
    rnode, rmat = snode, smat
    # the worst nodes / materials, for the log: count and where (mean position)
    def top(a, b, sel):
        out_ = {}
        for key in set(zip(b[sel], a[sel])):
            s = sel & (b == key[0]) & (a == key[1])
            out_[f"{key[0]}->{key[1]}"] = (int(s.sum()), [round(float(x), 2) for x in C[s].mean(0)])
        return dict(sorted(out_.items(), key=lambda x: -x[1][0])[:8])
    res["assignErrors"] = top(onode, rnode, on & ~node_ok)
    res["colourErrors"] = top(omat, rmat, on & ~mat_ok)
    arms = {}
    for ch in spec.get("chains", []):
        pivot = np.asarray(ch["pivot"], float)
        so = on & np.isin(onode, ch["nodes"])
        sr = np.isin(np.array([ref["node_names"][i] for i in ref["face_node"]]), ch["nodes"])
        if not so.any() or not sr.any():
            continue
        co = np.average(C[so], axis=0, weights=area[so])
        Cr = ref["V"][ref["F"][sr]].mean(axis=1)
        _, ar = tri_normals(ref["V"], ref["F"][sr])
        cr = np.average(Cr, axis=0, weights=ar)
        a, b = co - pivot, cr - pivot
        err = math.degrees(math.acos(max(-1, min(1, float(a @ b / np.linalg.norm(a) / np.linalg.norm(b))))))
        down = math.degrees(math.acos(max(-1, min(1, float(-a[1] / np.linalg.norm(a))))))
        arms[ch["name"]] = {"errorDeg": round(err, 2), "fromVerticalDeg": round(down, 2), "v1FromVerticalDeg": round(math.degrees(math.acos(max(-1, min(1, float(-b[1] / np.linalg.norm(b)))))), 2)}
    res["arms"] = arms
    with open(spec["result"], "w", encoding="utf8") as fh:
        json.dump(res, fh, indent=2)
    print(f"[evaluate] {json.dumps(res)}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        import traceback
        traceback.print_exc()
        print(f"[evaluate] FAILED: {e}", flush=True)
        sys.exit(3)
    sys.exit(0)
