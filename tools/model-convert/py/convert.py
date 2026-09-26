"""npm run model-convert, the Blender step: an image-to-3D mesh -> a drop-in contract file.

  blender -b --factory-startup -P tools/model-convert/py/convert.py -- --plan <plan.json>

The plan (tools/model-convert/plan.mjs) holds the contract model, the resolved rules and the options. Steps:
import (any of .glb .gltf .obj .fbx .ply .stl, one or many meshes, textures / vertex colours) -> weld -> colour
per face (texture sampled at 4 points, vertex colours, or the material colour) -> nearest contract material
in OKLab -> working resolution -> orientation, scale, ground -> limb pose measured (chains) -> faces labelled
per joint node (regions + MRF, small separate pieces kept whole) -> planar joint cuts -> limbs refined and
straightened into the rest pose -> materials (allow lists, zones, --colors remaps) -> one piece per node,
openings capped with overlapping domes -> quality decimation to ~90% of the budget (colour borders last) ->
materials re-read from the texture per final triangle -> size-box fit -> smooth welded normals -> GLB +
report JSON (--debug: transforms, cap masks, labels, the undecimated pieces).
"""
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402

import bl  # noqa: E402
import glbio  # noqa: E402
import orient  # noqa: E402
import pose  # noqa: E402
import segment  # noqa: E402
from colorspace import lab_distance, linear_to_oklab  # noqa: E402
from meshops import adjacency, face_components, sample_surface, subdivide_midpoint, tri_normals, vertex_normals, weld  # noqa: E402

T0 = time.time()
WL = 1.0  # OKLab lightness weight for nearest-colour
MATCH_MARGIN = 0.03  # OKLab: colours this close to a face's best match count as matching too
MAX_SOURCE_FACES = 6_000_000  # memory guard (image-to-3D exports are well under 2 M)


def log(msg):
    print(f"[convert {time.time() - T0:6.1f}s] {msg}", flush=True)


def material_refs(plan):
    """(M, K, 3) OKLab references per material (base colour + --colors palette extras), padded with inf."""
    refs = [[m["oklab"]] + list(m["extra"]) for m in plan["materials"]]
    k = max(len(r) for r in refs)
    out = np.full((len(refs), k, 3), np.inf)
    for i, r in enumerate(refs):
        out[i, : len(r)] = r
    return out


def nearest_distances(lab, refs):
    """(m, M) OKLab distance of every face colour to every material (its closest reference)."""
    M, K, _ = refs.shape
    d = np.full((len(lab), M), np.inf)
    for k in range(K):
        ok = np.isfinite(refs[:, k, 0])
        if not ok.any():
            continue
        dk = np.full((len(lab), M), np.inf)
        dk[:, ok] = lab_distance(lab, refs[ok, k], WL)
        d = np.minimum(d, dk)
    return d


def allowed_matrix(labels, plan):
    """(L, M) bool: material m may appear on node L (the rules' allow lists and --colors allow)."""
    names = [m["name"] for m in plan["materials"]]
    allowed = np.ones((len(labels), len(names)), bool)
    for mname, nodes in plan["rules"].get("allow", {}).items():
        allowed[:, names.index(mname)] = [n in nodes for n in labels]
    return allowed


def zone_mask(plan, C_rest):
    """(m, M) bool: the rules' spatial zones (a material only inside / outside a region, rest pose)."""
    names = [m["name"] for m in plan["materials"]]
    out = np.ones((len(C_rest), len(names)), bool)
    for mname, z in plan["rules"].get("zones", {}).items():
        inside = segment.region_mask(z["region"], C_rest)
        out[:, names.index(mname)] = inside if z["inside"] else ~inside
    return out


def nearest_allowed(dist, lab, allowed, zones=None):
    ok = allowed[lab] if zones is None else allowed[lab] & zones
    d = np.where(ok, dist, np.inf)
    none = ~np.isfinite(d).any(axis=1)
    d[none] = dist[none]
    return d.argmin(axis=1)


