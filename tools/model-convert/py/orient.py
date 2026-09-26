"""Orientation, scale and placement of a converted model (glTF axes: +Y up, facing +Z, right at -X).

upright(): characters and props. The file's +Y is up (or --up); the yaw comes from --facing or, on auto, from
the line through the two feet (standing figures) refined by the mirror-symmetry plane (a bilateral figure is
its own mirror image across the plane that holds the up and front axes), and front vs back from the contract's
FRONT material (eyes, target) or, failing that, from the toes.
Scale: sole to eye height when the FRONT material is found on the head, else sole to top.
reference(): weapons. Registered onto the approved v1 model (same contract frame): the 24 axis-aligned
candidates between the two principal-axis frames are scored by chamfer distance, the best refined by ICP
(similarity: rotation, uniform scale, translation).
"""
import math

import numpy as np
from mathutils.kdtree import KDTree

from meshops import sample_surface, tri_normals

AXES = {"+x": (0, 1.0), "-x": (0, -1.0), "+y": (1, 1.0), "-y": (1, -1.0), "+z": (2, 1.0), "-z": (2, -1.0)}


def axis_vec(name):
    i, s = AXES[name]
    v = np.zeros(3)
    v[i] = s
    return v


def rotation_to(frm, to):
    """Shortest-arc rotation matrix taking unit vector frm to unit vector to."""
    frm = frm / np.linalg.norm(frm)
    to = to / np.linalg.norm(to)
    v = np.cross(frm, to)
    c = float(np.dot(frm, to))
    if c < -0.999999:
        # opposite: rotate 180 degrees about any perpendicular axis
        p = np.cross(frm, [1, 0, 0])
        if np.linalg.norm(p) < 1e-6:
            p = np.cross(frm, [0, 0, 1])
        p /= np.linalg.norm(p)
        return 2 * np.outer(p, p) - np.eye(3)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k * (1 / (1 + c))


