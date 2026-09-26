"""Contract glTF binary I/O for the model converter (tools/model-convert), plain Python + numpy.

read_contract(path): a drop-in contract file (design/models/README.md) as world-space triangles with the
contract node and material of every face (the selftest's ground truth, the weapon reference).
write_contract(path, ...): the converter's output: the contract's nodes (translation only), one mesh per joint
node with one primitive per material (POSITION with min/max, NORMAL, indices), the contract's materials.
"""
import json
import struct

import numpy as np

_COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
_SIZE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def _parse(data):
    if data[:4] != b"glTF":
        raise ValueError("not a .glb")
    jlen = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + jlen].decode("utf8"))
    b0 = 20 + jlen
    bin_chunk = b""
    if b0 + 8 <= len(data):
        blen = struct.unpack_from("<I", data, b0)[0]
        bin_chunk = data[b0 + 8:b0 + 8 + blen]
    return doc, bin_chunk


def _accessor(doc, bin_chunk, index):
    a = doc["accessors"][index]
    view = doc["bufferViews"][a["bufferView"]]
    dt = np.dtype(_COMP[a["componentType"]])
    n = _SIZE[a["type"]]
    stride = view.get("byteStride") or dt.itemsize * n
    base = view.get("byteOffset", 0) + a.get("byteOffset", 0)
    if stride == dt.itemsize * n:
        arr = np.frombuffer(bin_chunk, dtype=dt, count=a["count"] * n, offset=base).copy()
    else:
        arr = np.empty(a["count"] * n, dt)
        for i in range(a["count"]):
            arr[i * n:(i + 1) * n] = np.frombuffer(bin_chunk, dtype=dt, count=n, offset=base + i * stride)
    return arr.reshape(a["count"], n) if n > 1 else arr


def read_contract(path):
    """World-space triangles of a contract file: V (n,3), F (m,3), face_node / face_mat (m,) indices into
    node_names / mat_names, plus node world positions."""
    with open(path, "rb") as fh:
        doc, bin_chunk = _parse(fh.read())
    nodes = doc.get("nodes", [])
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent[c] = i
    world = {}

    def wpos(i):
        if i in world:
            return world[i]
        t = np.array(nodes[i].get("translation", [0, 0, 0]), float)
        w = t + (wpos(parent[i]) if i in parent else 0)
        world[i] = w
        return w

    names = [n.get("name", f"#{i}") for i, n in enumerate(nodes)]
    mats = doc.get("materials", [])
    mat_names = [m.get("name", f"#{i}") for i, m in enumerate(mats)]
    Vs, Fs, fn, fm = [], [], [], []
    off = 0
    for i, n in enumerate(nodes):
        if "mesh" not in n:
            continue
        w = wpos(i)
        for p in doc["meshes"][n["mesh"]]["primitives"]:
            P = _accessor(doc, bin_chunk, p["attributes"]["POSITION"]).astype(float) + w
            idx = _accessor(doc, bin_chunk, p["indices"]).astype(np.int64).reshape(-1, 3) if "indices" in p else np.arange(len(P)).reshape(-1, 3)
            Vs.append(P)
            Fs.append(idx + off)
            off += len(P)
            fn.append(np.full(len(idx), i))
            fm.append(np.full(len(idx), p.get("material", -1)))
    return {
        "V": np.concatenate(Vs) if Vs else np.zeros((0, 3)),
        "F": np.concatenate(Fs) if Fs else np.zeros((0, 3), np.int64),
        "face_node": np.concatenate(fn) if fn else np.zeros(0, int),
        "face_mat": np.concatenate(fm) if fm else np.zeros(0, int),
        "node_names": names,
        "node_world": {names[i]: wpos(i) for i in range(len(nodes))},
        "mat_names": mat_names,
        "materials": mats,
    }


def write_contract(path, nodes, materials, parts, generator="HackNSlash tools/model-convert"):
    """nodes: [{name, parent, t}] in contract order; materials: [{name, linear, metallic, roughness, emissive}];
    parts: {node_name: [(material_index, V_local (n,3), N (n,3), F (m,3))]} with V relative to the node."""
    blob = bytearray()
    views, accessors, meshes = [], [], []

    def push(arr, target):
        while len(blob) % 4:
            blob.append(0)
        off = len(blob)
        raw = np.ascontiguousarray(arr).tobytes()
        blob.extend(raw)
        views.append({"buffer": 0, "byteOffset": off, "byteLength": len(raw), "target": target})
        return len(views) - 1

    index = {n["name"]: i for i, n in enumerate(nodes)}
    out_nodes = []
    for n in nodes:
        node = {"name": n["name"]}
        if any(abs(x) > 0 for x in n["t"]):
            node["translation"] = [float(x) for x in n["t"]]
        kids = [index[c["name"]] for c in nodes if c["parent"] == n["name"]]
        if kids:
            node["children"] = kids
        prims = []
        for mat, V, N, F in parts.get(n["name"], []):
            if len(F) == 0:
                continue
            V = np.asarray(V, np.float32)
            N = np.asarray(N, np.float32)
            F = np.asarray(F)
            accessors.append({"bufferView": push(V, 34962), "componentType": 5126, "count": len(V), "type": "VEC3",
                              "min": [float(x) for x in V.min(0)], "max": [float(x) for x in V.max(0)]})
            pa = len(accessors) - 1
            accessors.append({"bufferView": push(N, 34962), "componentType": 5126, "count": len(N), "type": "VEC3"})
            na = len(accessors) - 1
            big = len(V) > 65535
            idx = F.astype(np.uint32 if big else np.uint16).ravel()
            accessors.append({"bufferView": push(idx, 34963), "componentType": 5125 if big else 5123, "count": int(idx.size), "type": "SCALAR"})
            prims.append({"attributes": {"POSITION": pa, "NORMAL": na}, "indices": len(accessors) - 1, "material": int(mat), "mode": 4})
        if prims:
            node["mesh"] = len(meshes)
            meshes.append({"name": n["name"] + "_geometry", "primitives": prims})
        out_nodes.append(node)
    mats = []
    for m in materials:
        mat = {"name": m["name"], "pbrMetallicRoughness": {"baseColorFactor": [float(x) for x in m["linear"]] + [1.0],
                                                            "metallicFactor": float(m["metallic"]), "roughnessFactor": float(m["roughness"])}}
        if m.get("emissive"):
            mat["emissiveFactor"] = [float(x) for x in m["linear"]]
        mats.append(mat)
    doc = {"asset": {"version": "2.0", "generator": generator}, "scene": 0,
           "scenes": [{"nodes": [index[n["name"]] for n in nodes if n["parent"] is None]}],
           "nodes": out_nodes, "meshes": meshes, "materials": mats, "accessors": accessors, "bufferViews": views,
           "buffers": [{"byteLength": len(blob)}]}
    js = json.dumps(doc, separators=(",", ":")).encode("utf8")
    js += b" " * ((-len(js)) % 4)
    while len(blob) % 4:
        blob.append(0)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)) + struct.pack("<II", len(js), 0x4E4F534A) + js \
        + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
    with open(path, "wb") as fh:
        fh.write(out)
    return len(out)