def assign_materials(dist, lab, labels, plan, C_rest, src_lab):
    """Material per working face: nearest allowed on its node and place, then the --colors remaps in order."""
    mat = nearest_allowed(dist, lab, allowed_matrix(labels, plan), zone_mask(plan, C_rest))
    return apply_remaps(mat, lab, labels, plan, C_rest, src_lab)


def apply_remaps(mat, lab, labels, plan, C_rest, src_lab):
    names = [m["name"] for m in plan["materials"]]
    for r in plan.get("remap", []):
        sel = np.ones(len(mat), bool)
        if "from" in r:
            sel &= np.isin(mat, [names.index(x) for x in r["from"]])
        if "nodes" in r:
            sel &= np.isin(lab, [labels.index(x) for x in r["nodes"] if x in labels])
        if "near" in r:
            sel &= lab_distance(src_lab, np.asarray([r["near"]]), 1.0)[:, 0] <= r["within"]
        if "box" in r:
            sel &= np.all((C_rest >= r["box"]["min"]) & (C_rest <= r["box"]["max"]), axis=1)
        mat[sel] = names.index(r["to"])
    return mat


def resample_parts(parts, labels, plan, sampler, A, t, unpose, refs):
    """Final material of every (decimated) face that came from the source surface: the source colour read at
    its centre and a quarter of the way to each corner, mapped back into the input (rest -> posed -> input
    space); each sample takes its nearest material allowed on the face's node, the majority wins (the centre
    breaks ties). The decimation collapses colour borders last, so few faces straddle two colours; samples
    near the centre keep a long thin face (down a shaft) from reading the ring at its far corner."""
    allowed = allowed_matrix(labels, plan)
    Ainv = np.linalg.inv(A)
    M = len(plan["materials"])
    for L, p in parts.items():
        idx = np.nonzero(~p["cap"])[0]
        if len(idx) == 0:
            continue
        T = p["V"][p["F"][idx]]
        cen = T.mean(axis=1)
        pts = np.concatenate([cen[:, None, :], 0.75 * cen[:, None, :] + 0.25 * T], axis=1).reshape(-1, 3)
        if L in unpose:
            R, pr, pp = unpose[L]
            pts = (pts - pr) @ R.T + pp
        lab_s = linear_to_oklab(sampler.colors((pts - t) @ Ainv.T))
        d = nearest_distances(lab_s, refs)
        m = nearest_allowed(d, np.full(len(d), L), allowed, zone_mask(plan, np.repeat(cen, 4, axis=0))).reshape(-1, 4)
        votes = np.zeros((len(m), M))
        np.add.at(votes, (np.repeat(np.arange(len(m)), 4), m.ravel()), 1.0)
        votes[np.arange(len(m)), m[:, 0]] += 0.5
        mat = votes.argmax(axis=1)
        p["mat"][idx] = apply_remaps(mat, np.full(len(mat), L), labels, plan, cen, lab_s[0::4])


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    plan = json.load(open(argv[argv.index("--plan") + 1], encoding="utf8"))
    opts = plan["options"]
    rng = np.random.default_rng(opts["seed"])
    rules = plan["rules"]
    names = [m["name"] for m in plan["materials"]]
    mat_index = {n: i for i, n in enumerate(names)}
    report = {"id": plan["id"], "input": plan["input"], "output": plan["output"], "warnings": []}
    warn = lambda s: (report["warnings"].append(s), log("WARNING " + s))

    # ---------------------------------------------------------------- import, weld, colours
    src = bl.import_source(plan["input"])
    V, F = src["V"], src["F"]
    report["sourceFaces"] = int(len(F))
    log(f"imported {len(F)} triangles, {len(V)} vertices, {len(src['sources'])} material(s)")
    if len(F) > MAX_SOURCE_FACES:
        raise ValueError(f"{len(F)} triangles: more than {MAX_SOURCE_FACES}; export at a lower detail (or decimate in Blender first)")
    # a file with broken coordinates keeps only its finite triangles
    finite = np.isfinite(V).all(axis=1)[F].all(axis=1)
    if not finite.all():
        warn(f"{int((~finite).sum())} triangles with non-finite coordinates dropped")
    diag = float(np.linalg.norm(V[np.isfinite(V).all(axis=1)].max(0) - V[np.isfinite(V).all(axis=1)].min(0))) if finite.any() else 0.0
    if finite.sum() < 100 or not diag > 0:
        raise ValueError("the input has fewer than 100 usable triangles")
    V = np.where(np.isfinite(V), V, 0.0)
    V, F, ok = weld(V, F, diag * 1e-6)
    ok &= finite
    F = F[ok]
    face_src = src["face_src"][ok]
    cuv = src["corner_uv"][ok] if src["corner_uv"] is not None else None
    ccol = src["corner_col"][ok] if src["corner_col"] is not None else None
    lin, kind = bl.sample_face_colors(src["sources"], F, face_src, cuv, ccol)
    report["colourSource"] = {"texture": int((kind == 0).sum()), "vertexColour": int((kind == 1).sum()), "materialColour": int((kind == 2).sum())}
    if (kind == 2).all() and len(src["sources"]) <= 1:
        warn("the input has no texture, no vertex colours and one flat material: every face gets the same material (use --colors or a textured export)")
    face_lab = linear_to_oklab(lin)
    refs = material_refs(plan)
    dist0 = nearest_distances(face_lab, refs)
    mat0 = dist0.argmin(axis=1)

    # ---------------------------------------------------------------- working resolution
    single = plan["kind"] in ("weapon", "prop") or len([n for n in plan["nodes"] if n["mesh"]]) == 1
    sampler = bl.SourceSampler(V, F, face_src, cuv, ccol, src["sources"])
    work = int(max(1.5 * plan["triangles"]["target"], 60000))
    if len(F) > work:
        V1, F1, _ = bl.decimate(V, F, {}, work, keep=border_vertices({"V": V, "F": F, "mat": mat0, "cap": np.zeros(len(F), bool)}))
        fid = bl.face_under(V, F, V1, F1)
        V, F = V1, F1
        face_lab, mat0, dist0 = face_lab[fid], mat0[fid], dist0[fid]
        log(f"working mesh: {len(F)} triangles")
    report["workFaces"] = int(len(F))

    # ---------------------------------------------------------------- orientation, scale, placement
    # colour cues: a face "is" every material its colour matches about as well as its best one (materials
    # that share a colour, like the hero's lining and hair tip, are told apart later by where they are)
    match0 = dist0 <= dist0.min(axis=1, keepdims=True) + MATCH_MARGIN
    front = plan.get("front")
    face_front = match0[:, mat_index[front]] if front in mat_index else None
    if rules["orient"] == "reference":
        if not plan.get("reference") or not os.path.exists(plan["reference"]):
            raise SystemExit(f"no approved v1 model to register onto ({plan.get('reference')})")
        ref = glbio.read_contract(plan["reference"])
        keep = np.ones(len(ref["F"]), bool)
        if opts["node"]:
            keep = _subtree_faces(ref, plan, opts["node"])
        A, t, notes = orient.reference(V, F, ref["V"], ref["F"][keep], opts, rng, log)
        if notes["registrationError"] > 0.06:
            warn(f"the input matches the approved shape poorly ({notes['registrationError'] * 100:.1f}% of its size): check the preview; --up / --facing fix a wrong axis")
    else:
        A, t, notes = orient.upright(V, F, face_front, rules["fit"], plan["bounds"], opts, rng, log)
        if "none" in notes.get("facing", ""):
            warn("could not tell the front from the back (no eye / target colour, no toes): pass --facing if the preview faces backwards")
    V = V @ A.T + t
    report["orientation"] = notes
    log(f"oriented: {json.dumps(notes)}; bounds y {V[:, 1].min():.3f}..{V[:, 1].max():.3f}")

    # ---------------------------------------------------------------- labels
    mesh_nodes = [n["name"] for n in plan["nodes"] if n["mesh"]]
    if single:
        target_node = opts["node"] or mesh_nodes[0]
        labels = [target_node]
        lab = np.zeros(len(F), np.int64)
        unpose = {}
        report["pose"] = {}
    else:
        labels = [n for n in mesh_nodes if n in rules["regions"]]
        li = {n: i for i, n in enumerate(labels)}
        N = adjacency(F)
        samples, _ = sample_surface(V, F, 40000, rng)
        regions = {n: [dict(p) for p in rules["regions"][n]] for n in labels}
        link_tf = {}  # node -> (R, pivot_rest, pivot_posed)
        report["pose"] = {}
        chain_links = {}
        for ch in rules["chains"]:
            res = pose.measure_chain(samples, ch, pose.pose_ranges(ch, opts["pose"]), log)
            chain_links[ch["name"]] = res
            report["pose"][ch["name"]] = [{"node": r["node"], "angle": round(r["angle"], 2), "out": round(r["out"], 2), "forward": round(r["forward"], 2)} for r in res]
            for r, link in zip(res, ch["links"]):
                for node in [link["node"]] + link["carry"]:
                    link_tf[node] = (r["R"], r["pivot"], r["pivotPosed"])
        for node, (R, pr, pp) in link_tf.items():
            regions[node] = [segment.transform_prim(p, R, pr, pp) for p in regions[node]]
        _, area = tri_normals(V, F)
        shells = face_components(N)
        lab, D, locked = segment.label_faces(V, F, N, mat0, match0, labels, regions, rules, mat_index, shells, log=log)
        C = V[F].mean(axis=1)

        def cut_at(labels_set, a, b, point, normal, mask):
            return segment.apply_cut(lab, C, li, labels_set, a, b, np.asarray(point, float), np.asarray(normal, float), mask, shells, area, locked=locked)

        moved = 0
        for cut in rules["cuts"]:
            moved += cut_at(cut["labels"], cut["a"], cut["b"], cut["point"], cut["normal"], segment.region_mask(cut["region"], C))
        for ch in rules["chains"]:
            res = chain_links[ch["name"]]
            rot = lambda i: res[i]["R"] if i >= 0 else np.eye(3)

            def tf(i, p):
                if i < 0:
                    return np.asarray(p, float)
                return (np.asarray(p, float) - res[i]["pivot"]) @ res[i]["R"].T + res[i]["pivotPosed"]

            root = ch["root"]
            if root["kind"] == "lateral":
                pivot = res[0]["pivot"]
                mask = (C[:, 1] >= root["y"][0]) & (C[:, 1] <= root["y"][1]) & (np.linalg.norm(C - pivot, axis=1) < 0.35)
                moved += cut_at([root["a"], root["b"]], root["a"], root["b"], [root["x"], 0, 0], [ch["side"], 0.0, 0], mask)
            else:
                p = tf(0, root["point"])
                n = np.asarray(root["normal"]) + rot(0) @ np.asarray(root["normal"])
                mask = np.linalg.norm(C - p, axis=1) < root["radius"]
                moved += cut_at(root["labels"], root["a"], root["b"], p, n / np.linalg.norm(n), mask)
            for j in ch["joints"]:
                p = tf(j["linkB"], j["point"])
                n = rot(j["linkA"]) @ np.asarray(j["normal"]) + rot(j["linkB"]) @ np.asarray(j["normal"])
                n = n / np.linalg.norm(n)
                mask = np.linalg.norm(C - p, axis=1) < j["radius"]
                if j.get("tube"):
                    # only inside the limb's tube (a fist wider than the cuff keeps its corners)
                    rel = C - p
                    mask &= np.linalg.norm(rel - (rel @ n)[:, None] * n[None, :], axis=1) < j["tube"]
                moved += cut_at(j["labels"], j["a"], j["b"], p, n, mask)
        keep = {li[mn["node"]] for mn in rules["materialNodes"]}
        # slivers the cuts left (a larger piece is where a cut put it)
        lab = segment.merge_islands(lab, N, area, keep, D, small=0.02)
        log(f"labelled {len(labels)} parts ({moved} faces moved by the joint cuts)")
        # each posed limb once more, now on its own faces only
        for ch in rules["chains"]:
            pts = {l["node"]: C[np.isin(lab, [li[n] for n in [l["node"]] + l["carry"] if n in li])] for l in ch["links"]}
            res = pose.refine_chain(ch, chain_links[ch["name"]], pts, log)
            for r, link, entry in zip(res, ch["links"], report["pose"][ch["name"]]):
                entry["angle"] = round(math.degrees(math.acos(max(-1.0, min(1.0, (np.trace(r["R"]) - 1) / 2)))), 2)
                for node in [link["node"]] + link["carry"]:
                    link_tf[node] = (r["R"], r["pivot"], r["pivotPosed"])
        if opts["debug"]:
            np.savez_compressed(os.path.join(plan["workDir"], "labels.npz"), C=C, lab=lab, mat0=mat0, D=D, labels=np.array(labels), names=np.array(names))
        # a link moves back if it turned OR if its pivot moved with its parent (a shin hanging straight down
        # under a raised thigh keeps its rotation but not its place)
        unpose = {li[n]: tf for n, tf in link_tf.items() if n in li and not (np.allclose(tf[0], np.eye(3)) and np.allclose(tf[1], tf[2]))}

    # ---------------------------------------------------------------- final materials (rest-pose positions)
    C = V[F].mean(axis=1)
    C_rest = C.copy()
    for L, (R, pr, pp) in unpose.items():
        s = lab == L
        C_rest[s] = (C[s] - pp) @ R + pr
    face_mat = assign_materials(dist0, lab, labels, plan, C_rest, face_lab)

    # ---------------------------------------------------------------- pieces and caps
    domes = {}
    for cut in rules["cuts"]:
        domes[(cut["a"], cut["b"])] = domes[(cut["b"], cut["a"])] = cut["dome"]
    for ch in rules.get("chains", []):
        r = ch["root"]
        domes[(r["a"], r["b"])] = domes[(r["b"], r["a"])] = r["dome"]
        for j in ch["joints"]:
            domes[(j["a"], j["b"])] = domes[(j["b"], j["a"])] = j["dome"]
    inset = {n for n, how in rules.get("caps", {}).items() if how == "inset"}
    parts = segment.split_and_cap(V, F, lab, labels, face_mat, lambda a, b: domes.get((a, b), 0.5), inset, log, unpose=unpose, rings=1)
    caps = sum(p["loops"] for p in parts.values())
    log(f"split into {len(parts)} pieces, {caps} cut openings capped")
    if opts["debug"]:
        write_parts(plan, labels, parts, os.path.join(plan["workDir"], "undecimated.glb"), os.path.join(plan["workDir"], "undecimated.caps.json"))
        # how every output point maps back into the input file: rest -> posed (per node) -> input (A, t)
        with open(os.path.join(plan["workDir"], "transforms.json"), "w", encoding="utf8") as fh:
            json.dump({"A": A.tolist(), "t": list(map(float, t)),
                       "unpose": {labels[L]: {"R": R.tolist(), "pivotRest": list(map(float, pr)), "pivotPosed": list(map(float, pp))} for L, (R, pr, pp) in unpose.items()}}, fh)

    # ---------------------------------------------------------------- budget
    tri = {"min": plan["triangles"]["min"], "max": plan["triangles"]["max"], "target": plan["triangles"]["target"]}
    total = sum(len(p["F"]) for p in parts.values())
    if total < tri["min"]:
        while total < tri["min"]:
            for p in parts.values():
                p["V"], p["F"], parent = subdivide_midpoint(p["V"], p["F"])
                p["mat"], p["cap"] = p["mat"][parent], p["cap"][parent]
            total = sum(len(p["F"]) for p in parts.values())
        warn(f"the source has fewer triangles than the quality floor: split every triangle to reach {total} (no new detail)")
    if total > tri["target"]:
        for p in parts.values():
            want = max(24, int(round(len(p["F"]) * tri["target"] / total)))
            if len(p["F"]) > want:
                V2, F2, _ = bl.decimate(p["V"], p["F"], {}, want, keep=border_vertices(p))
                under = bl.face_under(p["V"], p["F"], V2, F2)
                p["V"], p["F"], p["mat"], p["cap"] = V2, F2, p["mat"][under], p["cap"][under]
    total = sum(len(p["F"]) for p in parts.values())
    log(f"{total} triangles (target {tri['target']}, budget {tri['min']}..{tri['max']})")
    resample_parts(parts, labels, plan, sampler, A, t, unpose, refs)
    log("materials read from the source colours per final triangle")
    fit_size_box(parts, plan["bounds"], warn)

    # ---------------------------------------------------------------- write
    kept = _keep_other_roots(plan, opts["node"], log) if opts["node"] and plan.get("existing") and os.path.exists(plan["existing"]) else {}
    per_node, per_mat, size = write_parts(plan, labels, parts, plan["output"], os.path.join(plan["workDir"], "caps.json") if opts["debug"] else None, kept)
    report.update({"triangles": int(sum(per_node.values())), "perNode": per_node, "perMaterial": per_mat, "caps": caps, "bytes": size,
                   "seconds": round(time.time() - T0, 1)})
    with open(plan["report"], "w", encoding="utf8") as fh:
        json.dump(report, fh, indent=2)
    log(f"wrote {plan['output']} ({size / 1024:.0f} KiB)")


