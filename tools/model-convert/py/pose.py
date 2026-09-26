"""Limb pose measurement for the model converter.

Every chain link (upper arm, forearm + hand, thigh, shin + foot...) has a rest-pose template polyline hanging
from its pivot (the contract joint). The link's posed direction is searched over (outward raise, forward
raise) angles: the template is turned by the shortest-arc rotation from its rest direction and scored by how
completely the surface surrounds it (stations along the template, 8 angular sectors around each: a limb tube
fills all of them, a coat panel or the torso's side only a few). Links are measured root to tip; each link's
pivot is where the previous link put it.
"""
import math

import numpy as np

from orient import rotation_to


def _stations(template, s0, s1, step=0.03):
    """Points and unit tangents along a polyline between arc lengths s0 and s1."""
    T = np.asarray(template, float)
    seg = T[1:] - T[:-1]
    ln = np.linalg.norm(seg, axis=1)
    cum = np.r_[0, np.cumsum(ln)]
    pts, tans = [], []
    for s in np.arange(s0, min(s1, cum[-1]) + 1e-9, step):
        k = min(np.searchsorted(cum, s, side="right") - 1, len(seg) - 1)
        u = (s - cum[k]) / max(ln[k], 1e-9)
        pts.append(T[k] + seg[k] * u)
        tans.append(seg[k] / max(ln[k], 1e-9))
    return np.array(pts), np.array(tans)


def _frame(t):
    a = np.array([1.0, 0, 0]) if abs(t[0]) < 0.9 else np.array([0, 0, 1.0])
    u = a - t * np.dot(a, t)
    u /= np.linalg.norm(u)
    return u, np.cross(t, u)


def score(points, R, pivot_rest, pivot_posed, st_pts, st_tan, radius, slab=0.02):
    """Fraction of (station, sector) cells around the posed template that hold at least 2 surface points,
    plus a centring term (a limb tube around the template has its points' mean radial offset near zero):
    the occupancy saturates over a range of angles, the centring peaks on the tube's axis."""
    C = (st_pts - pivot_rest) @ R.T + pivot_posed
    Tg = st_tan @ R.T
    occupied = 0
    centring = 0.0
    rmax = 1.6 * radius
    for c, t in zip(C, Tg):
        d = points - c
        ax = d @ t
        near = np.abs(ax) < slab
        if not near.any():
            continue
        rv = d[near] - ax[near][:, None] * t[None, :]
        rr = np.linalg.norm(rv, axis=1)
        ok = rr < rmax
        if ok.sum() < 2:
            continue
        u, v = _frame(t)
        ang = np.arctan2(rv[ok] @ v, rv[ok] @ u)
        sec = np.floor((ang + math.pi) / (2 * math.pi) * 8).astype(int).clip(0, 7)
        occ = int((np.bincount(sec, minlength=8) >= 2).sum())
        occupied += occ
        centring += (occ / 8) * (1 - np.linalg.norm(rv[ok].mean(0)) / rmax)
    return (occupied / 8 + 0.5 * centring) / (1.5 * len(C))


def direction(alpha, beta, side, d0):
    """Rest direction d0 raised outward by alpha (toward the chain's side) and forward by beta, in degrees."""
    a, b = math.radians(alpha), math.radians(beta)
    rz = np.array([[math.cos(side * a), -math.sin(side * a), 0], [math.sin(side * a), math.cos(side * a), 0], [0, 0, 1]])
    rx = np.array([[1, 0, 0], [0, math.cos(-b), -math.sin(-b)], [0, math.sin(-b), math.cos(-b)]])
    return rx @ rz @ d0


