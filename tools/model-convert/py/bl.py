"""Blender-side helpers for the model converter: importing a source file into numpy arrays, building meshes
from arrays, quality decimation. Coordinates leave this module in glTF axes (+Y up, +Z front): Blender's
importers bring every format into Blender's Z-up space, and gltf = (x, z, -y) of Blender's."""
import os
from collections import deque

import bpy
import numpy as np

from colorspace import srgb_to_linear

IMPORTERS = {
    ".glb": lambda p: bpy.ops.import_scene.gltf(filepath=p),
    ".gltf": lambda p: bpy.ops.import_scene.gltf(filepath=p),
    ".obj": lambda p: bpy.ops.wm.obj_import(filepath=p),
    ".fbx": lambda p: bpy.ops.import_scene.fbx(filepath=p),
    ".ply": lambda p: bpy.ops.wm.ply_import(filepath=p),
    ".stl": lambda p: bpy.ops.wm.stl_import(filepath=p),
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def to_gltf(v):
    """Blender (x, y, z) -> glTF (x, z, -y)."""
    return np.stack([v[..., 0], v[..., 2], -v[..., 1]], axis=-1)


def from_gltf(v):
    """glTF (x, y, z) -> Blender (x, -z, y)."""
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], axis=-1)


def _image_pixels(img):
    """(H, W, 4) float array of an image in LINEAR colour, rows bottom-up (Blender's order)."""
    w, h = img.size
    if w == 0 or h == 0:
        return None
    buf = np.empty(w * h * img.channels, np.float32)
    img.pixels.foreach_get(buf)
    px = buf.reshape(h, w, img.channels)
    if img.channels < 4:
        px = np.concatenate([px, np.ones((h, w, 4 - img.channels), np.float32)], axis=2)
    # byte images hold the stored (sRGB-encoded) values; float images are already linear
    if not img.is_float and img.colorspace_settings.name.lower().startswith("srgb"):
        px[..., :3] = srgb_to_linear(px[..., :3])
    return px


def _material_info(mat):
    """Base colour of a material: (linear rgb factor, image pixels or None)."""
    if mat is None:
        return np.ones(3), None
    factor = np.array(mat.diffuse_color[:3], float)
    if not mat.use_nodes or mat.node_tree is None:
        return factor, None
    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = next((n for n in mat.node_tree.nodes if "Base Color" in n.inputs), None)
    if bsdf is None:
        return factor, None
    sock = bsdf.inputs["Base Color"]
    if not sock.is_linked:
        return np.array(sock.default_value[:3], float), None
    # walk upstream from the base colour input to the first image texture
    seen, queue = set(), deque([sock.links[0].from_node])
    while queue:
        node = queue.popleft()
        if node.name in seen:
            continue
        seen.add(node.name)
        if node.type == "TEX_IMAGE" and node.image is not None:
            return np.ones(3), _image_pixels(node.image)
        for inp in node.inputs:
            for link in inp.links:
                queue.append(link.from_node)
    return factor, None


def import_source(path):
    """Imports any supported file and returns every visible mesh (modifiers and armatures applied, object
    transforms baked) as one triangle soup in glTF axes:
      V (n,3), F (m,3), corner_uv (m,3,2) or None, corner_col (m,3,4) linear or None, face_src (m,) source
      material index, sources: [{name, factor (linear rgb), pixels (H,W,4 linear) or None}]."""
    reset()
    ext = os.path.splitext(path)[1].lower()
    if ext not in IMPORTERS:
        raise ValueError(f"unsupported input format {ext} (use {', '.join(sorted(IMPORTERS))})")
    IMPORTERS[ext](path)
    dg = bpy.context.evaluated_depsgraph_get()
    Vs, Fs, UVs, COLs, SRC = [], [], [], [], []
    sources, src_index = [], {}
    any_uv = any_col = False
    off = 0
    for ob in list(bpy.context.scene.objects):
        if ob.type != "MESH" or ob.hide_get() or ob.hide_render:
            continue
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        if nt == 0:
            ev.to_mesh_clear()
            continue
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3).astype(float)
        mw = np.array(ob.matrix_world)
        co = co @ mw[:3, :3].T + mw[:3, 3]
        tv = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("vertices", tv)
        tl = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("loops", tl)
        tm = np.empty(nt, np.int32)
        me.loop_triangles.foreach_get("material_index", tm)
        uv = None
        if me.uv_layers.active is not None:
            luv = np.empty(len(me.loops) * 2, np.float32)
            me.uv_layers.active.uv.foreach_get("vector", luv)
            uv = luv.reshape(-1, 2)[tl].reshape(nt, 3, 2)
            any_uv = True
        col = None
        ca = me.color_attributes.active_color or (me.color_attributes[0] if len(me.color_attributes) else None)
        if ca is not None and ca.domain in ("POINT", "CORNER"):
            n = len(ca.data)
            c = np.empty(n * 4, np.float32)
            ca.data.foreach_get("color", c)
            c = c.reshape(-1, 4)
            col = (c[tv] if ca.domain == "POINT" else c[tl]).reshape(nt, 3, 4)
            any_col = True
        # material slots -> global source list
        slot_map = []
        for slot in (ob.material_slots if len(ob.material_slots) else [None]):
            mat = slot.material if slot is not None else None
            key = mat.name if mat is not None else "<none>"
            if key not in src_index:
                factor, pixels = _material_info(mat)
                src_index[key] = len(sources)
                sources.append({"name": key, "factor": factor, "pixels": pixels})
            slot_map.append(src_index[key])
        slot_map = np.array(slot_map)
        Vs.append(to_gltf(co))
        Fs.append(tv.reshape(nt, 3).astype(np.int64) + off)
        UVs.append(uv)
        COLs.append(col)
        SRC.append(slot_map[np.clip(tm, 0, len(slot_map) - 1)])
        off += len(co)
        ev.to_mesh_clear()
    if not Vs:
        raise ValueError("the input has no mesh")
    m_total = sum(len(f) for f in Fs)

    def cat(parts, shape, fill):
        if not any(p is not None for p in parts):
            return None
        return np.concatenate([p if p is not None else np.full((len(f),) + shape, fill, np.float32) for p, f in zip(parts, Fs)])

    corner_uv = cat(UVs, (3, 2), np.nan) if any_uv else None
    corner_col = cat(COLs, (3, 4), np.nan) if any_col else None
    return {"V": np.concatenate(Vs), "F": np.concatenate(Fs), "corner_uv": corner_uv, "corner_col": corner_col,
            "face_src": np.concatenate(SRC), "sources": sources, "faces": m_total}


