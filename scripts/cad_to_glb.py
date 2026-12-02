#!/usr/bin/env python3
"""Convert the AIR-2D CAD 3MF into one GLB per part, in the repair app's frame.

Usage: python3 -I cad_to_glb.py <Air_2D_with_grilles_and_one_of_the_hooks...3mf> <out_dir>

Frame (glTF metres, Y up):
  X = (cad_y + 239.25) / 1000   heater long axis; inlet/blower end at -X, outlet at +X
  Y = (cad_z + 95.0)   / 1000   up; mounting flange and spigots point to -Y
  Z =  cad_x           / 1000   across the heater
The first prototype used 1 scene unit = 10 mm (cm); multiply by 100 to match it.
Only needs numpy.
"""
import sys, json, struct, zipfile, xml.etree.ElementTree as ET
from pathlib import Path
import numpy as np

NS = {'c': 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'}
# object id in the 3MF -> part name
PARTS = {'1': 'casing_upper', '11': 'casing_lower', '3': 'grille_inlet', '5': 'grille_outlet', '7': 'mounting_flange', '9': 'hook'}
COLOURS = {'casing_upper': (0.54, 0.55, 0.56, 1), 'casing_lower': (0.54, 0.55, 0.56, 1), 'grille_inlet': (0.11, 0.11, 0.11, 1),
           'grille_outlet': (0.11, 0.11, 0.11, 1), 'mounting_flange': (0.16, 0.16, 0.16, 1), 'hook': (0.16, 0.16, 0.16, 1)}
X_MID, Y_MID = 0.25, -239.0   # casing mid-planes in CAD mm, used to mirror the one placed hook to all four corners

def to_app(v):
    return np.stack([(v[:, 1] + 239.25) / 1000, (v[:, 2] + 95.0) / 1000, v[:, 0] / 1000], 1)

def write_glb(path, V, F, colour):
    V = V.astype(np.float32); F = F.astype(np.uint32)
    N = np.zeros_like(V); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    for k in range(3): np.add.at(N, F[:, k], fn)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; N = N.astype(np.float32)
    parts = [V.tobytes(), N.tobytes(), F.tobytes()]
    offs = [0, len(parts[0]), len(parts[0]) + len(parts[1])]; blob = b''.join(parts)
    g = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": path.stem}],
         "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "material": 0}]}],
         "materials": [{"pbrMetallicRoughness": {"baseColorFactor": list(colour), "metallicFactor": 0.05, "roughnessFactor": 0.6}, "doubleSided": True}],
         "buffers": [{"byteLength": len(blob)}],
         "bufferViews": [{"buffer": 0, "byteOffset": offs[0], "byteLength": len(parts[0]), "target": 34962},
                         {"buffer": 0, "byteOffset": offs[1], "byteLength": len(parts[1]), "target": 34962},
                         {"buffer": 0, "byteOffset": offs[2], "byteLength": len(parts[2]), "target": 34963}],
         "accessors": [{"bufferView": 0, "componentType": 5126, "count": len(V), "type": "VEC3", "min": V.min(0).tolist(), "max": V.max(0).tolist()},
                       {"bufferView": 1, "componentType": 5126, "count": len(V), "type": "VEC3"},
                       {"bufferView": 2, "componentType": 5125, "count": F.size, "type": "SCALAR"}]}
    j = json.dumps(g).encode(); j += b' ' * ((4 - len(j) % 4) % 4); blob += b'\0' * ((4 - len(blob) % 4) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(blob)))
        f.write(struct.pack('<II', len(j), 0x4E4F534A)); f.write(j)
        f.write(struct.pack('<II', len(blob), 0x004E4942)); f.write(blob)

def main(src, out):
    out = Path(out); out.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(src) as z: root = ET.fromstring(z.read('3D/3dmodel.model'))
    meta = {}
    for o in root.find('c:resources', NS).findall('c:object', NS):
        oid = o.get('id'); name = PARTS.get(oid)
        if not name: print('skipping unknown object', oid); continue
        m = o.find('c:mesh', NS)
        v = np.array([[float(e.get(a)) for a in 'xyz'] for e in m.find('c:vertices', NS)])
        t = np.array([[int(e.get(a)) for a in ('v1', 'v2', 'v3')] for e in m.find('c:triangles', NS)])
        if name != 'hook':
            write_glb(out / f'{name}.glb', to_app(v), t, COLOURS[name]); meta[name] = {'triangles': len(t)}; continue
        # one hook is placed in CAD (outlet end, +x side); mirror it to the other three corners
        for i, (mx, my) in enumerate([(0, 0), (1, 0), (0, 1), (1, 1)]):
            w = v.copy(); tt = t.copy()
            if mx: w[:, 0] = 2 * X_MID - w[:, 0]
            if my: w[:, 1] = 2 * Y_MID - w[:, 1]
            if (mx + my) % 2: tt = tt[:, [0, 2, 1]]   # keep normals pointing out after an odd mirror
            P = to_app(w); c = P.mean(0)
            d = np.array([c[0] - np.sign(c[0]) * 0.110, 0, c[2]]); d /= np.linalg.norm(d)   # slide-off direction
            write_glb(out / f'hook_{i + 1}.glb', P, tt, COLOURS['hook'])
            meta[f'hook_{i + 1}'] = {'triangles': len(tt), 'centre_m': c.round(4).tolist(), 'remove_dir': d.round(3).tolist()}
    (out / 'parts.json').write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))

if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