def border_vertices(p, most=0.25, speck=0.002):
    """Vertices on a border between two colour regions of a piece: the decimation collapses them last, so a
    thin band (the scythe's brass rings, a strap) keeps its edges and long triangles do not run from one
    colour into the next. Regions under `speck` of the piece's area (texture noise, the blended strip that
    vertex colours leave along a border) do not count. None when borders are over `most` of the vertices:
    the decimation then runs free."""
    F, mat = p["F"], p["mat"].astype(np.int64)
    _, area = tri_normals(p["V"], F)
    comp = face_components(adjacency(F), same=mat)
    carea = np.bincount(comp, weights=area)
    real = carea[comp] >= speck * max(area.sum(), 1e-20)
    nv = len(p["V"])
    big, small = np.iinfo(np.int64).max, np.iinfo(np.int64).min
    lo, hi = np.full(nv, big), np.full(nv, small)
    for k in range(3):
        np.minimum.at(lo, F[real, k], mat[real])
        np.maximum.at(hi, F[real, k], mat[real])
    keep = (lo != hi) & (lo != big)
    return keep if keep.mean() <= most else None


def fit_size_box(parts, bounds, warn, most=0.01):
    """A model that pokes out of the contract's size box by at most `most` (a weapon whose v1 file sits right
    on the limit, a decimated bulge) is scaled down about the origin (the grip; the ground point between the
    feet) to fit. More than that only warns: a bigger scale would pull the parts off their joints."""
    V = np.concatenate([p["V"] for p in parts.values()])
    lo, hi = V.min(axis=0), V.max(axis=0)
    need = [1.0]
    if max(-lo[0], hi[0]) > bounds["halfWidthX"]:
        need.append(bounds["halfWidthX"] / max(-lo[0], hi[0]))
    if max(-lo[2], hi[2]) > bounds["halfDepthZ"]:
        need.append(bounds["halfDepthZ"] / max(-lo[2], hi[2]))
    if hi[1] > bounds["maxY"][1] > 0:
        need.append(bounds["maxY"][1] / hi[1])
    if lo[1] < bounds["minY"][0] < 0:
        need.append(bounds["minY"][0] / lo[1])
    s = min(need)
    if s >= 1.0:
        return
    if s < 1 - most:
        warn(f"the model is {(1 / s - 1) * 100:.1f}% larger than the contract's size box (x {lo[0]:.3f}..{hi[0]:.3f}, y {lo[1]:.3f}..{hi[1]:.3f}, z {lo[2]:.3f}..{hi[2]:.3f}): check the orientation and the preview")
        return
    s *= 0.9995
    for p in parts.values():
        p["V"] = p["V"] * s
    log(f"scaled x{s:.4f} to fit the contract's size box")


