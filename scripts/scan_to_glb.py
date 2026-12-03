#!/usr/bin/env python3
"""Turn a coloured scan (PLY) into a light GLB in the repair app's frame.

Usage:
  python3 -I scripts/scan_to_glb.py <scan.ply> <transform.json> <out.glb> [--faces 120000]

- PLY: ASCII or binary little-endian, triangles, vertex x y z (mm) + red green blue (uchar).
- transform.json: {"matrix_mm": 4x4 row-major}, maps raw scan millimetres to the app frame
  in millimetres (see CLAUDE.md: X long axis, inlet/blower at -X; Y up; Z across).
  Optional "keep_boxes_mm": [[xmin,xmax,ymin,ymax,zmin,zmax], ...] keeps only triangles whose corners
  are all inside one of the boxes (trims loose cable ends that would poke through the casing).
  Optional "cut_cylinders_mm": [{"centre": [x,y,z], "axis": [ax,ay,az], "radius": r, "from": t0, "to": t1}, ...]
  removes triangles with a corner in that cylinder (e.g. the bushing + glow plug, shown as separate parts in the app).
  Optional "cut_tubes_mm": [{"points": [[x,y,z], ...], "radius": r}, ...] removes triangles with a corner within r of
  that path (wires that the app redraws as flexible tubes). With "colour": "red" or "light" and "colour_radius": R,
  points of that wire colour within R of the path are cut too (wire edges the plain radius misses).
  After the cuts, loose scraps under 400 vertices are dropped.
  Optional "recolour_blue": [{"box_mm": [xmin,xmax,ymin,ymax,zmin,zmax], "to": [r,g,b]}, ...] turns blue points
  (e.g. tape or marker between the fins) inside the box into that colour, keeping their light and shade.
- Output: glTF metres, vertex colours, simplified with quadric decimation.

Needs: numpy, scipy, fast-simplification   (pip install numpy scipy fast-simplification)
"""
import argparse, json, struct
from pathlib import Path
import numpy as np


def read_ply(path):
    with open(path, 'rb') as f:
        fmt, nv, nf, vprops, in_vertex = None, 0, 0, [], False
        while True:
            line = f.readline().decode('ascii', 'replace').strip()
            if line.startswith('format'): fmt = line.split()[1]
            elif line.startswith('element vertex'): nv, in_vertex = int(line.split()[-1]), True
            elif line.startswith('element face'): nf, in_vertex = int(line.split()[-1]), False
            elif line.startswith('property') and in_vertex: vprops.append(line.split()[1:])
            elif line == 'end_header': break
        names = [p[-1] for p in vprops]
        need = ['x', 'y', 'z', 'red', 'green', 'blue']
        if not all(n in names for n in need): raise SystemExit(f'PLY needs {need}, has {names}')
        if fmt == 'ascii':
            V = np.loadtxt(f, max_rows=nv, dtype=np.float64, ndmin=2)
            Fr = np.loadtxt(f, max_rows=nf, dtype=np.int64, ndmin=2)
            if not (Fr[:, 0] == 3).all(): raise SystemExit('only triangle faces are supported')
            F = Fr[:, 1:4]; cols = {n: V[:, i] for i, n in enumerate(names)}
        elif fmt == 'binary_little_endian':
            tmap = {'float': 'f4', 'float32': 'f4', 'double': 'f8', 'uchar': 'u1', 'uint8': 'u1', 'char': 'i1',
                    'short': 'i2', 'ushort': 'u2', 'int': 'i4', 'int32': 'i4', 'uint': 'u4', 'uint32': 'u4'}
            vdt = np.dtype([(p[-1], '<' + tmap[p[0]]) for p in vprops])
            vr = np.frombuffer(f.read(vdt.itemsize * nv), vdt, nv)
            cols = {n: vr[n].astype(np.float64) for n in names}
            # faces assumed "property list uchar int vertex_indices" (what scanner apps write)
            fdt = np.dtype([('n', 'u1'), ('i', '<i4', 3)])
            fr = np.frombuffer(f.read(fdt.itemsize * nf), fdt, nf)
            if not (fr['n'] == 3).all(): raise SystemExit('only triangle faces are supported')
            F = fr['i'].astype(np.int64)
        else:
            raise SystemExit(f'unsupported PLY format {fmt}')
    P = np.c_[cols['x'], cols['y'], cols['z']]
    C = np.c_[cols['red'], cols['green'], cols['blue']].clip(0, 255).astype(np.uint8)
    return P, C, F


