"""Cutting a one-piece mesh into the contract's rigid parts.

label_faces(): every face gets the joint node whose region it belongs to. Data cost = normalised distance to the
node's primitives (capsules, ellipsoids, boxes, a ring; 1 = on the nominal surface) plus a penalty when the
face looks back at the primitive's axis (the inner side of a neighbouring part), minus material biases; the
material nodes (eyes, halo) are hard. A Markov random field smooths the labels (ICM): cutting an edge costs its
length, less along material borders and concave creases, so boundaries follow natural seams. Small islands
are merged into their surroundings.
apply_cuts(): planar joint cuts (neck, waist, elbows, knees...) replace the smoothed boundary near each joint.
split_and_cap(): one mesh per node; every opening a cut left is closed with a dome that bulges into the
neighbouring part (vinyl-toy joint: the caps overlap so a rotated joint shows no gap).
"""
import math

import numpy as np

from meshops import adjacency, boundary_loops, compact, dome_cap, edge_lengths, face_components, tri_normals


# ------------------------------------------------------------------ primitives

def _frame(t):
    a = np.array([1.0, 0, 0]) if abs(t[0]) < 0.9 else np.array([0, 0, 1.0])
    u = a - t * np.dot(a, t)
    u /= np.linalg.norm(u)
    return u, np.cross(t, u)


def transform_prim(p, R, pivot_rest, pivot_posed):
    """A primitive moved rigidly with a limb (rest -> posed)."""
    q = dict(p)
    mv = lambda x: (np.asarray(x, float) - pivot_rest) @ R.T + pivot_posed
    if p["kind"] == "seg":
        q["pts"] = [mv(x) for x in p["pts"]]
    elif p["kind"] == "ell":
        q["c"] = mv(p["c"])
        q["rot"] = R @ np.asarray(p.get("rot", np.eye(3)))
    elif p["kind"] == "ring":
        q["c"] = mv(p["c"])
    return q


def prim_distance(p, C, Nf):
    """Normalised distance (m,) of face centroids to a primitive and the alignment of the face normals with
    the direction away from it (1 = the face looks away from the primitive, -1 = it looks back at it)."""
    kind = p["kind"]
    if kind == "seg":
        pts = [np.asarray(x, float) for x in p["pts"]]
        ru, rv = p["r"]
        rend = p["end"]
        best = np.full(len(C), np.inf)
        align = np.ones(len(C))
        for A, B in zip(pts[:-1], pts[1:]):
            d = B - A
            L = float(np.linalg.norm(d))
            if L < 1e-9:
                continue
            t = d / L
            u, v = _frame(t)
            w = C - A
            ax = w @ t
            tc = np.clip(ax, 0, L)
            radial = w - ax[:, None] * t[None, :]
            ex = ax - tc
            nd = np.sqrt((radial @ u / ru) ** 2 + (radial @ v / rv) ** 2 + (ex / rend) ** 2)
            dv = C - (A + tc[:, None] * t[None, :])
            al = (Nf * dv).sum(1) / np.maximum(np.linalg.norm(dv, axis=1), 1e-9)
            better = nd < best
            best[better] = nd[better]
            align[better] = al[better]
        return best, align
    if kind == "ell":
        rot = np.asarray(p.get("rot", np.eye(3)))
        q = (C - np.asarray(p["c"], float)) @ rot / np.asarray(p["r"], float)
        nd = np.linalg.norm(q, axis=1)
        g = (q / np.asarray(p["r"], float)) @ rot.T
        al = (Nf * g).sum(1) / np.maximum(np.linalg.norm(g, axis=1), 1e-12)
        return nd, al
    if kind == "box":
        # a panel's volume (coat tails, the shield): inside scores like being on a nominal surface
        lo, hi = np.asarray(p["min"], float), np.asarray(p["max"], float)
        c, h = (lo + hi) / 2, (hi - lo) / 2
        out = np.maximum(np.abs(C - c) - h, 0)
        return p.get("inside", 0.8) + np.linalg.norm(out, axis=1) / p["pad"], np.ones(len(C))
    if kind == "ring":
        c = np.asarray(p["c"], float)
        rel = C - c
        rho = np.maximum(np.hypot(rel[:, 0], rel[:, 2]), 1e-9)
        q = c + np.stack([rel[:, 0] / rho * p["R"], np.zeros(len(C)), rel[:, 2] / rho * p["R"]], 1)
        dv = C - q
        dist = np.linalg.norm(dv, axis=1)
        return dist / p["r"], (Nf * dv).sum(1) / np.maximum(dist, 1e-9)
    raise ValueError(kind)