def sample_face_colors(src, F, face_src, corner_uv, corner_col):
    """Linear RGB colour of every face: its material's base-colour texture sampled at four interior points
    (median), else its vertex colours (mean), else the material's base colour. Returns (m,3) and the kind
    of source per face (0 texture, 1 vertex colour, 2 flat material)."""
    m = len(F)
    out = np.zeros((m, 3))
    kind = np.full(m, 2, np.int8)
    for s_i, s in enumerate(src):
        sel = np.nonzero(face_src == s_i)[0]
        if len(sel) == 0:
            continue
        out[sel] = s["factor"]
        px = s["pixels"]
        if px is not None and corner_uv is not None:
            uv = corner_uv[sel]
            ok = np.isfinite(uv).all(axis=(1, 2))
            if ok.any():
                h, w = px.shape[:2]
                bary = np.array([[1 / 3, 1 / 3, 1 / 3], [2 / 3, 1 / 6, 1 / 6], [1 / 6, 2 / 3, 1 / 6], [1 / 6, 1 / 6, 2 / 3]])
                pts = np.einsum("sk,fkd->fsd", bary, uv[ok])  # (f, 4, 2)
                x = np.floor(np.mod(pts[..., 0], 1.0) * w).astype(int).clip(0, w - 1)
                y = np.floor(np.mod(pts[..., 1], 1.0) * h).astype(int).clip(0, h - 1)
                samples = px[y, x, :3]  # (f, 4, 3)
                out[sel[ok]] = np.median(samples, axis=1) * s["factor"]
                kind[sel[ok]] = 0
                continue
        if corner_col is not None:
            cc = corner_col[sel]
            ok = np.isfinite(cc).all(axis=(1, 2))
            if ok.any():
                out[sel[ok]] = cc[ok][..., :3].mean(axis=1) * s["factor"]
                kind[sel[ok]] = 1
    return out, kind


class SourceSampler:
    """Colour of the source surface at any point: the nearest point on the full-resolution input, its
    texture read at the interpolated UV (or its vertex colours interpolated, or its material colour)."""

    def __init__(self, V, F, face_src, corner_uv, corner_col, sources):
        from mathutils.bvhtree import BVHTree
        self.V, self.F, self.face_src = V, F, face_src
        self.uv, self.col, self.sources = corner_uv, corner_col, sources
        self.tree = BVHTree.FromPolygons([tuple(v) for v in V], [tuple(f) for f in F.tolist()], all_triangles=True)

    def colors(self, P):
        """Linear RGB (n,3) at points P (n,3) given in the source's own space."""
        n = len(P)
        fi = np.zeros(n, np.int64)
        loc = np.zeros((n, 3))
        for i, p in enumerate(P):
            hit = self.tree.find_nearest(tuple(p))
            if hit[2] is not None:
                fi[i], loc[i] = hit[2], hit[0]
        a, b, c = (self.V[self.F[fi, k]] for k in range(3))
        v0, v1, v2 = b - a, c - a, loc - a
        d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
        d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
        den = np.where(np.abs(d00 * d11 - d01 * d01) < 1e-20, 1e-20, d00 * d11 - d01 * d01)
        w1 = (d11 * d20 - d01 * d21) / den
        w2 = (d00 * d21 - d01 * d20) / den
        bary = np.clip(np.stack([1 - w1 - w2, w1, w2], 1), 0, 1)
        bary /= np.maximum(bary.sum(1, keepdims=True), 1e-12)
        out = np.zeros((n, 3))
        src = self.face_src[fi]
        for s_i, s in enumerate(self.sources):
            sel = np.nonzero(src == s_i)[0]
            if len(sel) == 0:
                continue
            out[sel] = s["factor"]
            if s["pixels"] is not None and self.uv is not None:
                # a little toward the triangle's middle: texture islands bleed at their edges
                b = 0.85 * bary[sel] + 0.15 / 3
                uv = (self.uv[fi[sel]] * b[:, :, None]).sum(1)
                ok = np.isfinite(uv).all(1)
                h, w = s["pixels"].shape[:2]
                x = np.floor(np.mod(uv[ok, 0], 1.0) * w).astype(int).clip(0, w - 1)
                y = np.floor(np.mod(uv[ok, 1], 1.0) * h).astype(int).clip(0, h - 1)
                out[sel[ok]] = s["pixels"][y, x, :3] * s["factor"]
            elif self.col is not None:
                cc = (self.col[fi[sel], :, :3] * bary[sel][:, :, None]).sum(1)
                ok = np.isfinite(cc).all(1)
                out[sel[ok]] = cc[ok] * s["factor"]
        return out


