"""Triangle-mesh utilities on numpy arrays (V: (n,3) float, F: (m,3) int) for the model converter."""
import math

import numpy as np


def tri_normals(V, F):
    """Unit face normals and face areas."""
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    ln = np.linalg.norm(n, axis=1)
    return n / np.maximum(ln, 1e-20)[:, None], ln / 2


def centroids(V, F):
    return V[F].mean(axis=1)


def weld(V, F, tol):
    """Merges vertices closer than about tol (grid rounding). Returns V2, F2 and a mask of the faces that
    stay non-degenerate and unique (apply it to F2 and to every per-face array)."""
    q = np.round(V / tol).astype(np.int64)
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    F2 = inv[F]
    ok = (F2[:, 0] != F2[:, 1]) & (F2[:, 1] != F2[:, 2]) & (F2[:, 0] != F2[:, 2])
    s = np.sort(F2, axis=1)
    _, uniq = np.unique(s, axis=0, return_index=True)
    keep = np.zeros(len(F2), bool)
    keep[uniq] = True
    return V[first], F2, ok & keep


def compact(V, F):
    """Drops unused vertices. Returns V2, F2, old->new vertex map (-1 = dropped)."""
    used = np.zeros(len(V), bool)
    used[F.ravel()] = True
    remap = -np.ones(len(V), np.int64)
    remap[used] = np.arange(used.sum())
    return V[used], remap[F], remap


def adjacency(F):
    """N[f, k] = the face across edge k of face f (edge k = F[f,k] -> F[f,(k+1)%3]), -1 on open or
    non-manifold edges."""
    m = len(F)
    a = F.ravel()
    b = np.roll(F, -1, axis=1).ravel()
    lo, hi = np.minimum(a, b), np.maximum(a, b)
    key = lo.astype(np.int64) * (int(F.max()) + 1) + hi
    order = np.argsort(key, kind="stable")
    ks = key[order]
    brk = np.r_[True, ks[1:] != ks[:-1]]
    starts = np.nonzero(brk)[0]
    lens = np.diff(np.r_[starts, len(ks)])
    two = starts[lens == 2]
    N = -np.ones(3 * m, np.int64)
    i1, i2 = order[two], order[two + 1]
    N[i1] = i2 // 3
    N[i2] = i1 // 3
    return N.reshape(m, 3)


def edge_lengths(V, F):
    """Length of edge k of every face (m,3)."""
    return np.linalg.norm(V[np.roll(F, -1, axis=1)] - V[F], axis=2)


def union_components(n, f, g):
    """Connected components of n items joined by the pairs (f[i], g[i]). Returns labels 0..k-1."""
    parent = np.arange(n)

    def flatten(p):
        while True:
            q = p[p]
            if np.array_equal(q, p):
                return p
            p = q

    for _ in range(200):
        parent = flatten(parent)
        rf, rg = parent[f], parent[g]
        diff = rf != rg
        if not diff.any():
            break
        np.minimum.at(parent, np.maximum(rf, rg)[diff], np.minimum(rf, rg)[diff])
    parent = flatten(parent)
    _, lab = np.unique(parent, return_inverse=True)
    return lab.ravel()


def face_components(N, same=None):
    """Connected face components through shared edges (optionally only between faces with equal same[])."""
    m = len(N)
    f = np.repeat(np.arange(m), 3)
    g = N.ravel()
    ok = g >= 0
    f, g = f[ok], g[ok]
    if same is not None:
        k = same[f] == same[g]
        f, g = f[k], g[k]
    return union_components(m, f, g)


def sample_surface(V, F, n, rng, area=None):
    """n area-weighted random points on the surface: points (n,3) and their face indices."""
    if area is None:
        _, area = tri_normals(V, F)
    p = area / area.sum()
    fi = rng.choice(len(F), size=n, p=p)
    r1 = np.sqrt(rng.random(n))
    r2 = rng.random(n)
    a, b, c = V[F[fi, 0]], V[F[fi, 1]], V[F[fi, 2]]
    pts = a * (1 - r1)[:, None] + b * (r1 * (1 - r2))[:, None] + c * (r1 * r2)[:, None]
    return pts, fi