def drop_small_pieces(P, C, F, min_verts=2000):
    import scipy.sparse as sp
    from scipy.sparse.csgraph import connected_components
    n = len(P)
    A = sp.coo_matrix((np.ones(F.size), (F.ravel(), np.roll(F, 1, 1).ravel())), shape=(n, n))
    _, lab = connected_components(A, directed=False)
    keep = (np.bincount(lab) >= min_verts)[lab]
    remap = -np.ones(n, np.int64); remap[keep] = np.arange(keep.sum())
    F2 = remap[F]; F2 = F2[(F2 >= 0).all(1)]
    return P[keep], C[keep], F2, int((~keep).sum())


def simplify(P, C, F, faces):
    import fast_simplification as fs
    from scipy.spatial import cKDTree
    if len(F) <= faces: return P, C, F
    P2, F2 = fs.simplify(P.astype(np.float32), F.astype(np.int32), target_reduction=1 - faces / len(F), agg=7)
    _, nn = cKDTree(P).query(P2, k=8)                         # colour from the nearest original points
    C2 = C[nn].astype(float).mean(1).round().astype(np.uint8)
    return P2.astype(np.float64), C2, F2.astype(np.int64)


def write_glb(path, V, F, C, name):
    V = np.asarray(V, np.float32); F = np.asarray(F, np.uint32)
    N = np.zeros_like(V); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    for k in range(3): np.add.at(N, F[:, k], fn)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; N = N.astype(np.float32)
    # glTF vertex colours are linear; scanner colours are sRGB. Store as 16-bit so dark tones survive.
    c = np.asarray(C, np.float64) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    Cn = np.hstack([np.round(lin * 65535), np.full((len(V), 1), 65535)]).astype(np.uint16)
    parts = [V.tobytes(), N.tobytes(), Cn.tobytes(), F.tobytes()]
    views, off = [], 0
    for i, p in enumerate(parts):
        views.append({"buffer": 0, "byteOffset": off, "byteLength": len(p), "target": 34963 if i == 3 else 34962}); off += len(p)
    blob = b''.join(parts)
    g = {"asset": {"version": "2.0", "generator": "scan_to_glb.py"}, "scene": 0, "scenes": [{"nodes": [0]}],
         "nodes": [{"mesh": 0, "name": name}],
         "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "COLOR_0": 2}, "indices": 3, "material": 0}]}],
         "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0.05, "roughnessFactor": 0.7}, "doubleSided": True}],
         "buffers": [{"byteLength": len(blob)}], "bufferViews": views,
         "accessors": [{"bufferView": 0, "componentType": 5126, "count": len(V), "type": "VEC3", "min": V.min(0).tolist(), "max": V.max(0).tolist()},
                       {"bufferView": 1, "componentType": 5126, "count": len(V), "type": "VEC3"},
                       {"bufferView": 2, "componentType": 5123, "normalized": True, "count": len(V), "type": "VEC4"},
                       {"bufferView": 3, "componentType": 5125, "count": F.size, "type": "SCALAR"}]}
    j = json.dumps(g).encode(); j += b' ' * ((4 - len(j) % 4) % 4); blob += b'\0' * ((4 - len(blob) % 4) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(blob)))
        f.write(struct.pack('<II', len(j), 0x4E4F534A)); f.write(j)
        f.write(struct.pack('<II', len(blob), 0x004E4942)); f.write(blob)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('ply'); ap.add_argument('transform'); ap.add_argument('out')
    ap.add_argument('--faces', type=int, default=120000, help='target triangle count (default 120000)')
    a = ap.parse_args()
    P, C, F = read_ply(a.ply)
    print(f'read {len(P)} vertices, {len(F)} triangles')
    P, C, F, dropped = drop_small_pieces(P, C, F)
    if dropped: print(f'dropped {dropped} vertices in small loose pieces')
    M = np.array(json.loads(Path(a.transform).read_text())['matrix_mm'], float)
    P = P @ M[:3, :3].T + M[:3, 3]
    for tb in json.loads(Path(a.transform).read_text()).get('cut_tubes_mm', []):
        from scipy.spatial import cKDTree
        L = np.array(tb['points'], float); dense = [L[0]]
        for p0, p1 in zip(L[:-1], L[1:]):
            n = max(1, int(np.linalg.norm(p1 - p0) / 0.5)); dense += [p0 + (p1 - p0) * (i / n) for i in range(1, n + 1)]
        R = max(tb['radius'], tb.get('colour_radius', 0))
        dist = cKDTree(np.array(dense)).query(P, distance_upper_bound=R)[0]
        near = dist < tb['radius']
        if tb.get('colour'):
            c = C.astype(float); lum = c.mean(1); sat = c.max(1) - c.min(1)
            like = {'red': (c[:, 0] > 70) & (c[:, 0] - c[:, 1] > 35) & (c[:, 0] - c[:, 2] > 30),
                    'light': (lum > 140) & (sat < 45)}[tb['colour']]
            near |= like & (dist < R)
        n0 = len(F); F = F[~near[F].any(1)]
        used = np.unique(F); remap = -np.ones(len(P), np.int64); remap[used] = np.arange(len(used))
        P, C, F = P[used], C[used], remap[F]
        print(f'cut {n0 - len(F)} triangles along a {len(L)}-point wire path')
    for rc in json.loads(Path(a.transform).read_text()).get('recolour_blue', []):
        x0, x1, y0, y1, z0, z1 = rc['box_mm']
        inbox = (P[:, 0] >= x0) & (P[:, 0] <= x1) & (P[:, 1] >= y0) & (P[:, 1] <= y1) & (P[:, 2] >= z0) & (P[:, 2] <= z1)
        c = C.astype(float); blue = inbox & (c[:, 2] > c[:, 0] + 30) & (c[:, 2] > c[:, 1] + 5)
        if blue.any():
            lum = c[blue].mean(1); shade = np.clip(lum / np.median(lum), 0.7, 1.3)   # keep light and shade
            C = C.copy(); C[blue] = np.clip(np.outer(shade, rc['to']), 0, 255).astype(np.uint8)
        print(f'recoloured {int(blue.sum())} blue points to {rc["to"]}')
    boxes = json.loads(Path(a.transform).read_text()).get('keep_boxes_mm')
    if boxes:
        inside = np.zeros((len(F), 3), bool)
        for x0, x1, y0, y1, z0, z1 in boxes:
            v = (P[:, 0] >= x0) & (P[:, 0] <= x1) & (P[:, 1] >= y0) & (P[:, 1] <= y1) & (P[:, 2] >= z0) & (P[:, 2] <= z1)
            inside |= v[F]
        n0 = len(F); F = F[inside.all(1)]
        used = np.unique(F); remap = -np.ones(len(P), np.int64); remap[used] = np.arange(len(used))
        P, C, F = P[used], C[used], remap[F]
        print(f'trimmed {n0 - len(F)} triangles outside the keep boxes')
    for cyl in json.loads(Path(a.transform).read_text()).get('cut_cylinders_mm', []):
        c0 = np.array(cyl['centre'], float); ax = np.array(cyl['axis'], float); ax /= np.linalg.norm(ax)
        t = (P - c0) @ ax; radial = np.linalg.norm((P - c0) - np.outer(t, ax), axis=1)
        inside = (radial < cyl['radius']) & (t > cyl['from']) & (t < cyl['to'])
        n0 = len(F); F = F[~inside[F].any(1)]
        used = np.unique(F); remap = -np.ones(len(P), np.int64); remap[used] = np.arange(len(used))
        P, C, F = P[used], C[used], remap[F]
        print(f'cut {n0 - len(F)} triangles in cylinder at {cyl["centre"]}')
    P, C, F, dropped = drop_small_pieces(P, C, F, min_verts=400)
    if dropped: print(f'dropped {dropped} vertices in scraps left by the cuts')
    P, C, F = simplify(P, C, F, a.faces)
    write_glb(a.out, P / 1000.0, F, C, Path(a.out).stem)
    print(f'wrote {a.out}: {len(F)} triangles, {Path(a.out).stat().st_size / 1e6:.1f} MB; '
          f'bbox mm {P.min(0).round(1).tolist()} .. {P.max(0).round(1).tolist()}')


if __name__ == '__main__':
    main()