def write_parts(plan, labels, parts, path, caps_path=None, kept=None):
    """Writes the pieces as a contract file: vertices relative to their joint node, one primitive per
    material, smooth vertex normals welded across the piece. caps_path: also the per-primitive cap masks."""
    names = [m["name"] for m in plan["materials"]]
    world = {n["name"]: np.asarray(n["world"], float) for n in plan["nodes"]}
    out_parts, sidecar = {}, {}
    per_node, per_mat = {}, {n: 0 for n in names}
    for L, p in parts.items():
        node = labels[L]
        Vp, Fp = p["V"], p["F"]
        _, area = tri_normals(Vp, Fp)
        good = area > 1e-12
        Fp, mat, cap = Fp[good], p["mat"][good], p["cap"][good]
        Nv = vertex_normals(Vp, Fp)
        prims, caps_mask = [], []
        for mi in np.unique(mat):
            fsel = mat == mi
            Fm = Fp[fsel]
            used = np.unique(Fm)
            remap = -np.ones(len(Vp), np.int64)
            remap[used] = np.arange(len(used))
            prims.append((int(mi), Vp[used] - world[node], Nv[used], remap[Fm]))
            caps_mask.append("".join("1" if c else "0" for c in cap[fsel]))
            per_mat[names[mi]] += int(fsel.sum())
        out_parts[node] = prims
        sidecar[node] = caps_mask
        per_node[node] = int(len(Fp))
    for node, prims in (kept or {}).items():
        out_parts.setdefault(node, prims)
        per_node[node] = sum(len(pr[3]) for pr in prims)
    size = glbio.write_contract(path, plan["nodes"], plan["materials"], out_parts)
    if caps_path:
        with open(caps_path, "w", encoding="utf8") as fh:
            json.dump(sidecar, fh)
    return per_node, per_mat, size