def measure_chain(points, chain, ranges, log):
    """Rotation per link (rest -> posed) and the posed pivots. ranges: {'abduct': [lo, hi], 'flex': [lo, hi]}."""
    results = []
    prev_R, prev_pivot_rest, prev_pivot_posed = np.eye(3), None, None
    for link in chain["links"]:
        pivot = np.asarray(link["pivot"], float)
        if prev_pivot_rest is None:
            pivot_posed = pivot.copy()
        else:
            pivot_posed = prev_pivot_posed + prev_R @ (pivot - prev_pivot_rest)
        T = np.asarray(link["template"], float)
        d0 = T[-1] - T[0]
        d0 /= np.linalg.norm(d0)
        st_pts, st_tan = _stations(T, link["stations"][0], link["stations"][1])
        reach = np.linalg.norm(T - pivot, axis=1).max() + 2 * link["r"]
        near = points[np.linalg.norm(points - pivot_posed, axis=1) < reach]
        side = chain["side"]

        def evaluate(al, be):
            d = direction(al, be, side, d0)
            R = rotation_to(d0, d)
            return score(near, R, pivot, pivot_posed, st_pts, st_tan, link["r"]), R

        a_lo, a_hi = ranges["abduct"]
        b_lo, b_hi = ranges["flex"]
        best = (-1, 0, 0, None)
        for al in np.arange(a_lo, a_hi + 1e-9, 7.5):
            for be in np.arange(b_lo, b_hi + 1e-9, 10.0):
                s, R = evaluate(al, be)
                if s > best[0] + 1e-9 or (abs(s - best[0]) <= 1e-9 and abs(al) + abs(be) < abs(best[1]) + abs(best[2])):
                    best = (s, al, be, R)
        for step_a, step_b, span_a, span_b in ((1.5, 2.0, 7.5, 10.0), (0.5, 0.5, 1.5, 2.0)):
            _, a0, b0, _ = best
            for al in np.arange(a0 - span_a, a0 + span_a + 1e-9, step_a):
                for be in np.arange(b0 - span_b, b0 + span_b + 1e-9, step_b):
                    s, R = evaluate(al, be)
                    if s > best[0] + 1e-9:
                        best = (s, al, be, R)
        s, al, be, R = best
        d = R @ d0
        angle = math.degrees(math.acos(max(-1, min(1, float(np.dot(d, d0))))))
        # the rest pose itself scores within noise of a nearby small angle: keep what is not measurably posed
        s_rest, _ = evaluate(0.0, 0.0)
        if angle < 3.0 or s <= s_rest + 0.01:
            R, angle, al, be = np.eye(3), 0.0, 0.0, 0.0
        log(f"  {chain['name']}.{link['node']}: {angle:.1f} deg from rest (out {al:+.1f}, forward {be:+.1f}; cover {s:.2f}, at rest {s_rest:.2f})")
        results.append({"node": link["node"], "R": R, "pivot": pivot, "pivotPosed": pivot_posed, "angle": angle, "out": al, "forward": be, "cover": s})
        prev_R, prev_pivot_rest, prev_pivot_posed = R, pivot, pivot_posed
    return results


def _axis_rot(axis, deg):
    a = math.radians(deg)
    x, y, z = axis
    c, s, C = math.cos(a), math.sin(a), 1 - math.cos(a)
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def refine_chain(chain, results, link_points, log):
    """Second pass, after the cut: each link's rotation is refined against the link's own faces only (no
    body or neighbouring limb in the way), in all three rotation axes (a bent limb like the imp's arm also
    shows its twist). Coordinate descent on the same score, 1 degree then 0.25 degree steps; a tiny pull
    toward no change keeps a straight limb's (unmeasurable) twist where it was."""
    prev_R, prev_pivot_rest, prev_pivot_posed = np.eye(3), None, None
    axes = [np.array(a, float) for a in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]
    for res, link in zip(results, chain["links"]):
        pivot = res["pivot"]
        pivot_posed = pivot.copy() if prev_pivot_rest is None else prev_pivot_posed + prev_R @ (pivot - prev_pivot_rest)
        pts = link_points.get(link["node"])
        R0 = res["R"]
        if pts is not None and len(pts) >= 50 and res["angle"] > 0:
            T = np.asarray(link["template"], float)
            st_pts, st_tan = _stations(T, link["stations"][0], link["stations"][1])
            # the pivot itself moved with the parent link: re-read this link's direction from there
            f = lambda R, extra: score(pts, R, pivot, pivot_posed, st_pts, st_tan, link["r"]) - 1e-4 * extra
            R, best, moved = R0, f(R0, 0.0), 0.0
            for step in (1.0, 0.25):
                for _ in range(40):
                    cand = [(f(_axis_rot(ax, sgn * step) @ R, moved + step), ax, sgn) for ax in axes for sgn in (1, -1)]
                    s, ax, sgn = max(cand, key=lambda c: c[0])
                    if s <= best + 1e-6:
                        break
                    R, best, moved = _axis_rot(ax, sgn * step) @ R, s, moved + step
            ang = math.degrees(math.acos(max(-1.0, min(1.0, (np.trace(R @ R0.T) - 1) / 2))))
            if ang > 0.05:
                log(f"  {chain['name']}.{link['node']}: refined by {ang:.2f} deg on its own faces")
            res["R"] = R
        res["pivotPosed"] = pivot_posed
        prev_R, prev_pivot_rest, prev_pivot_posed = res["R"], pivot, pivot_posed
    return results


def pose_ranges(chain, hint):
    """Search ranges for a chain: arms follow --pose (t / a / i narrow them), legs keep their own."""
    ab, fl = list(chain["abduct"]), list(chain["flex"])
    if chain["name"].startswith("arm") and hint != "auto":
        ab = {"t": [60, 110], "a": [20, 75], "i": [-15, 25]}[hint]
    return {"abduct": ab, "flex": fl}