def region_mask(g, C):
    if g is None:
        return np.ones(len(C), bool)
    if g["kind"] == "sphere":
        return np.linalg.norm(C - np.asarray(g["c"], float), axis=1) < g["r"]
    if g["kind"] == "cyl":
        r = np.hypot(C[:, 0] - g["c"][0], C[:, 2] - g["c"][1])
        return (r < g["r"]) & (C[:, 1] >= g["y"][0]) & (C[:, 1] <= g["y"][1])
    if g["kind"] == "box":
        return np.all((C >= np.asarray(g["min"])) & (C <= np.asarray(g["max"])), axis=1)
    raise ValueError(g["kind"])


# ------------------------------------------------------------------ labelling

NORMAL_PENALTY = 1.0
ONLY_PENALTY = 2.0


def data_costs(C, Nf, match, labels, regions, rules, mat_index):
    """(m, L) costs of giving each face each label. match (m, M) bool: the face's colour could be that
    material (materials that share a colour, like the hero's lining and hair tip, all match)."""
    def has(mats):
        return match[:, [mat_index[m] for m in mats]].any(axis=1)
    L = len(labels)
    D = np.empty((len(C), L))
    for j, name in enumerate(labels):
        best = np.full(len(C), np.inf)
        for p in regions[name]:
            nd, al = prim_distance(p, C, Nf)
            cost = nd + NORMAL_PENALTY * np.maximum(0, -al)
            if p.get("hollow"):
                # a big enclosing shape (a coat skirt, a hump): what lies deep inside it is something else
                cost = cost + 2 * np.maximum(0, p["hollow"] - nd)
            best = np.minimum(best, cost)
        D[:, j] = best
    li = {n: j for j, n in enumerate(labels)}
    for n, mats in rules.get("only", {}).items():
        D[~has(mats), li[n]] += ONLY_PENALTY
    for b in rules["bias"]:
        sel = has(b["materials"])
        if b["box"] is not None:
            lo, hi = np.asarray(b["box"][0]), np.asarray(b["box"][1])
            sel &= np.all((C >= lo) & (C <= hi), axis=1)
        D[sel, li[b["prefer"]]] -= b["weight"]
    for mn in rules["materialNodes"]:
        j = li[mn["node"]]
        sel = has(mn["materials"]) & region_mask(mn["region"], C)
        if mn.get("minRadius"):
            sel &= np.hypot(C[:, 0], C[:, 2]) >= mn["minRadius"]
        hard = np.full(L, np.inf)
        hard[j] = 0
        D[sel] = hard
        D[~sel, j] = np.inf
    return D


def edge_weights(V, F, N, mat0, lam):
    """Cost of a label change across each edge: its length (relative), less on material borders and creases."""
    el = edge_lengths(V, F)
    w = lam * el / max(float(el.mean()), 1e-12)
    ok = N >= 0
    nb = np.where(ok, N, 0)
    diff = mat0[nb] != mat0[:, None]
    w = np.where(diff, w * 0.3, w)
    fn, _ = tri_normals(V, F)
    C = V[F].mean(axis=1)
    # concave crease: the neighbour's centre lies in front of this face's plane
    front = ((C[nb] - C[:, None, :]) * fn[:, None, :]).sum(2)
    bend = (fn[nb] * fn[:, None, :]).sum(2)
    crease = (front > 0) & (bend < math.cos(math.radians(25)))
    w = np.where(crease, w * 0.5, w)
    return np.where(ok, w, 0.0)


def icm(D, N, W, lab, iters=10):
    L = D.shape[1]
    ar = np.arange(L)[None, :]
    ok = N >= 0
    parity = np.arange(len(lab)) % 2
    for it in range(iters):
        E = D.copy()
        for k in range(3):
            o = ok[:, k]
            E[o] += W[o, k][:, None] * (lab[N[o, k]][:, None] != ar)
        new = E.argmin(1)
        upd = (new != lab) & (parity == it % 2) & np.isfinite(E[np.arange(len(lab)), new])
        lab = lab.copy()
        lab[upd] = new[upd]
        if not upd.any() and it > 1:
            break
    return lab