def rot_y(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def _kdtree(points):
    tree = KDTree(len(points))
    for i, p in enumerate(points):
        tree.insert(p, i)
    tree.balance()
    return tree


def _nn(tree, pts):
    """Nearest-point distances and positions for each query point."""
    d = np.empty(len(pts))
    q = np.empty((len(pts), 3))
    for i, p in enumerate(pts):
        co, _, dist = tree.find(p)
        d[i] = dist
        q[i] = co
    return d, q


def _mirror_score(P, tree, n, c, trim=0.7):
    Pm = P - 2 * ((P - c) @ n)[:, None] * n[None, :]
    d, _ = _nn(tree, Pm)
    d.sort()
    return float(d[: max(1, int(len(d) * trim))].mean())


def feet_axis(Q, h, log):
    """Left-right direction (degrees of the XZ normal) from two feet: the sole band split into two groups
    with a gap between them. None when there are no two separate feet (floating, one post, a round base)."""
    y0 = Q[:, 1].min()
    band = Q[Q[:, 1] < y0 + 0.05 * h][:, [0, 2]]
    if len(band) < 40:
        return None
    # 2-means from the two points farthest apart
    a = band[np.argmax(np.linalg.norm(band - band.mean(0), axis=1))]
    b = band[np.argmax(np.linalg.norm(band - a, axis=1))]
    for _ in range(20):
        side = np.linalg.norm(band - a, axis=1) < np.linalg.norm(band - b, axis=1)
        if side.all() or (~side).all():
            return None
        a2, b2 = band[side].mean(0), band[~side].mean(0)
        if np.allclose(a2, a) and np.allclose(b2, b):
            break
        a, b = a2, b2
    if min(side.mean(), 1 - side.mean()) < 0.25:
        return None
    # a real gap between the two groups (two feet), not two halves of one disc
    A, B = band[side], band[~side]
    axis = (b - a) / max(np.linalg.norm(b - a), 1e-12)
    gap = (B @ axis).min() - (A @ axis).max()
    if gap < 0.015 * h:
        return None
    log(f"two feet {np.linalg.norm(b - a) / h * 100:.0f}% of the height apart: left-right axis from them")
    return math.degrees(math.atan2(axis[1], axis[0])) % 180


def symmetry_plane(V, F, rng, log):
    """Best vertical mirror plane: (unit normal in XZ, a point on it, score relative to the height). Standing
    figures: searched near the axis through the two feet (a long asymmetric weapon arm or a shield can make
    the front-back plane look nearly as symmetric); others: over every direction."""
    P, _ = sample_surface(V, F, 2500, rng)
    Q, _ = sample_surface(V, F, 20000, rng)
    tree = _kdtree(Q)
    c = np.median(P, axis=0)
    c[1] = 0
    h = float(V[:, 1].max() - V[:, 1].min())
    normal = lambda t: np.array([math.cos(math.radians(t)), 0.0, math.sin(math.radians(t))])
    feet = feet_axis(Q, h, log)
    angles = np.arange(feet - 20, feet + 20.1, 2.0) if feet is not None else np.arange(0, 180, 4.0)
    coarse = [(t, _mirror_score(P, tree, normal(t), c)) for t in angles]
    best_t = min(coarse, key=lambda x: x[1])[0]
    for step, span in ((1.0, 4.0), (0.25, 1.0)):
        cand = [(t, _mirror_score(P, tree, normal(t), c)) for t in np.arange(best_t - span, best_t + span + 1e-9, step)]
        best_t = min(cand, key=lambda x: x[1])[0]
        # slide the plane along its normal toward where the mirrored points land (asymmetric props move the median)
        n = normal(best_t)
        for _ in range(3):
            Pm = P - 2 * ((P - c) @ n)[:, None] * n[None, :]
            d, q = _nn(tree, Pm)
            keep = d <= np.quantile(d, 0.7)
            c = c + n * float(np.median(((q - Pm) @ n)[keep])) / 2
    score = _mirror_score(P, tree, normal(best_t), c)
    log(f"symmetry plane at {best_t:.2f} deg, mean mirror error {score / h * 100:.2f}% of the height")
    return normal(best_t), c, score / h


def upright(V, F, face_front, fit, bounds, options, rng, log):
    """Rotation (3x3), scale, translation taking the source into the contract frame, plus notes."""
    notes = {}
    R = np.eye(3)
    if options["up"] != "auto":
        R = rotation_to(axis_vec(options["up"]), np.array([0, 1.0, 0]))
        notes["up"] = options["up"]
    W = V @ R.T
    if options["facing"] != "auto":
        f = R @ axis_vec(options["facing"])
        if abs(f[1]) > 0.5:
            raise ValueError(f"--facing {options['facing']} is the up axis")
        yaw = rotation_to(f, np.array([0, 0, 1.0]))
        R = yaw @ R
        notes["facing"] = options["facing"] + " (given)"
    else:
        n, _, err = symmetry_plane(W, F, rng, log)
        notes["symmetryError"] = round(err, 4)
        front0 = np.cross(n, [0, 1.0, 0])  # one of the two front candidates, in the XZ plane
        front0 /= np.linalg.norm(front0)
        sign, cue = _front_sign(W, F, face_front, front0, log)
        if sign == 0:
            # undecided: keep the candidate nearer the file's own +Z and say so
            sign = 1 if front0[2] >= 0 else -1
            cue = "none (kept the file's +Z side: pass --facing if the model faces backwards)"
        front = front0 * sign
        yaw = rotation_to(front, np.array([0, 0, 1.0]))
        R = yaw @ R
        notes["facing"] = f"auto ({cue})"
        notes["yawDeg"] = round(math.degrees(math.atan2(front[0], front[2])), 2)
    W = V @ R.T
    ymin, ymax = float(W[:, 1].min()), float(W[:, 1].max())
    scale = (fit["topY"] - fit["soleY"]) / max(ymax - ymin, 1e-9)
    notes["scaleFrom"] = "height"
    if fit.get("eyeY") is not None and face_front is not None:
        expected = (fit["eyeY"] - fit["soleY"]) / (fit["topY"] - fit["soleY"])
        eye = _eye_height(W, F, face_front, ymin, ymax, expected, log)
        if eye is not None:
            scale = (fit["eyeY"] - fit["soleY"]) / max(eye - ymin, 1e-9)
            notes["scaleFrom"] = "eye height"
    # the contract's size box wins over the eyes: horns or hair that would poke out of it shrink the model
    lo_top, hi_top = bounds["maxY"][0] + 0.005, bounds["maxY"][1] - 0.005
    top = fit["soleY"] + scale * (ymax - ymin)
    if top > hi_top or top < lo_top:
        clamped = (min(max(top, lo_top), hi_top) - fit["soleY"]) / max(ymax - ymin, 1e-9)
        log(f"scale x{scale:.4f} would put the top at y {top:.3f}, outside {bounds['maxY']}: using x{clamped:.4f}")
        scale = clamped
        notes["scaleFrom"] += " (clamped to the size box)"
    W = (W - [0, ymin, 0]) * scale + [0, fit["soleY"], 0]
    lo, hi = fit["centre"]["y"]
    band = W[(W[:, 1] >= lo) & (W[:, 1] <= hi)]
    if len(band) < 10:
        band = W
    cx = (band[:, 0].min() + band[:, 0].max()) / 2
    cz = (band[:, 2].min() + band[:, 2].max()) / 2
    t = np.array([fit["centre"]["x"] - cx, 0, fit["centre"]["z"] - cz])
    # full transform: W = (R V - [0, ymin, 0]) * scale + [0, soleY, 0] + t
    T = t + np.array([0, fit["soleY"], 0]) - scale * np.array([0, ymin, 0])
    notes["scale"] = round(scale, 5)
    return scale * R, T, notes


def _front_sign(W, F, face_front, front0, log):
    h = W[:, 1].max() - W[:, 1].min()
    cen = W.mean(axis=0)
    C = W[F].mean(axis=1)
    if face_front is not None and face_front.sum() >= 5:
        _, area = tri_normals(W, F)
        top = C[:, 1] > W[:, 1].min() + 0.5 * h
        sel = face_front & top
        if sel.sum() < 5:
            sel = face_front
        d = ((C[sel] - cen) @ front0)
        m = float(np.average(d, weights=area[sel]))
        if abs(m) > 0.01 * h:
            log(f"front from the eye / target colour ({int(sel.sum())} faces, {m / h * 100:+.1f}% of the height)")
            return (1 if m > 0 else -1), "eye / target colour"
    # toes point forward: the foot band reaches further forward than the ankle band
    y0 = W[:, 1].min()
    foot = W[W[:, 1] < y0 + 0.04 * h] @ front0
    ankle = W[(W[:, 1] > y0 + 0.08 * h) & (W[:, 1] < y0 + 0.16 * h)] @ front0
    if len(foot) > 20 and len(ankle) > 20:
        d = (foot.max() + foot.min()) / 2 - (ankle.max() + ankle.min()) / 2
        if abs(d) > 0.01 * h:
            log(f"front from the toes ({d / h * 100:+.1f}% of the height)")
            return (1 if d > 0 else -1), "toes"
    return 0, None


def _eye_height(W, F, face_front, ymin, ymax, expected, log=print):
    """Height of the eyes (the target): the densest height band of FRONT-material faces on the front half,
    within 12% of the height around where the rules expect them (other parts may share the colour)."""
    C = W[F].mean(axis=1)
    h = ymax - ymin
    lo, hi = ymin + (expected - 0.12) * h, ymin + (expected + 0.12) * h
    band = (C[:, 1] > lo) & (C[:, 1] < hi)
    front = C[:, 2] > np.median(C[band, 2]) if band.any() else np.zeros(len(C), bool)
    ys = C[face_front & band & front, 1]
    if len(ys) < 8:
        log(f"eye height: only {len(ys)} eye / target faces near the expected height, scaling by the height")
        return None
    step = 0.01 * h
    hist, edges = np.histogram(ys, bins=max(1, int(np.ceil((hi - lo) / step))), range=(lo, hi))
    k = int(hist.argmax())
    peak = (edges[k] + edges[k + 1]) / 2
    near = ys[np.abs(ys - peak) < 0.025 * h]
    if len(near) < 8:
        log(f"eye height: no clear band of eye / target faces ({len(near)}), scaling by the height")
        return None
    return float(np.median(near))


def _pca(P):
    c = P.mean(axis=0)
    w, E = np.linalg.eigh(np.cov((P - c).T))
    return c, E[:, ::-1]  # columns: major -> minor


def _umeyama(src, dst):
    """Similarity (s, R, t) minimising |s R src + t - dst|^2."""
    ms, md = src.mean(0), dst.mean(0)
    a, b = src - ms, dst - md
    U, S, Vt = np.linalg.svd(b.T @ a / len(src))
    D = np.eye(3)
    if np.linalg.det(U @ Vt) < 0:
        D[2, 2] = -1
    R = U @ D @ Vt
    var = (a * a).sum() / len(src)
    s = float(np.trace(np.diag(S) @ D) / var)
    return s, R, md - s * R @ ms


def reference(V, F, refV, refF, options, rng, log):
    """Similarity transform (s*R as a 3x3, t) registering the source onto the reference model."""
    P, _ = sample_surface(V, F, 2500, rng)
    Q, _ = sample_surface(refV, refF, 2500, rng)
    tq = _kdtree(Q)
    cp, Ep = _pca(P)
    cq, Eq = _pca(Q)
    sp = math.sqrt(((P - cp) ** 2).sum(1).mean())
    sq = math.sqrt(((Q - cq) ** 2).sum(1).mean())
    starts = []
    if options["up"] != "auto" or options["facing"] != "auto":
        up = axis_vec(options["up"]) if options["up"] != "auto" else np.array([0, 1.0, 0])
        R = rotation_to(up, np.array([0, 1.0, 0]))
        if options["facing"] != "auto":
            f = R @ axis_vec(options["facing"])
            f[1] = 0
            R = rotation_to(f / np.linalg.norm(f), np.array([0, 0, 1.0])) @ R
        starts.append(R)
    else:
        import itertools
        for perm in itertools.permutations(range(3)):
            for signs in itertools.product((1, -1), repeat=3):
                M = np.zeros((3, 3))
                for k in range(3):
                    M[:, k] = Eq[:, k] * signs[k]
                R = M @ Ep[:, list(perm)].T
                if np.linalg.det(R) > 0:
                    starts.append(R)

    def chamfer(s, R, t, sample=800):
        X = (P[:sample] @ R.T) * s + t
        d, _ = _nn(tq, X)
        return float(d.mean())

    scored = []
    for R in starts:
        s = sq / sp
        t = cq - s * R @ cp
        scored.append((chamfer(s, R, t), s, R, t))
    scored.sort(key=lambda x: x[0])
    tp = _kdtree(P)
    best = None
    for _, s, R, t in scored[:4]:
        for _ in range(40):
            X = (P @ R.T) * s + t
            _, q1 = _nn(tq, X)  # source -> reference
            # reference -> source (keeps a partial match from shrinking into one end)
            Y = ((Q - t) @ R) / s
            _, q2 = _nn(tp, Y)
            src = np.concatenate([P, q2])
            dst = np.concatenate([q1, Q])
            s2, R2, t2 = _umeyama(src, dst)
            done = abs(s2 - s) < 1e-6 and np.abs(R2 - R).max() < 1e-6 and np.abs(t2 - t).max() < 1e-6
            s, R, t = s2, R2, t2
            if done:
                break
        err = chamfer(s, R, t, sample=len(P))
        if best is None or err < best[0]:
            best = (err, s, R, t)
    err, s, R, t = best
    size = float(np.linalg.norm(refV.max(0) - refV.min(0)))
    log(f"registered onto the approved model: mean distance {err * 1000:.1f} mm ({err / size * 100:.2f}% of its size), scale x{s:.4f}")
    return s * R, t, {"registrationError": round(err / size, 5), "scale": round(s, 5), "facing": "registered on the v1 model"}
