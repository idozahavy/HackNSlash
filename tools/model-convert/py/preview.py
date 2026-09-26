"""Preview renders of a converted model (npm run model-convert -- --preview), Blender Workbench.

  blender -b --factory-startup -P tools/model-convert/py/preview.py -- --in model.glb --out <prefix>
      [--views front,side,threequarter,parts] [--size 1000] [--texture]

Writes <prefix>.preview-<view>.png: front (the face side, +Z), side (the character's right, -X),
threequarter (front-right, a little from above), parts (three-quarter, every joint node in its own colour:
shows where the cuts went). Orthographic, flat studio light with outlines and cavity, so the contract colours
read as they are. --texture shows an input's texture instead of the material colours.
"""
import json
import os
import struct
import sys

import bpy
from mathutils import Vector

VIEWS = {  # direction from the model to the camera, glTF axes (x, y, z)
    "front": (0.0, 0.08, 1.0),
    "side": (-1.0, 0.08, 0.0),
    "threequarter": (-0.62, 0.3, 0.8),
    "back": (0.0, 0.08, -1.0),
    "parts": (-0.62, 0.3, 0.8),
}


# Sasha Trubetskoy's 20 distinct colours: consecutive entries come from different hue families
PALETTE = ["#808080", "#3CB44B", "#4363D8", "#F58231", "#911EB4", "#42D4F4", "#F032E6", "#BFEF45", "#FABED4", "#469990",
         "#DCBEFF", "#9A6324", "#FFE119", "#800000", "#E6194B", "#808000", "#FFD8B1", "#000075", "#AAFFC3", "#A9A9A9"]


def gl_to_bl(v):
    return Vector((v[0], -v[2], v[1]))


def node_order(path):
    """Node name -> index in the file (a .glb's JSON chunk)."""
    try:
        with open(path, "rb") as fh:
            head = fh.read(20)
            jlen = struct.unpack_from("<I", head, 12)[0]
            doc = json.loads(fh.read(jlen).decode("utf8"))
        return {n.get("name", ""): i for i, n in enumerate(doc.get("nodes", []))}
    except (OSError, ValueError, struct.error):
        return {}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    arg = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d
    src, prefix = os.path.abspath(arg("--in")), os.path.abspath(arg("--out"))
    views = arg("--views", "front,side,threequarter,parts").split(",")
    size = int(arg("--size", "1000"))
    texture = "--texture" in argv
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for m in bpy.data.materials:
        if m.use_nodes and m.node_tree:
            b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if b is not None and not b.inputs["Base Color"].is_linked:
                m.diffuse_color = tuple(b.inputs["Base Color"].default_value)
                m.metallic = min(0.6, b.inputs["Metallic"].default_value)
                m.roughness = b.inputs["Roughness"].default_value
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector([min(p[k] for p in pts) for k in range(3)])
    hi = Vector([max(p[k] for p in pts) for k in range(3)])
    centre, extent = (lo + hi) / 2, (hi - lo)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.image_settings.file_format = "PNG"
    sh = sc.display.shading
    sh.light = "STUDIO"
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.show_object_outline = True
    sh.object_outline_color = (0.05, 0.05, 0.08)
    sh.show_specular_highlight = True
    sc.display.render_aa = "16"
    world = bpy.data.worlds.new("preview")
    world.color = (0.32, 0.35, 0.42)
    sc.world = world
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    # parts view: distinct colours in the file's node order (the contract's: a joint and its neighbours come
    # one after another, so they never share a hue family)
    order = node_order(src)
    for o in meshes:
        i = order.get(o.name, order.get(o.name.split(".")[0], len(order)))
        r, g, b = (int(PALETTE[i % len(PALETTE)][k:k + 2], 16) / 255 for k in (1, 3, 5))
        o.color = (r ** 2.2, g ** 2.2, b ** 2.2, 1)
    for view in views:
        d = gl_to_bl(VIEWS[view]).normalized()
        dist = extent.length * 3 + 1
        cam.location = centre + d * dist
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
        inv = cam.matrix_world.inverted()
        local = [inv @ p for p in pts]
        w = max(p.x for p in local) - min(p.x for p in local)
        h = max(p.y for p in local) - min(p.y for p in local)
        cam_data.ortho_scale = max(w, h) * 1.12
        cam_data.clip_end = dist * 3
        sh.color_type = "OBJECT" if view == "parts" else ("TEXTURE" if texture else "MATERIAL")
        sc.render.filepath = f"{prefix}.preview-{view}.png"
        bpy.ops.render.render(write_still=True)
        print(f"[preview] {sc.render.filepath}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        import traceback
        traceback.print_exc()
        print(f"[preview] FAILED: {e}", flush=True)
        sys.exit(3)
    sys.exit(0)
