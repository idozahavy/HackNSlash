"""Builds a synthetic "image-to-3D-like" input from an approved v1 model (npm run model-convert -- --selftest).

  blender -b --factory-startup -P tools/model-convert/selftest/make_input.py -- --spec <case.json>

case.json: { model, src (v1 .glb), out, format: glb|obj, colours: texture|vertex, texture (px), arms: {joint node:
degrees outward}, legs: {...}, subdivide (midpoint levels), remesh (voxel size m, optional), faces (triangles after
remeshing), rotate [deg x, y, z], scale, offset }

What an image-to-3D tool delivers, made from a model whose truth is known: every part joined into ONE mesh
(optionally voxel-remeshed so touching parts fuse into one surface), the arms rotated about the shoulders into a
T- or A-pose, colours baked per texel into one base-colour texture (or vertex colours), no skeleton, no part
names, too many triangles, and an arbitrary rotation / scale / offset. Writes <out>_truth.npy (the v1 node and
material of every exported face).
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "py"))

import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Euler, Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import bl  # noqa: E402
import glbio  # noqa: E402
from colorspace import linear_to_srgb  # noqa: E402
from meshops import subdivide_midpoint  # noqa: E402


def visible(tree, co, n, reach=0.008):
    hit = tree.ray_cast(co + n * reach, -n, 2 * reach)
    return hit[2] if hit[2] is not None else tree.find_nearest(co)[2]


def rot_z(deg):
    a = math.radians(deg)
    return np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    spec = json.load(open(argv[argv.index("--spec") + 1], encoding="utf8"))
    bl.reset()
    src = glbio.read_contract(spec["src"])
    V, F = src["V"].copy(), src["F"]
    names = src["node_names"]
    # each vertex belongs to one node in a contract file (parts are separate primitives)
    vnode = np.full(len(V), -1)
    vnode[F.ravel()] = np.repeat(src["face_node"], 3)
    parent = {}
    with open(spec["src"], "rb") as fh:
        data = fh.read()
    doc, _ = glbio._parse(data)
    for i, n in enumerate(doc["nodes"]):
        for c in n.get("children", []):
            parent[names[c]] = names[i]

    def subtree(root):
        out = []
        for n in names:
            m = n
            while m is not None:
                if m == root:
                    out.append(n)
                    break
                m = parent.get(m)
        return out

    if spec.get("only"):
        # one root part of a two-part weapon (the sword without its scabbard, one gauntlet)
        keep = np.isin(src["face_node"], [names.index(n) for n in subtree(spec["only"])])
        F = F[keep]
        src["face_node"], src["face_mat"] = src["face_node"][keep], src["face_mat"][keep]
        vnode = np.full(len(V), -1)
        vnode[F.ravel()] = np.repeat(src["face_node"], 3)
    # pose: rotate whole subtrees about their joint (frontal plane: T / A-pose arms, spread legs)
    for group in ("arms", "legs"):
        for node, deg in spec.get(group, {}).items():
            pivot = src["node_world"][node]
            side = -1 if pivot[0] < 0 else 1
            R = rot_z(side * deg)
            sel = np.isin(vnode, [names.index(n) for n in subtree(node)])
            V[sel] = (V[sel] - pivot) @ R.T + pivot
    # colours of the posed truth, per face
    mats = src["materials"]
    lin = np.array([m["pbrMetallicRoughness"]["baseColorFactor"][:3] for m in mats])
    face_rgb = lin[src["face_mat"]]
    truth = BVHTree.FromPolygons([tuple(bl.from_gltf(v)) for v in V], [tuple(f) for f in F.tolist()])

    # an over-dense mesh, as the tools deliver (midpoint splits keep the shape exactly)
    for _ in range(spec.get("subdivide", 0)):
        V, F, _ = subdivide_midpoint(V, F)
    ob = bl.mesh_object("source", V, F)
    ob.data.validate()
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    if spec.get("remesh"):
        ob.data.remesh_voxel_size = spec["remesh"]
        ob.data.remesh_voxel_adaptivity = 0.0
        with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
            bpy.ops.object.voxel_remesh()
    if spec["colours"] != "vertex":
        # unwrap the smooth remesh (body-part-sized islands, like a tool's atlas); the decimator keeps UVs
        unwrap(ob)
    if spec.get("remesh"):
        mod = ob.modifiers.new("dec", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = min(1.0, spec.get("faces", 150000) / (2 * len(ob.data.polygons)))
        mod.use_collapse_triangulate = True
        ob.modifiers.new("tri", "TRIANGULATE")
        with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
            bpy.ops.object.modifier_apply(modifier="dec")
            bpy.ops.object.modifier_apply(modifier="tri")
        # no zero-area or doubled faces: exporters drop them, which would shift the per-face truth
        ob.data.validate()
    me = ob.data
    # the truth face seen from just outside every new face / vertex (the outer one of v1's stacked shells)
    polys = me.polygons
    near_face = np.array([visible(truth, p.center, p.normal) for p in polys])
    rgb_face = face_rgb[near_face]
    np.save(os.path.splitext(spec["out"])[0] + "_truth.npy", np.stack([src["face_node"][near_face], src["face_mat"][near_face]], 1))
    if spec["colours"] == "vertex":
        near_v = np.array([visible(truth, v.co, v.normal) for v in me.vertices])
        attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        attr.data.foreach_set("color", np.c_[face_rgb[near_v], np.ones(len(near_v))].astype(np.float32).ravel())
        mat = bpy.data.materials.new("tool_material")
        mat.use_nodes = True
        me.materials.append(mat)
    else:
        bake_texture(ob, truth, face_rgb, spec.get("texture", 1024), spec["out"])
    # a tool-like transform, kept on the object (exported as the node's TRS)
    ob.rotation_mode = "XYZ"
    rx, ry, rz = [math.radians(a) for a in spec.get("rotate", [0, 0, 0])]
    # the spec's rotation is in glTF axes (x, y up, z front): Blender's (x, -z, y)
    ob.rotation_euler = Euler((rx, -rz, ry), "XYZ")
    s = spec.get("scale", 1.0)
    ob.scale = (s, s, s)
    ox, oy, oz = spec.get("offset", [0, 0, 0])
    ob.location = (ox, -oz, oy)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    os.makedirs(os.path.dirname(spec["out"]), exist_ok=True)
    if spec["format"] == "obj":
        bpy.ops.wm.obj_export(filepath=spec["out"], export_selected_objects=True, export_materials=True, export_colors=spec["colours"] == "vertex",
                              export_uv=True, export_normals=True, path_mode="COPY", forward_axis="NEGATIVE_Z", up_axis="Y")
    elif spec["format"] == "fbx":
        bpy.ops.export_scene.fbx(filepath=spec["out"], use_selection=True, path_mode="COPY", embed_textures=True, axis_forward="-Z", axis_up="Y",
                                 colors_type="LINEAR" if spec["colours"] == "vertex" else "NONE", bake_anim=False)
    else:
        bpy.ops.export_scene.gltf(filepath=spec["out"], export_format="GLB", use_selection=True, export_texcoords=True, export_normals=True,
                                  export_materials="EXPORT", export_vertex_color="ACTIVE" if spec["colours"] == "vertex" else "NONE",
                                  export_animations=False, export_skins=False, export_morph=False, export_yup=True)
    print(f"[make_input] {spec['out']}: {len(polys)} faces ({len(near_face)} with truth), colours {spec['colours']}", flush=True)


def unwrap(ob):
    """Smart UV project (like a tool's texture atlas: many islands)."""
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_texture(ob, truth, face_rgb, size, out):
    """Paints the truth into one base-colour texture through the mesh's UVs, per texel (like a tool's
    texture, sharper than the triangles): each texel takes the v1 face seen at its own 3D point."""
    me = ob.data
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.uv.foreach_get("vector", uv)
    uv = uv.reshape(-1, 2)
    ls = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_start", ls)
    lv = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", lv)
    co = np.array([v.co[:] for v in me.vertices])
    img = np.zeros((size, size, 4), np.float32)
    srgb = linear_to_srgb(face_rgb)
    for f, poly in enumerate(me.polygons):
        t = uv[ls[f]:ls[f] + 3] * size
        P = co[lv[ls[f]:ls[f] + 3]]
        n = poly.normal
        x0, y0 = np.floor(t.min(0)).astype(int)
        x1, y1 = np.ceil(t.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, size - 1), min(y1, size - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        a, b, c = t
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        l1 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l2 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l3 = 1 - l1 - l2
        inside = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
        yy, xx = np.nonzero(inside)
        pts = l1[inside, None] * P[0] + l2[inside, None] * P[1] + l3[inside, None] * P[2]
        for k, p in enumerate(pts):
            img[y0 + yy[k], x0 + xx[k], :3] = srgb[visible(truth, Vector(p), n)]
        img[y0 + yy, x0 + xx, 3] = 1
    # grow the islands a few texels so filtering never reads the empty background
    for _ in range(4):
        empty = img[..., 3] == 0
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(np.roll(img, dy, 0), dx, 1)
            take = empty & (sh[..., 3] > 0)
            img[take] = sh[take]
            empty &= ~take
    image = bpy.data.images.new("basecolor", size, size, alpha=False)
    image.pixels.foreach_set(img.ravel())
    png = os.path.splitext(out)[0] + "_basecolor.png"
    image.filepath_raw = png
    image.file_format = "PNG"
    image.save()
    mat = bpy.data.materials.new("tool_material")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    ob.data.materials.append(mat)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        import traceback
        traceback.print_exc()
        print(f"[make_input] FAILED: {e}", flush=True)
        sys.exit(3)
    sys.exit(0)