def mesh_object(name, V, F, face_int=None, materials=None, link=True):
    """A Blender mesh object from glTF-axis arrays; face_int: {attr_name: (m,) int array} (FACE domain);
    materials: list of material names (material_index taken from face_int['material_index'] if present)."""
    me = bpy.data.meshes.new(name)
    vb = from_gltf(np.asarray(V, float)).astype(np.float32)
    me.vertices.add(len(vb))
    me.vertices.foreach_set("co", vb.ravel())
    me.loops.add(F.size)
    me.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
    me.polygons.add(len(F))
    me.polygons.foreach_set("loop_start", (np.arange(len(F)) * 3).astype(np.int32))
    if materials:
        for mname in materials:
            mat = bpy.data.materials.get(mname) or bpy.data.materials.new(mname)
            me.materials.append(mat)
    for key, arr in (face_int or {}).items():
        if key == "material_index":
            me.polygons.foreach_set("material_index", np.asarray(arr, np.int32))
        else:
            a = me.attributes.new(key, "INT", "FACE")
            a.data.foreach_set("value", np.asarray(arr, np.int32))
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    if link:
        bpy.context.scene.collection.objects.link(ob)
    return ob


def mesh_arrays(me, face_int_names=()):
    """glTF-axis arrays of a (triangulated) Blender mesh: V, F and the requested FACE int attributes."""
    V = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", V)
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    F = np.empty(nt * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", F)
    poly = np.empty(nt, np.int32)
    me.loop_triangles.foreach_get("polygon_index", poly)
    out = {}
    for key in face_int_names:
        if key == "material_index":
            a = np.empty(len(me.polygons), np.int32)
            me.polygons.foreach_get("material_index", a)
        else:
            a = np.empty(len(me.polygons), np.int32)
            me.attributes[key].data.foreach_get("value", a)
        out[key] = a[poly]
    return to_gltf(V.reshape(-1, 3).astype(float)), F.reshape(-1, 3).astype(np.int64), out


def face_under(V_src, F_src, V_dst, F_dst):
    """For every destination face, the source face under its centroid (nearest point on the source surface).
    A decimator keeps an arbitrary one of the faces it merges; this re-reads the attribute where the new face
    actually is, so material borders stay where the colours were."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromPolygons([tuple(v) for v in V_src], [tuple(f) for f in F_src.tolist()], all_triangles=True)
    C = V_dst[F_dst].mean(axis=1)
    out = np.empty(len(C), np.int64)
    for i, c in enumerate(C):
        hit = tree.find_nearest(tuple(c))
        out[i] = hit[2] if hit[2] is not None else 0
    return out


def decimate(V, F, face_int, target_faces, keep=None):
    """Quality (quadric collapse) decimation to about target_faces triangles, keeping face attributes.
    keep: (n,) bool, vertices the collapse must not move (material borders: no triangle spans two colours)."""
    if len(F) <= target_faces:
        return V, F, face_int
    # material_index only survives the modifier when the mesh has that many material slots
    slots = [f"slot{i}" for i in range(int(face_int["material_index"].max()) + 1)] if "material_index" in face_int else None
    ob = mesh_object("dec", V, F, face_int, materials=slots)
    mod = ob.modifiers.new("dec", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = max(1e-4, min(1.0, target_faces / len(F)))
    mod.use_collapse_triangulate = True
    if keep is not None and keep.any():
        vg = ob.vertex_groups.new(name="keep")
        vg.add([int(i) for i in np.nonzero(keep)[0]], 0.8, "REPLACE")
        # inverted, the kept vertices weigh 0.2 and the rest 1: collapsing an edge costs extra in proportion to
        # (2 - its two weights) x the strength, so border edges go last (a weight of 0 would lock them for
        # good and the budget could not be reached)
        mod.vertex_group = "keep"
        mod.vertex_group_factor = 20.0
        mod.invert_vertex_group = True
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    V2, F2, attrs = mesh_arrays(me, list(face_int.keys()))
    ev.to_mesh_clear()
    data = ob.data
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(data)
    return V2, F2, attrs