def merge_islands(lab, N, area, keep_labels, D=None, passes=4, small=0.2):
    """Small pieces of a label (under `small` x its main piece), cut off from the main piece and surrounded by
    other labels, join the neighbour they share the most edges with (unless the piece is a whole separate
    shell, or the label keeps pieces, like the two eyes)."""
    shell = face_components(N)
    for _ in range(passes):
        comp = face_components(N, same=lab)
        ncomp = comp.max() + 1
        carea = np.bincount(comp, weights=area, minlength=ncomp)
        clab = np.zeros(ncomp, np.int64)
        clab[comp] = lab
        # the biggest piece of every label stays
        order = np.argsort(-carea)
        main = {}
        for c in order:
            main.setdefault(int(clab[c]), int(c))
        # a piece that is a whole shell stays (floating hands, halo)
        shell_area = np.bincount(shell, weights=area)
        cshell = np.zeros(ncomp, np.int64)
        cshell[comp] = shell
        changed = False
        f = np.repeat(np.arange(len(lab)), 3)
        g = N.ravel()
        o = g >= 0
        f, g = f[o], g[o]
        cross = lab[f] != lab[g]
        cf, lg = comp[f[cross]], lab[g[cross]]
        for c in range(ncomp):
            L = int(clab[c])
            if main[L] == c or L in keep_labels or carea[c] >= small * carea[main[L]]:
                continue
            if carea[c] >= 0.999 * shell_area[cshell[c]]:
                continue
            nbl = lg[cf == c]
            if len(nbl) == 0:
                continue
            vals, cnt = np.unique(nbl, return_counts=True)
            to = int(vals[cnt.argmax()])
            if D is not None:
                sel = comp == c
                if not np.isfinite(D[sel, to]).all():
                    continue
                # a piece its own data clearly puts where it is (an inner shell, a collar) is not a speckle
                if float((D[sel, to] - D[sel, L]).mean()) > 0.3:
                    continue
            lab[comp == c] = to
            changed = True
        if not changed:
            break
    return lab


def lock_small_shells(lab, D, shells, area, max_share=0.25, agree=0.8):
    """A small closed piece of the mesh (under max_share of the surface: an eye, a pelvis cap, a separate
    hand or shield) whose faces mostly (agree, by area) score best for one part IS that part: all of it goes
    there and the planar cuts leave it whole. Pieces spanning two parts (a sleeve over an elbow) are not
    locked. A one-piece body is far over max_share: untouched."""
    S, L = int(shells.max()) + 1, D.shape[1]
    arg = D.argmin(axis=1)
    w = np.bincount(shells * L + arg, weights=area, minlength=S * L).reshape(S, L)
    sa = np.bincount(shells, weights=area, minlength=S)
    dom = w.argmax(axis=1)
    ok = (sa <= max_share * area.sum()) & (w[np.arange(S), dom] >= agree * sa)
    # a piece with a face that cannot be that part (a hard colour rule) is left to the per-face labels
    blocked = np.bincount(shells, weights=(~np.isfinite(D[np.arange(len(lab)), dom[shells]])).astype(float), minlength=S) > 0
    ok &= ~blocked
    locked = ok[shells]
    lab = lab.copy()
    lab[locked] = dom[shells][locked]
    return lab, locked


def label_faces(V, F, N, mat0, match, labels, regions, rules, mat_index, shells, lam=0.6, log=print):
    C = V[F].mean(axis=1)
    Nf, area = tri_normals(V, F)
    D = data_costs(C, Nf, match, labels, regions, rules, mat_index)
    lab = D.argmin(1)
    W = edge_weights(V, F, N, mat0, lam)
    lab = icm(D, N, W, lab)
    keep = {labels.index(mn["node"]) for mn in rules["materialNodes"]}
    lab = merge_islands(lab, N, area, keep, D)
    lab, locked = lock_small_shells(lab, D, shells, area)
    if locked.any():
        log(f"{int(len(np.unique(shells[locked])))} small separate piece(s) kept whole ({locked.mean() * 100:.1f}% of the faces)")
    return lab, D, locked


def apply_cut(lab, C, li, labels_set, a, b, point, normal, mask, shells=None, area=None, whole=0.8, locked=None):
    """Inside mask, faces labelled in labels_set go to b on the +normal side; faces of b on the other side
    go to a. With shells (the mesh's connected pieces): a piece that lies at least `whole` (by area) on one
    side goes there entirely (an input made of separate pieces, like a sleeve over a forearm, keeps them).
    Locked faces (small pieces kept whole) are left alone."""
    in_set = np.isin(lab, [li[x] for x in labels_set])
    if locked is not None:
        in_set &= ~locked
    sel = mask & in_set
    side = (C - point) @ normal > 0
    if shells is not None and sel.any():
        for s in np.unique(shells[sel]):
            piece = shells == s
            ins = piece & in_set
            tot = area[ins].sum()
            # only pieces made of this cut's own parts (a fused one-surface body spans every part: skipped)
            if tot < 0.95 * area[piece].sum():
                continue
            up = area[ins & side].sum() / max(tot, 1e-20)
            if up >= whole or up <= 1 - whole:
                side[ins] = up >= whole
                sel |= ins
    side = side[sel]
    cur = lab[sel]
    new = cur.copy()
    new[side] = li[b]
    new[(~side) & (cur == li[b])] = li[a]
    lab[sel] = new
    return int((new != cur).sum())


# ------------------------------------------------------------------ parts

