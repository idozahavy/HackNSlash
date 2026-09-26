"""Independent stdlib audit of the delivered GLBs, without importing the modeller.

Run from any directory: python design/models/production/verify_models.py
The audit reads the actual binary POSITION, NORMAL and index data. Closed shells
may intersect other closed shells intentionally. It does not test intersections,
minimum wall thickness, coplanar overlap, grip clearance, or gameplay animation.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import struct
import sys


HERE = Path(__file__).resolve().parent
MODEL_DIR = HERE.parent
ROOT = MODEL_DIR.parent.parent
COMPONENTS = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2),
              5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4,
          "MAT2": 4, "MAT3": 9, "MAT4": 16}
POSITION_EPS = 1e-6
NORMAL_EPS = 1e-4
COLOR_EPS = 1e-6
AREA_EPS = 1e-12  # Length of cross product, i.e. twice the triangle area (m^2).
VOLUME_EPS = 1e-15


def subtract(a, b):
    return tuple(x - y for x, y in zip(a, b))


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0])


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def length(a):
    return math.sqrt(dot(a, a))


def finite_vector(value, count):
    return (isinstance(value, (list, tuple)) and len(value) == count and
            all(isinstance(x, (int, float)) and not isinstance(x, bool) and
                math.isfinite(x) for x in value))


def relative(path):
    return path.relative_to(ROOT).as_posix()


def linear_color(hex_color):
    channels = [int(hex_color[i:i + 2], 16) / 255.0 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
            for c in channels]


class InvalidGLB(ValueError):
    pass


class BinaryGLB:
    def __init__(self, data):
        if len(data) < 20:
            raise InvalidGLB("GLB header or first chunk is truncated")
        magic, version, declared_length = struct.unpack_from("<4sII", data)
        if magic != b"glTF" or version != 2 or declared_length != len(data):
            raise InvalidGLB("Expected glTF 2 GLB with exact declared file length")
        chunks = []
        cursor = 12
        while cursor < len(data):
            if cursor + 8 > len(data):
                raise InvalidGLB("Truncated chunk header")
            size, kind = struct.unpack_from("<I4s", data, cursor)
            cursor += 8
            if size % 4 or cursor + size > len(data):
                raise InvalidGLB("Chunk length is unaligned or exceeds file length")
            chunks.append((kind, data[cursor:cursor + size]))
            cursor += size
        if [kind for kind, _ in chunks] != [b"JSON", b"BIN\0"]:
            raise InvalidGLB("Expected exactly one JSON chunk and one embedded BIN chunk")
        self.doc = json.loads(chunks[0][1].decode("utf-8"))
        self.blob = chunks[1][1]
        buffers = self.doc.get("buffers", [])
        if len(buffers) != 1 or "uri" in buffers[0]:
            raise InvalidGLB("Expected one buffer embedded in BIN, without URI")
        declared = buffers[0].get("byteLength", -1)
        if not isinstance(declared, int) or not 0 <= len(self.blob) - declared <= 3:
            raise InvalidGLB("BIN length disagrees with declared buffer byteLength")
        self.buffer_length = declared
        self.cache = {}

    def accessor(self, index):
        if index in self.cache:
            return self.cache[index]
        accessors = self.doc.get("accessors", [])
        if not isinstance(index, int) or not 0 <= index < len(accessors):
            raise InvalidGLB(f"Invalid accessor index {index!r}")
        acc = accessors[index]
        if "sparse" in acc or acc.get("normalized", False):
            raise InvalidGLB(f"accessors[{index}]: sparse/normalized data is not supported by this contract audit")
        fmt, size = COMPONENTS.get(acc.get("componentType"), (None, None))
        width = WIDTHS.get(acc.get("type"))
        if fmt is None or width is None:
            raise InvalidGLB(f"accessors[{index}]: invalid componentType/type")
        view_id = acc.get("bufferView")
        views = self.doc.get("bufferViews", [])
        if not isinstance(view_id, int) or not 0 <= view_id < len(views):
            raise InvalidGLB(f"accessors[{index}]: missing/invalid bufferView")
        view = views[view_id]
        count = acc.get("count", 0)
        view_start, view_size = view.get("byteOffset", 0), view.get("byteLength", -1)
        acc_start = acc.get("byteOffset", 0)
        stride = view.get("byteStride", size * width)
        numbers = (count, view_start, view_size, acc_start, stride)
        if not all(isinstance(x, int) and x >= 0 for x in numbers) or count == 0:
            raise InvalidGLB(f"accessors[{index}]: invalid count/offset/length/stride")
        if view.get("buffer") != 0 or view_start + view_size > self.buffer_length:
            raise InvalidGLB(f"accessors[{index}]: bufferView exceeds embedded buffer")
        if stride < size * width or stride % size or (view_start + acc_start) % size:
            raise InvalidGLB(f"accessors[{index}]: unaligned or undersized stride/offset")
        if acc_start + (count - 1) * stride + size * width > view_size:
            raise InvalidGLB(f"accessors[{index}]: accessor exceeds bufferView")
        values = [struct.unpack_from("<" + fmt * width, self.blob,
                                     view_start + acc_start + i * stride)
                  for i in range(count)]
        if any(not math.isfinite(v) for item in values for v in item):
            raise InvalidGLB(f"accessors[{index}]: binary data contains NaN or infinity")
        self.cache[index] = values
        return values


class Audit:
    def __init__(self, spec, contract, path):
        self.spec, self.contract, self.path = spec, contract, path
        self.failures = []
        self.shells = []
        self.triangles = 0
        self.vertices = 0
        self.bounds_min = [math.inf] * 3
        self.bounds_max = [-math.inf] * 3
        self.material_uses = set()
        self.primitives = 0

    def fail(self, code, location, message, details=None):
        entry = {"check": code, "location": location, "message": message}
        if details is not None:
            entry["details"] = details
            entry["count"] = len(details) if isinstance(details, list) else 1
        self.failures.append(entry)

    def inspect_json(self, value, location="glTF"):
        if isinstance(value, float) and not math.isfinite(value):
            self.fail("finite-json", location, "Nonfinite number")
        elif isinstance(value, dict):
            for key, item in value.items():
                where = f"{location}.{key}"
                if key in ("extensions", "extensionsUsed", "extensionsRequired") and item:
                    self.fail("extensions", where, "Extensions are prohibited")
                if "texture" in key.lower() and item:
                    self.fail("textures", where, "Texture data is prohibited")
                self.inspect_json(item, where)
        elif isinstance(value, list):
            for i, item in enumerate(value):
                self.inspect_json(item, f"{location}[{i}]")

    def materials(self, doc):
        mats = doc.get("materials", [])
        expected = {m["name"]: m for m in self.spec["materials"]}
        names = [m.get("name") for m in mats]
        if Counter(names) != Counter(expected.keys()):
            self.fail("material-names", "materials", "Material names must exactly match contract", {"actual": names, "expected": list(expected)})
        if len(mats) > self.spec["maxMaterials"]:
            self.fail("material-budget", "materials", f"{len(mats)} materials exceeds {self.spec['maxMaterials']}")
        for i, mat in enumerate(mats):
            name = mat.get("name")
            where = f"materials[{i}]/{name}"
            if name not in expected:
                continue
            want = expected[name]
            pbr = mat.get("pbrMetallicRoughness", {})
            target_color = linear_color(want["color"])
            rgba = pbr.get("baseColorFactor")
            if (not finite_vector(rgba, 4) or
                    any(abs(a - b) > COLOR_EPS for a, b in zip(rgba, target_color + [1.0]))):
                self.fail("linear-base-color", where, "baseColorFactor differs from contract sRGB-to-linear conversion", {"actual": rgba, "expected": target_color + [1.0]})
            finish = self.contract["finishes"][want["finish"]]
            for key, source in (("metallicFactor", "metallic"), ("roughnessFactor", "roughness")):
                value = pbr.get(key, 1.0)
                if not isinstance(value, (int, float)) or abs(value - finish[source]) > COLOR_EPS:
                    self.fail("material-finish", where, f"{key} {value} differs from expected {finish[source]}")
            emissive = mat.get("emissiveFactor", [0.0, 0.0, 0.0])
            target_emissive = target_color if finish.get("emissive") else [0.0, 0.0, 0.0]
            if (not finite_vector(emissive, 3) or
                    any(abs(a - b) > COLOR_EPS for a, b in zip(emissive, target_emissive))):
                self.fail("material-emissive", where, "emissiveFactor differs from linear glow color or non-glow zero", {"actual": emissive, "expected": target_emissive})
            if mat.get("alphaMode", "OPAQUE") != "OPAQUE" or mat.get("doubleSided", False):
                self.fail("material-render-mode", where, "Closed opaque outward-facing shells require OPAQUE and doubleSided=false")

    def hierarchy(self, doc):
        nodes = doc.get("nodes", [])
        by_name = {}
        parents = {}
        for i, node in enumerate(nodes):
            name = node.get("name")
            if not isinstance(name, str) or name in by_name:
                self.fail("node-name", f"nodes[{i}]", f"Missing or duplicate name {name!r}")
            by_name[name] = i
            for key in ("rotation", "scale", "matrix", "skin", "camera", "weights"):
                if key in node:
                    self.fail("translation-only", f"nodes[{i}]/{name}", f"Prohibited node property {key}")
            if not finite_vector(node.get("translation"), 3):
                self.fail("translation-only", f"nodes[{i}]/{name}", "Missing or invalid explicit translation")
            for child in node.get("children", []):
                if not isinstance(child, int) or not 0 <= child < len(nodes):
                    self.fail("hierarchy", f"nodes[{i}]/{name}", f"Invalid child index {child}")
                elif child in parents:
                    self.fail("hierarchy", f"nodes[{child}]", "Node has multiple parents or duplicate edge")
                else:
                    parents[child] = i
        expected = {n["name"]: n for n in self.spec["nodes"]}
        for name, want in expected.items():
            if name not in by_name:
                self.fail("hierarchy", name, "Required node is missing")
                continue
            index = by_name[name]
            node = nodes[index]
            parent_name = nodes[parents[index]].get("name") if index in parents else None
            if parent_name != want["parent"]:
                self.fail("hierarchy", name, f"Parent {parent_name!r} differs from required {want['parent']!r}")
            translation = node.get("translation")
            anchor = "anchor" in want.get("holds", "").lower()
            tolerance = POSITION_EPS if anchor else self.contract["tolerance"]["position"]
            if finite_vector(translation, 3) and any(abs(a - b) > tolerance for a, b in zip(translation, want["t"])):
                self.fail("node-translation", name, f"Translation differs from contract by more than {tolerance} m", {"actual": translation, "expected": want["t"]})
            if want.get("holds", "").startswith("Nothing") and "mesh" in node:
                self.fail("empty-marker", name, "Contract requires this node to remain empty")
            if anchor and node.get("children"):
                self.fail("empty-anchor", name, "Anchor must have no children")
        for name, index in by_name.items():
            if name in expected:
                continue
            parent_name = nodes[parents[index]].get("name") if index in parents else None
            if (not isinstance(name, str) or parent_name not in expected or
                    not name.startswith(parent_name + "_") or not name[len(parent_name) + 1:]):
                self.fail("part-name", str(name), "Extra node must be a direct <joint>_<part> child of a contract joint")
        scenes = doc.get("scenes", [])
        if len(scenes) != 1 or doc.get("scene", 0) != 0:
            self.fail("scene", "scenes", "Expected exactly one default scene")
        roots = [i for i in range(len(nodes)) if i not in parents]
        scene_roots = scenes[0].get("nodes", []) if scenes else []
        if Counter(roots) != Counter(scene_roots):
            self.fail("scene-roots", "scenes[0]", "Scene roots differ from complete node hierarchy")
        world = {}
        visiting = set()

        def position(index):
            if index in world:
                return world[index]
            if index in visiting:
                raise InvalidGLB(f"Cycle in node hierarchy at nodes[{index}]")
            visiting.add(index)
            own = nodes[index].get("translation", [0.0, 0.0, 0.0])
            if not finite_vector(own, 3):
                raise InvalidGLB(f"Cannot calculate world bounds for invalid nodes[{index}] translation")
            base = position(parents[index]) if index in parents else (0.0, 0.0, 0.0)
            world[index] = tuple(a + b for a, b in zip(base, own))
            visiting.remove(index)
            return world[index]

        for index in range(len(nodes)):
            position(index)
        return world

    def primitive(self, glb, primitive, where, world):
        if primitive.get("mode", 4) != 4:
            self.fail("triangles-only", where, "Primitive mode is not TRIANGLES")
            return
        if primitive.get("targets"):
            self.fail("morph-targets", where, "Morph targets are prohibited")
        attrs = primitive.get("attributes", {})
        if set(attrs) != {"POSITION", "NORMAL"} or "indices" not in primitive:
            self.fail("attributes", where, "Exactly POSITION, NORMAL and indices are required", list(attrs))
            return
        material = primitive.get("material")
        if not isinstance(material, int) or not 0 <= material < len(glb.doc.get("materials", [])):
            self.fail("material-index", where, f"Invalid material {material!r}")
        else:
            self.material_uses.add(material)
            where += "/" + glb.doc["materials"][material].get("name", str(material))
        position_id, normal_id, index_id = attrs["POSITION"], attrs["NORMAL"], primitive["indices"]
        positions, normals = glb.accessor(position_id), glb.accessor(normal_id)
        index_values = glb.accessor(index_id)
        accessors = glb.doc["accessors"]
        for kind, accessor_id in (("POSITION", position_id), ("NORMAL", normal_id)):
            acc = accessors[accessor_id]
            if acc.get("type") != "VEC3" or acc.get("componentType") != 5126:
                self.fail("attribute-format", where, f"{kind} must be FLOAT VEC3")
                return
        acc = accessors[index_id]
        if acc.get("type") != "SCALAR" or acc.get("componentType") not in (5121, 5123, 5125):
            self.fail("index-format", where, "Indices must be unsigned integer SCALAR")
            return
        if len(normals) != len(positions):
            self.fail("normal-count", where, "NORMAL count differs from POSITION count")
            return
        self.primitives += 1
        self.vertices += len(positions)
        pmin = [min(p[k] for p in positions) for k in range(3)]
        pmax = [max(p[k] for p in positions) for k in range(3)]
        for key, actual in (("min", pmin), ("max", pmax)):
            declared = accessors[position_id].get(key)
            if not finite_vector(declared, 3) or any(abs(a - b) > POSITION_EPS for a, b in zip(declared, actual)):
                self.fail("position-metadata", where, f"Actual POSITION {key} differs from accessor metadata", {"actual": actual, "declared": declared})
        for k in range(3):
            self.bounds_min[k] = min(self.bounds_min[k], pmin[k] + world[k])
            self.bounds_max[k] = max(self.bounds_max[k], pmax[k] + world[k])
        indices = [v[0] for v in index_values]
        if len(indices) % 3:
            self.fail("triangle-index-count", where, "Index count is not divisible by three")
            return
        bad_indices = [{"offset": i, "index": value} for i, value in enumerate(indices) if not 0 <= value < len(positions)]
        if bad_indices:
            self.fail("index-bounds", where, "Indices outside POSITION array", bad_indices)
            return
        faces = [tuple(indices[i:i + 3]) for i in range(0, len(indices), 3)]
        self.triangles += len(faces)
        unit_failures = [{"vertex": i, "length": length(n)} for i, n in enumerate(normals)
                         if abs(length(n) - 1.0) > NORMAL_EPS]
        if unit_failures:
            self.fail("unit-normals", where, "Normals are not unit length", unit_failures)
        used = set(indices)
        unused = sorted(set(range(len(positions))) - used)
        if unused:
            self.fail("unused-vertices", where, "POSITION data contains unreferenced vertices", unused)
        edges = defaultdict(list)
        vertex_faces = defaultdict(list)
        summed_normals = [[0.0] * 3 for _ in positions]
        group = list(range(len(positions)))

        def find(x):
            while group[x] != x:
                group[x] = group[group[x]]
                x = group[x]
            return x

        degenerates = []
        for fi, (a, b, c) in enumerate(faces):
            face_normal = cross(subtract(positions[b], positions[a]), subtract(positions[c], positions[a]))
            if len({a, b, c}) != 3 or length(face_normal) <= AREA_EPS:
                degenerates.append({"triangle": fi, "indices": [a, b, c], "twiceArea": length(face_normal)})
            group[find(b)] = find(a)
            group[find(c)] = find(a)
            for v in (a, b, c):
                vertex_faces[v].append(fi)
                for k in range(3):
                    summed_normals[v][k] += face_normal[k]
            for x, y in ((a, b), (b, c), (c, a)):
                edges[tuple(sorted((x, y)))].append((fi, x, y))
        if degenerates:
            self.fail("nondegenerate-triangles", where, "Zero-area or repeated-index triangles", degenerates)
        open_edges = [{"edge": edge, "incidentTriangles": [item[0] for item in uses]}
                      for edge, uses in edges.items() if len(uses) != 2]
        if open_edges:
            self.fail("watertight-indexed-edges", where, "Each index edge must have exactly two incident triangles", open_edges)
        flipped = [{"edge": edge, "incidentTriangles": [u[0] for u in uses]}
                   for edge, uses in edges.items() if len(uses) == 2 and uses[0][1:] != uses[1][1:][::-1]]
        if flipped:
            self.fail("oriented-edges", where, "Incident triangles traverse the same edge in the same direction", flipped)
        inward = [{"vertex": i, "normalDotGeometric": dot(normals[i], summed_normals[i])}
                  for i in used if length(summed_normals[i]) <= AREA_EPS or dot(normals[i], summed_normals[i]) <= 0]
        if inward:
            self.fail("outward-vertex-normals", where, "Vertex normals oppose or have undefined geometric orientation", inward)
        components = defaultdict(list)
        for fi, face in enumerate(faces):
            components[find(face[0])].append(fi)
        for ci, members in enumerate(components.values()):
            component_vertices = sorted({v for fi in members for v in faces[fi]})
            origin = positions[component_vertices[0]]
            volume = math.fsum(dot(subtract(positions[a], origin), cross(subtract(positions[b], origin), subtract(positions[c], origin))) / 6.0
                               for a, b, c in (faces[fi] for fi in members))
            shell_where = f"{where}/shell[{ci}]"
            self.shells.append({"location": shell_where, "triangles": len(members), "vertices": len(component_vertices), "signedVolumeM3": volume})
            if volume <= VOLUME_EPS:
                self.fail("positive-shell-volume", shell_where, f"Signed volume {volume:.12g} m^3 is not positive")
            coincident = defaultdict(list)
            for v in component_vertices:
                coincident[tuple(round(x, 7) for x in positions[v])].append(v)
            seams = []
            for cluster in coincident.values():
                if len(cluster) < 2:
                    continue
                first = cluster[0]
                for other in cluster[1:]:
                    if length(subtract(normals[first], normals[other])) > NORMAL_EPS:
                        seams.append({"vertices": [first, other], "position": positions[first], "normals": [normals[first], normals[other]]})
            if seams:
                self.fail("welded-normal-consistency", shell_where, "Coincident vertices within the indexed shell have split normals", seams)

    def execute(self):
        if not self.path.is_file():
            self.fail("file-present", relative(self.path), "Required GLB is missing")
            return self.result(None)
        data = self.path.read_bytes()
        try:
            glb = BinaryGLB(data)
            doc = glb.doc
            if doc.get("asset", {}).get("version") != "2.0":
                self.fail("gltf-version", "asset.version", "Expected glTF version 2.0")
            self.inspect_json(doc)
            for key in ("animations", "skins", "textures", "images", "samplers", "cameras"):
                if doc.get(key):
                    self.fail("prohibited-data", key, f"{key} are prohibited")
            for i in range(len(doc.get("accessors", []))):
                glb.accessor(i)
            self.materials(doc)
            world = self.hierarchy(doc)
            meshes = doc.get("meshes", [])
            used_meshes = set()
            for ni, node in enumerate(doc.get("nodes", [])):
                if "mesh" not in node:
                    continue
                mesh_id = node["mesh"]
                if not isinstance(mesh_id, int) or not 0 <= mesh_id < len(meshes):
                    self.fail("mesh-reference", node.get("name", str(ni)), f"Invalid mesh {mesh_id!r}")
                    continue
                used_meshes.add(mesh_id)
                mesh = meshes[mesh_id]
                if mesh.get("weights"):
                    self.fail("morph-weights", f"meshes[{mesh_id}]", "Mesh morph weights are prohibited")
                for pi, primitive in enumerate(mesh.get("primitives", [])):
                    where = f"{node.get('name', ni)}/mesh[{mesh_id}]/primitive[{pi}]"
                    self.primitive(glb, primitive, where, world[ni])
            if used_meshes != set(range(len(meshes))):
                self.fail("unreferenced-meshes", "meshes", "GLB contains meshes outside the scene hierarchy")
            if self.material_uses != set(range(len(doc.get("materials", [])))):
                self.fail("material-usage", "materials", "Every contract material must be used")
            if self.triangles > self.spec["maxTriangles"]:
                self.fail("triangle-budget", self.spec["id"], f"{self.triangles} triangles exceeds {self.spec['maxTriangles']}")
            if not self.triangles:
                self.fail("geometry-present", self.spec["id"], "No valid triangles")
            else:
                b = self.spec["bounds"]
                for key, actual in (("minY", self.bounds_min[1]), ("maxY", self.bounds_max[1])):
                    if not b[key][0] - POSITION_EPS <= actual <= b[key][1] + POSITION_EPS:
                        self.fail("world-bounds", self.spec["id"], f"Actual {key}={actual:.9g}, required range {b[key]}")
                for k, key in ((0, "halfWidthX"), (2, "halfDepthZ")):
                    if self.bounds_min[k] < -b[key] - POSITION_EPS or self.bounds_max[k] > b[key] + POSITION_EPS:
                        self.fail("world-bounds", self.spec["id"], f"Actual {'XZ'[k // 2]}={self.bounds_min[k]:.9g}..{self.bounds_max[k]:.9g}, limit +/-{b[key]}")
        except (InvalidGLB, ValueError, TypeError, KeyError, IndexError, struct.error) as exc:
            self.fail("binary-or-schema", relative(self.path), str(exc))
        return self.result(data)

    def result(self, data):
        return {"id": self.spec["id"], "file": relative(self.path),
                "sha256": hashlib.sha256(data).hexdigest() if data is not None else None,
                "bytes": len(data) if data is not None else 0,
                "status": "fail" if self.failures else "pass",
                "stats": {"triangles": self.triangles, "vertices": self.vertices,
                          "primitives": self.primitives, "closedShellCandidates": len(self.shells),
                          "worldMin": self.bounds_min if self.triangles else None,
                          "worldMax": self.bounds_max if self.triangles else None},
                "failureCount": len(self.failures), "failures": self.failures, "shells": self.shells}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", nargs="*", help="Optional contract model IDs; default is all 14")
    parser.add_argument("--output", type=Path, default=HERE / "validation.json")
    args = parser.parse_args()
    contract = json.loads((MODEL_DIR / "contract.json").read_text(encoding="utf-8"))
    specs = contract["models"]
    if args.models:
        unknown = set(args.models) - {s["id"] for s in specs}
        if unknown:
            parser.error(f"Unknown model IDs: {sorted(unknown)}")
        specs = [s for s in specs if s["id"] in args.models]
    results = [Audit(spec, contract, HERE / "glb" / spec["file"]).execute() for spec in specs]
    passing = sum(r["status"] == "pass" for r in results)
    report = {"generatedAt": datetime.now(timezone.utc).isoformat(),
              "audit": "Independent Python stdlib parser of actual embedded GLB data",
              "limitations": ["Separate closed shells may intentionally intersect.",
                              "No intersection, coplanar-overlap, minimum-thickness, gameplay-clearance, or animation-fit claim.",
                              "Topology uses original indices, without welding separate shells or closing boundaries.",
                              "Vertex normals must agree with outward local orientation; coincident positions are compared within each indexed shell."],
              "tolerances": {"positionMetadataAndBoundsM": POSITION_EPS,
                             "unitAndCoincidentNormal": NORMAL_EPS, "linearColor": COLOR_EPS,
                             "twiceTriangleAreaM2": AREA_EPS, "positiveVolumeM3": VOLUME_EPS,
                             "coincidentPositionDecimalPlaces": 7},
              "summary": {"models": len(results), "passed": passing, "failed": len(results) - passing,
                          "failureGroups": sum(r["failureCount"] for r in results),
                          "triangles": sum(r["stats"]["triangles"] for r in results),
                          "indexedShells": sum(r["stats"]["closedShellCandidates"] for r in results)},
              "models": results}
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    for result in results:
        print(f"{result['status'].upper()} {result['id']}: {result['stats']['triangles']} tris, "
              f"{result['stats']['closedShellCandidates']} indexed shells, {result['failureCount']} failure groups")
        for failure in result["failures"]:
            print(f"  {failure['check']}: {failure['location']}: {failure['message']}" +
                  (f" (count={failure['count']})" if "count" in failure else ""))
    print(f"REPORT {relative(args.output.resolve())}")
    return 0 if passing == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