def _subtree_faces(ref, plan, root):
    """Faces of a contract file that hang under one root node (the part a --node conversion replaces)."""
    ok_nodes = [i for i, n in enumerate(ref["node_names"]) if _is_under(plan, n, root)]
    return np.isin(ref["face_node"], ok_nodes)


def _keep_other_roots(plan, root, log):
    """The parts of the other root nodes (scabbard, the other gauntlet) from the current output file."""
    try:
        cur = glbio.read_contract(plan["existing"])
    except Exception as e:  # noqa: BLE001 - a broken old file just means nothing to keep
        log(f"could not read the current {plan['existing']} to keep the other parts: {e}")
        return {}
    names = [m["name"] for m in plan["materials"]]
    world = {n["name"]: np.asarray(n["world"], float) for n in plan["nodes"]}
    out = {}
    for i, node in enumerate(cur["node_names"]):
        if node not in world or _is_under(plan, node, root):
            continue
        fs = cur["face_node"] == i
        if not fs.any():
            continue
        prims = []
        Fn = cur["F"][fs]
        Nv = vertex_normals(cur["V"], Fn)
        for mi in np.unique(cur["face_mat"][fs]):
            mname = cur["mat_names"][mi]
            if mname not in names:
                continue
            Fm = Fn[cur["face_mat"][fs] == mi]
            used = np.unique(Fm)
            remap = -np.ones(len(cur["V"]), np.int64)
            remap[used] = np.arange(len(used))
            prims.append((names.index(mname), cur["V"][used] - world[node], Nv[used], remap[Fm]))
        out[node] = prims
        log(f"kept {node} from the current file ({int(fs.sum())} triangles)")
    return out


def _is_under(plan, name, root):
    parent = {n["name"]: n["parent"] for n in plan["nodes"]}
    while name is not None:
        if name == root:
            return True
        name = parent.get(name)
    return False


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001 - report every failure as one line for the Node wrapper
        import traceback
        traceback.print_exc()
        print(f"[convert] FAILED: {e}", flush=True)
        sys.exit(3)
    sys.exit(0)