def split_and_cap(V, F, lab, labels, face_mat, dome_for, inset, log, unpose=None, rings=2):
    """Splits the mesh into one piece per label and closes the openings left by the cuts.
    dome_for(a, b) -> dome height factor for a's cap facing b. inset: labels that are surface patches.
    unpose: {label index: (R, pivot_rest, pivot_posed)} moves a limb piece back to the rest pose before its
    caps are built. Returns {label: dict(V, F, mat, cap, fsel)} (fsel = source face of every non-cap face)."""
    N = adjacency(F)
    m = len(F)
    ok = N >= 0
    other = np.where(ok, lab[np.where(ok, N, 0)], -1)
    cut = ok & (other != lab[:, None])
    # global edge key -> labels on both sides
    a = F.ravel()
    b = np.roll(F, -1, axis=1).ravel()
    nv = len(V)
    key = np.minimum(a, b).astype(np.int64) * nv + np.maximum(a, b)
    ck = key[cut.ravel()]
    cl = np.repeat(lab, 3)[cut.ravel()]
    co = other.ravel()[cut.ravel()]
    order = np.argsort(ck, kind="stable")
    ck, cl, co = ck[order], cl[order], co[order]
    parts = {}
    fn, _ = tri_normals(V, F)
    for L in np.unique(lab):
        fsel = np.nonzero(lab == L)[0]
        Vp, Fp, vmap = compact(V, F[fsel])
        inv = np.nonzero(vmap >= 0)[0]  # part vertex -> global vertex
        if unpose and int(L) in unpose:
            R, prest, pposed = unpose[int(L)]
            Vp = (Vp - pposed) @ R + prest  # R^T applied to row vectors
        mat = face_mat[fsel].copy()
        cap = np.zeros(len(Fp), bool)
        loops, problems = boundary_loops(Fp)
        new_v, new_f, new_m = [], [], []
        base = len(Vp)
        for loop in loops:
            gl = inv[np.asarray(loop)]
            ga, gb = gl, np.roll(gl, -1)
            k = np.minimum(ga, gb).astype(np.int64) * nv + np.maximum(ga, gb)
            pos = np.searchsorted(ck, k)
            hit = (pos < len(ck)) & (ck[np.minimum(pos, len(ck) - 1)] == k)
            if hit.mean() < 0.5:
                continue  # a hole of the source mesh, not a cut
            nb = []
            for pk, h in zip(pos, hit):
                if not h:
                    continue
                j = pk
                while j < len(ck) and ck[j] == ck[pk]:
                    if cl[j] == L:
                        nb.append(co[j])
                    j += 1
            nbl = int(np.bincount(np.asarray(nb)).argmax()) if nb else -1
            # faces touching the loop give the cap its material and its outward side
            lv = set(loop)
            touch = np.nonzero(np.isin(Fp, list(lv)).any(axis=1))[0]
            cmat = int(np.bincount(mat[touch]).argmax()) if len(touch) else int(np.bincount(mat).argmax())
            P = Vp[loop]
            c = P.mean(0)
            rad = float(np.linalg.norm(P - c, axis=1).mean())
            if labels[L] in inset:
                away = -(fn[fsel] @ unpose[int(L)][0]).mean(0) if unpose and int(L) in unpose else -fn[fsel].mean(0)
                factor = 0.5
            elif nbl >= 0 and labels[nbl] in inset:
                away = c - Vp.mean(0)
                factor = 0.0
            else:
                near = np.linalg.norm(Vp - c, axis=1) < 2.5 * max(rad, 1e-4)
                inner = Vp[near].mean(0) if near.sum() > len(loop) else Vp.mean(0)
                away = c - inner
                factor = dome_for(labels[L], labels[nbl]) if nbl >= 0 else 0.5
            if np.linalg.norm(away) < 1e-9:
                away = np.array([0, 1.0, 0])
            vv, ff, _ = dome_cap(Vp, loop, away / np.linalg.norm(away), factor, rings)
            off = base + sum(len(x) for x in new_v)
            # dome_cap indexes new vertices from len(Vp); shift to after the caps already added
            ff = np.where(ff >= len(Vp), ff + (off - len(Vp)), ff)
            new_v.append(vv)
            new_f.append(ff)
            new_m.append(np.full(len(ff), cmat))
        if new_v:
            Vp = np.concatenate([Vp] + new_v)
            nf = np.concatenate(new_f)
            Fp = np.concatenate([Fp, nf])
            mat = np.concatenate([mat] + new_m)
            cap = np.concatenate([cap, np.ones(len(nf), bool)])
        if problems:
            log(f"  {labels[L]}: {problems} open boundary piece(s) could not be followed (left open)")
        parts[int(L)] = {"V": Vp, "F": Fp, "mat": mat, "cap": cap, "loops": len(new_v), "fsel": fsel}
    return parts