def vertex_normals(V, F):
    """Area-weighted smooth vertex normals (welded: one normal per vertex)."""
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    acc = np.zeros_like(V)
    for k in range(3):
        np.add.at(acc, F[:, k], n)
    ln = np.linalg.norm(acc, axis=1)
    bad = ln < 1e-20
    acc[bad] = [0, 1, 0]
    ln[bad] = 1
    return acc / ln[:, None]


def boundary_loops(F):
    """Open-boundary loops of a triangle set, each a list of vertex indices in the direction of the
    boundary edges of the faces (a -> b for a face (a, b, c)). Returns (loops, problems)."""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    nv = int(F.max()) + 1
    fwd = e[:, 0].astype(np.int64) * nv + e[:, 1]
    rev = e[:, 1].astype(np.int64) * nv + e[:, 0]
    be = e[~np.isin(fwd, rev)]
    nxt = {}
    problems = 0
    for a, b in be.tolist():
        nxt.setdefault(a, []).append(b)
    loops = []
    while nxt:
        start = next(iter(nxt))
        loop = [start]
        cur = start
        ok = False
        for _ in range(len(be) + 1):
            outs = nxt.get(cur)
            if not outs:
                break
            b = outs.pop()
            if not outs:
                del nxt[cur]
            if b == start:
                ok = True
                break
            loop.append(b)
            cur = b
        if ok and len(loop) >= 3:
            loops.append(loop)
        else:
            problems += 1
    return loops, problems


def dome_cap(V, loop, away, height_factor, rings=2):
    """A cap closing one boundary loop: rings shrinking from the loop to a pole that bulges `height_factor`
    x the loop's smaller in-plane radius along the loop plane's normal, on the side `away` points to.
    Returns new vertices (k,3) and faces (j,3) indexed into [V ; new vertices]; faces continue the
    orientation of the surface the loop bounds."""
    P = V[loop]
    c = P.mean(0)
    Q = P - c
    w, E = np.linalg.eigh(Q.T @ Q / len(Q))
    n = E[:, 0]
    if np.dot(n, away) < 0:
        n = -n
    b = math.sqrt(max(2 * w[1], 0))
    h = height_factor * b
    nl = len(loop)
    base = len(V)
    verts = []
    ring_idx = [np.asarray(loop)]
    for k in range(1, rings + 1):
        t = k / (rings + 1) * math.pi / 2
        verts.append(c + Q * math.cos(t) + n * h * math.sin(t))
        ring_idx.append(base + (k - 1) * nl + np.arange(nl))
    pole = base + rings * nl
    verts.append((c + n * h)[None, :])
    faces = []
    for k in range(rings):
        r0, r1 = ring_idx[k], ring_idx[k + 1]
        r0n, r1n = np.roll(r0, -1), np.roll(r1, -1)
        faces.append(np.stack([r0n, r0, r1], 1))
        faces.append(np.stack([r0n, r1, r1n], 1))
    last = ring_idx[-1]
    faces.append(np.stack([np.roll(last, -1), last, np.full(nl, pole)], 1))
    return np.concatenate(verts), np.concatenate(faces), float(h)


def subdivide_midpoint(V, F):
    """Splits every triangle into 4 (shared edge midpoints). Returns V2, F2 and the parent face of each new face."""
    m = len(F)
    a = F.ravel()
    b = np.roll(F, -1, axis=1).ravel()
    lo, hi = np.minimum(a, b), np.maximum(a, b)
    key = lo.astype(np.int64) * (len(V) + 1) + hi
    uk, inv = np.unique(key, return_inverse=True)
    mids = (V[uk // (len(V) + 1)] + V[uk % (len(V) + 1)]) / 2
    M = (len(V) + inv).reshape(m, 3)  # midpoint of edge k (F[k] -> F[k+1])
    V2 = np.concatenate([V, mids])
    f0, f1, f2 = F[:, 0], F[:, 1], F[:, 2]
    m01, m12, m20 = M[:, 0], M[:, 1], M[:, 2]
    F2 = np.concatenate([np.stack([f0, m01, m20], 1), np.stack([m01, f1, m12], 1), np.stack([m20, m12, f2], 1), np.stack([m01, m12, m20], 1)])
    parent = np.tile(np.arange(m), 4)
    return V2, F2, parent


def signed_volume(V, F):
    return float(np.einsum("ij,ij->i", V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]])).sum() / 6)
