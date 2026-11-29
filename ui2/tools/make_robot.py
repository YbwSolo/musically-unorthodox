#!/usr/bin/env python3
"""Writes the placeholder robot for MU 2.0: ui2/public/models/mu-bot.glb.

This is a stand-in until the real character arrives from Blender. It is deliberately simple, but it is a real
rigged model: one skinned mesh on a 15-joint skeleton, physically based materials and nine animation clips, so
the plugin loads, blends and lights it through exactly the path the real one will take.

The contract the real model has to meet is in ui2/README.md (clip names, the "Head" and "Antenna" joints, the
"Visor" mesh). Run:  python3 ui2/tools/make_robot.py
"""
import json, math, os, struct

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "models", "mu-bot.glb")

# ---------------------------------------------------------------- skeleton (bind pose: world positions, no rotation)
JOINTS = [
    ("Hips", None, (0.0, 0.55, 0.0)),
    ("Spine", "Hips", (0.0, 0.62, 0.0)),
    ("Chest", "Spine", (0.0, 0.80, 0.0)),
    ("Neck", "Chest", (0.0, 1.02, 0.0)),
    ("Head", "Neck", (0.0, 1.08, 0.0)),
    ("Antenna", "Head", (0.0, 1.40, 0.0)),
    ("ShoulderL", "Chest", (0.27, 0.95, 0.0)),
    ("ElbowL", "ShoulderL", (0.30, 0.74, 0.0)),
    ("HandL", "ElbowL", (0.30, 0.53, 0.0)),
    ("ShoulderR", "Chest", (-0.27, 0.95, 0.0)),
    ("ElbowR", "ShoulderR", (-0.30, 0.74, 0.0)),
    ("HandR", "ElbowR", (-0.30, 0.53, 0.0)),
    ("LegL", "Hips", (0.11, 0.48, 0.0)),
    ("FootL", "LegL", (0.11, 0.10, 0.0)),
    ("LegR", "Hips", (-0.11, 0.48, 0.0)),
    ("FootR", "LegR", (-0.11, 0.10, 0.0)),
]
JI = {name: i for i, (name, _, _) in enumerate(JOINTS)}
JPOS = {name: pos for name, _, pos in JOINTS}

# ---------------------------------------------------------------- geometry helpers
def norm(v):
    l = math.sqrt(sum(c * c for c in v)) or 1.0
    return tuple(c / l for c in v)

def rounded_box(size, centre, radius, n=6):
    """A box with rounded edges: a subdivided cube whose surface is pushed out from a smaller inner box."""
    hx, hy, hz = (s / 2 for s in size)
    r = min(radius, hx, hy, hz)
    inner = (hx - r, hy - r, hz - r)
    verts, normals, tris = [], [], []
    for axis in range(3):
        for sign in (-1, 1):
            base = len(verts)
            u_axis, v_axis = [(1, 2), (2, 0), (0, 1)][axis]
            h = (hx, hy, hz)
            for i in range(n + 1):
                for j in range(n + 1):
                    p = [0.0, 0.0, 0.0]
                    p[axis] = sign * h[axis]
                    p[u_axis] = (-1 + 2 * i / n) * h[u_axis]
                    p[v_axis] = (-1 + 2 * j / n) * h[v_axis]
                    c = [max(-inner[k], min(inner[k], p[k])) for k in range(3)]
                    d = norm([p[k] - c[k] for k in range(3)])
                    verts.append(tuple(c[k] + d[k] * r + centre[k] for k in range(3)))
                    normals.append(d)
            for i in range(n):
                for j in range(n):
                    a = base + i * (n + 1) + j
                    b, c2, d2 = a + 1, a + (n + 1), a + (n + 1) + 1
                    if sign > 0: tris += [(a, c2, b), (b, c2, d2)]
                    else: tris += [(a, b, c2), (b, d2, c2)]
    return verts, normals, tris

def basis(axis):
    a = norm(axis)
    helper = (1.0, 0.0, 0.0) if abs(a[0]) < 0.9 else (0.0, 1.0, 0.0)
    u = norm((a[1] * helper[2] - a[2] * helper[1], a[2] * helper[0] - a[0] * helper[2], a[0] * helper[1] - a[1] * helper[0]))
    v = (a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0])
    return a, u, v

def cylinder(p0, p1, r0, r1=None, seg=20):
    """A capped cylinder (or cone section) from p0 to p1."""
    r1 = r0 if r1 is None else r1
    axis = tuple(p1[k] - p0[k] for k in range(3))
    a, u, v = basis(axis)
    verts, normals, tris = [], [], []
    for end, (p, r) in enumerate(((p0, r0), (p1, r1))):
        for s in range(seg):
            t = 2 * math.pi * s / seg
            d = tuple(u[k] * math.cos(t) + v[k] * math.sin(t) for k in range(3))
            verts.append(tuple(p[k] + d[k] * r for k in range(3)))
            normals.append(d)
    for s in range(seg):
        n = (s + 1) % seg
        tris += [(s, n, seg + s), (n, seg + n, seg + s)]
    for end, (p, r, sign) in enumerate(((p0, r0, -1), (p1, r1, 1))):
        centre = len(verts)
        verts.append(p); normals.append(tuple(sign * c for c in a))
        ring = len(verts)
        for s in range(seg):
            t = 2 * math.pi * s / seg
            d = tuple(u[k] * math.cos(t) + v[k] * math.sin(t) for k in range(3))
            verts.append(tuple(p[k] + d[k] * r for k in range(3)))
            normals.append(tuple(sign * c for c in a))
        for s in range(seg):
            n = (s + 1) % seg
            tris.append((centre, ring + s, ring + n) if sign > 0 else (centre, ring + n, ring + s))
    return verts, normals, tris

def sphere(centre, r, seg=18, rings=12):
    verts, normals, tris = [], [], []
    for i in range(rings + 1):
        phi = math.pi * i / rings
        for j in range(seg + 1):
            th = 2 * math.pi * j / seg
            d = (math.sin(phi) * math.cos(th), math.cos(phi), math.sin(phi) * math.sin(th))
            verts.append(tuple(centre[k] + d[k] * r for k in range(3)))
            normals.append(d)
    for i in range(rings):
        for j in range(seg):
            a = i * (seg + 1) + j
            b, c, d = a + 1, a + seg + 1, a + seg + 2
            tris += [(a, b, c), (b, d, c)]
    return verts, normals, tris

def fix_winding(verts, normals, tris):
    """Makes every triangle face the way its normals point, so the helpers above need not be careful."""
    out = []
    for a, b, c in tris:
        e1 = tuple(verts[b][k] - verts[a][k] for k in range(3))
        e2 = tuple(verts[c][k] - verts[a][k] for k in range(3))
        fn = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
        n = tuple(normals[a][k] + normals[b][k] + normals[c][k] for k in range(3))
        out.append((a, b, c) if sum(fn[k] * n[k] for k in range(3)) >= 0 else (a, c, b))
    return out

# ---------------------------------------------------------------- the robot's parts: (material, joint, geometry)
Y, K, C, G = "yellow", "black", "chrome", "glow"
PARTS = []
def part(mat, joint, geo): PARTS.append((mat, joint, geo))

part(K, "Hips", rounded_box((0.32, 0.13, 0.22), (0, 0.515, 0), 0.05))
part(C, "Spine", cylinder((0, 0.56, 0), (0, 0.68, 0), 0.085))
part(Y, "Chest", rounded_box((0.44, 0.36, 0.28), (0, 0.83, 0), 0.09))
part(K, "Chest", rounded_box((0.26, 0.17, 0.03), (0, 0.84, 0.136), 0.012))            # chest plate
part(C, "Chest", cylinder((0.07, 0.775, 0.150), (0.07, 0.775, 0.158), 0.012))        # two small screws on the plate
part(C, "Chest", cylinder((-0.07, 0.775, 0.150), (-0.07, 0.775, 0.158), 0.012))
part(C, "Neck", cylinder((0, 0.99, 0), (0, 1.09, 0), 0.05))
part(Y, "Head", rounded_box((0.50, 0.33, 0.36), (0, 1.25, 0), 0.10))
part(K, "Head", rounded_box((0.42, 0.19, 0.04), (0, 1.25, 0.168), 0.03))              # the visor's frame
part(K, "Head", cylinder((0.245, 1.25, 0), (0.285, 1.25, 0), 0.07, seg=24))           # ear caps
part(K, "Head", cylinder((-0.245, 1.25, 0), (-0.285, 1.25, 0), 0.07, seg=24))
part(C, "Head", cylinder((0.285, 1.25, 0), (0.295, 1.25, 0), 0.035))
part(C, "Head", cylinder((-0.285, 1.25, 0), (-0.295, 1.25, 0), 0.035))
part(K, "Head", cylinder((0, 1.41, 0), (0, 1.425, 0), 0.04))                          # antenna base
part(C, "Antenna", cylinder((0, 1.42, 0), (0, 1.56, 0), 0.011, seg=10))
part(G, "Antenna", sphere((0, 1.585, 0), 0.032))
for side, s in (("L", 1), ("R", -1)):
    sh, el, ha = JPOS["Shoulder" + side], JPOS["Elbow" + side], JPOS["Hand" + side]
    part(C, "Shoulder" + side, sphere(sh, 0.062))
    part(Y, "Shoulder" + side, cylinder(sh, el, 0.046, 0.042))
    part(C, "Elbow" + side, sphere(el, 0.046))
    part(K, "Elbow" + side, cylinder(el, (ha[0], ha[1] + 0.03, ha[2]), 0.044, 0.052))
    part(Y, "Hand" + side, sphere((ha[0], ha[1] - 0.01, ha[2]), 0.066))
    lg, ft = JPOS["Leg" + side], JPOS["Foot" + side]
    part(K, "Leg" + side, cylinder(lg, (ft[0], ft[1] + 0.02, ft[2]), 0.052, 0.058))
    part(C, "Leg" + side, sphere(lg, 0.06))
    part(Y, "Foot" + side, rounded_box((0.15, 0.09, 0.24), (ft[0], 0.047, 0.035), 0.04))

MATERIALS = {
    #          colour (linear)            metal rough  emissive
    "yellow": ((0.965, 0.885, 0.004, 1.0), 0.25, 0.34, (0, 0, 0)),
    "black":  ((0.012, 0.012, 0.014, 1.0), 0.55, 0.42, (0, 0, 0)),
    "chrome": ((0.78, 0.78, 0.80, 1.0),    1.0,  0.16, (0, 0, 0)),
    "glow":   ((0.10, 0.09, 0.0, 1.0),     0.0,  0.5,  (1.0, 0.90, 0.05)),
    "visor":  ((0.0, 0.0, 0.0, 1.0),       0.0,  0.25, (1.0, 1.0, 1.0)),
    "chest":  ((0.0, 0.0, 0.0, 1.0),       0.0,  0.25, (1.0, 1.0, 1.0)),
}
MAT_ORDER = ["yellow", "black", "chrome", "glow", "visor", "chest"]

# ---------------------------------------------------------------- animation
def q_mul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)

def q_euler(deg):
    """Rotation about X, then Y, then Z (degrees), as a quaternion (x, y, z, w)."""
    hx, hy, hz = (math.radians(d) / 2 for d in deg)
    qx = (math.sin(hx), 0, 0, math.cos(hx)); qy = (0, math.sin(hy), 0, math.cos(hy)); qz = (0, 0, math.sin(hz), math.cos(hz))
    return q_mul(qz, q_mul(qy, qx))

TAU = 2 * math.pi
def ease(x): x = max(0.0, min(1.0, x)); return x * x * (3 - 2 * x)
def window(t, length, edge):          # 0 at both ends, 1 in the middle
    return ease(t / edge) * ease((length - t) / edge)

def breathe(t, depth=1.0):
    w = TAU * t / 4.0
    return {
        "Hips": {"pos": (0, 0.006 * depth * math.sin(w), 0)},
        "Chest": {"rot": (1.2 * depth * math.sin(w), 0, 0)},
        "Head": {"rot": (1.0 * depth * math.sin(w - 0.6), 0, 0)},
        "ShoulderL": {"rot": (0, 0, 6 + 2 * depth * math.sin(w))},
        "ShoulderR": {"rot": (0, 0, -6 - 2 * depth * math.sin(w))},
        "ElbowL": {"rot": (-8, 0, 0)}, "ElbowR": {"rot": (-8, 0, 0)},
        "Antenna": {"rot": (0, 0, 3 * depth * math.sin(2 * w))},
    }

def add(pose, joint, rot=(0, 0, 0), pos=(0, 0, 0)):
    cur = pose.setdefault(joint, {})
    r = cur.get("rot", (0, 0, 0)); p = cur.get("pos", (0, 0, 0))
    cur["rot"] = tuple(r[k] + rot[k] for k in range(3)); cur["pos"] = tuple(p[k] + pos[k] for k in range(3))
    return pose

def idle(t): return breathe(t)

def idle_look(t):
    p = breathe(t)
    turn = math.sin(TAU * t / 6.0)
    add(p, "Head", (0, 30 * turn, 4 * math.sin(TAU * t / 3.0)))
    add(p, "Chest", (0, 8 * turn, 0))
    add(p, "Antenna", (0, 0, -6 * turn))
    return p

def idle_stretch(t):
    p = breathe(t, 0.5); b = window(t, 4.0, 1.2)
    add(p, "ShoulderL", (-20 * b, 0, 140 * b)); add(p, "ShoulderR", (-20 * b, 0, -140 * b))
    add(p, "ElbowL", (0, 0, 20 * b * math.sin(TAU * t / 1.0))); add(p, "ElbowR", (0, 0, -20 * b * math.sin(TAU * t / 1.0)))
    add(p, "Chest", (-7 * b, 0, 0)); add(p, "Head", (-14 * b, 0, 0)); add(p, "Hips", pos=(0, 0.02 * b, 0))
    return p

def groove(t):                          # two beats long; the lowest point of the bounce lands on each beat
    beat = 0.5 + 0.5 * math.cos(TAU * t)
    sway = math.sin(math.pi * t)
    p = {}
    add(p, "Hips", pos=(0.012 * sway, -0.034 * beat, 0)); add(p, "Hips", (0, 0, -2.5 * sway))
    add(p, "Chest", (3 * beat, 6 * sway, 5 * sway))
    add(p, "Head", (8 * beat, -5 * sway, -5 * sway))
    add(p, "ShoulderL", (-18 - 10 * beat, 0, 14 + 6 * beat)); add(p, "ShoulderR", (-18 - 10 * (1 - beat), 0, -14 - 6 * beat))
    add(p, "ElbowL", (-55 - 20 * beat, 0, 0)); add(p, "ElbowR", (-55 - 20 * (1 - beat), 0, 0))
    add(p, "LegL", (4 * beat, 0, 0)); add(p, "LegR", (4 * beat, 0, 0))
    add(p, "Antenna", (10 * beat, 0, 8 * sway))
    return p

def wave(t):
    p = breathe(t, 0.6); e = window(t, 2.4, 0.5)
    add(p, "ShoulderR", (-15 * e, 0, -150 * e))
    add(p, "ElbowR", (0, 0, e * (-25 + 28 * math.sin(TAU * 2.5 * t))))
    add(p, "Head", (0, -8 * e, -8 * e)); add(p, "Chest", (0, -5 * e, -3 * e))
    return p

def flinch(t):
    p = {}; x = t / 0.7; e = math.sin(math.pi * math.sqrt(max(0.0, min(1.0, x))))
    add(p, "Hips", pos=(0, 0.01 * e, -0.04 * e)); add(p, "Chest", (-15 * e, 0, 0)); add(p, "Head", (-12 * e, 0, 0))
    add(p, "ShoulderL", (-25 * e, 0, 6 + 40 * e)); add(p, "ShoulderR", (-25 * e, 0, -6 - 40 * e))
    add(p, "ElbowL", (-8 - 70 * e, 0, 0)); add(p, "ElbowR", (-8 - 70 * e, 0, 0))
    add(p, "Antenna", (-30 * e, 0, 0))
    return p

def think(t):
    p = breathe(t, 0.6); w = math.sin(TAU * t / 3.0)
    add(p, "Head", (4, -14 + 3 * w, 10 + 2 * w)); add(p, "Chest", (2, -5, 0))
    add(p, "ShoulderR", (-62, 0, 6 + 14)); add(p, "ElbowR", (-108 + 4 * w, 0, 0))
    add(p, "ShoulderL", (-10, 0, -4)); add(p, "ElbowL", (-70, 0, 0))
    add(p, "Antenna", (0, 0, 10 * math.sin(TAU * t / 1.5)))
    return p

def sleep(t):
    w = math.sin(TAU * t / 4.0); p = {}
    add(p, "Hips", pos=(0, -0.015 + 0.004 * w, 0)); add(p, "Chest", (11 + 1.5 * w, 0, 0)); add(p, "Head", (30 + 2 * w, 0, 3))
    add(p, "ShoulderL", (4, 0, 3)); add(p, "ShoulderR", (4, 0, -3)); add(p, "ElbowL", (-4, 0, 0)); add(p, "ElbowR", (-4, 0, 0))
    add(p, "Antenna", (25, 0, 0))
    return p

def cheer(t):
    p = {}; e = window(t, 1.6, 0.35); hop = e * abs(math.sin(TAU * t / 0.8))
    add(p, "Hips", pos=(0, 0.05 * hop, 0)); add(p, "Chest", (-6 * e, 0, 0)); add(p, "Head", (-12 * e, 0, 0))
    add(p, "ShoulderL", (-10 * e, 0, 6 + 150 * e)); add(p, "ShoulderR", (-10 * e, 0, -6 - 150 * e))
    add(p, "ElbowL", (-8, 0, 18 * e * math.sin(TAU * t / 0.4))); add(p, "ElbowR", (-8, 0, -18 * e * math.sin(TAU * t / 0.4)))
    add(p, "Antenna", (0, 0, 14 * e * math.sin(TAU * t / 0.4)))
    return p

CLIPS = [("Idle", idle, 4.0), ("IdleLook", idle_look, 6.0), ("IdleStretch", idle_stretch, 4.0), ("Groove", groove, 2.0),
         ("Wave", wave, 2.4), ("Flinch", flinch, 0.7), ("Think", think, 3.0), ("Sleep", sleep, 4.0), ("Cheer", cheer, 1.6)]
FPS = 30

# ---------------------------------------------------------------- glTF writer
class Buf:
    def __init__(self): self.data = bytearray(); self.views = []; self.accessors = []
    def add(self, raw, target=None):
        while len(self.data) % 4: self.data.append(0)
        view = {"buffer": 0, "byteOffset": len(self.data), "byteLength": len(raw)}
        if target: view["target"] = target
        self.data += raw; self.views.append(view)
        return len(self.views) - 1
    def accessor(self, values, kind, comp, fmt, target=None, minmax=False, normalized=False):
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[kind]
        flat = [c for v in values for c in (v if width > 1 else (v,))]
        raw = struct.pack("<" + fmt * len(flat), *flat)
        acc = {"bufferView": self.add(raw, target), "componentType": comp, "count": len(values), "type": kind}
        if normalized: acc["normalized"] = True
        if minmax:
            cols = [flat[i::width] for i in range(width)]
            acc["min"] = [min(c) for c in cols]; acc["max"] = [max(c) for c in cols]
        self.accessors.append(acc)
        return len(self.accessors) - 1

FLOAT, USHORT, UBYTE = 5126, 5123, 5121
ARRAY, ELEMENT = 34962, 34963

def build():
    buf = Buf()
    # one primitive per material, every vertex bound to exactly one joint
    prims = []
    for mat in MAT_ORDER[:-2]:
        pos, nrm, jnt, wgt, idx = [], [], [], [], []
        for m, joint, (v, n, t) in PARTS:
            if m != mat: continue
            t = fix_winding(v, n, t)
            base = len(pos)
            pos += v; nrm += [norm(x) for x in n]
            jnt += [(JI[joint], 0, 0, 0)] * len(v); wgt += [(1.0, 0.0, 0.0, 0.0)] * len(v)
            idx += [base + i for tri in t for i in tri]
        assert len(pos) < 65536
        prims.append({"attributes": {"POSITION": buf.accessor(pos, "VEC3", FLOAT, "f", ARRAY, minmax=True),
                                     "NORMAL": buf.accessor(nrm, "VEC3", FLOAT, "f", ARRAY),
                                     "JOINTS_0": buf.accessor(jnt, "VEC4", UBYTE, "B", ARRAY),
                                     "WEIGHTS_0": buf.accessor(wgt, "VEC4", FLOAT, "f", ARRAY)},
                      "indices": buf.accessor(idx, "SCALAR", USHORT, "H", ELEMENT), "material": MAT_ORDER.index(mat)})

    # the visor: a flat panel with texture coordinates. The plugin paints the robot's eyes onto it.
    vw, vh, vz, vy = 0.37, 0.145, 0.191, 1.25
    hx, hy = JPOS["Head"][0], JPOS["Head"][1]
    vpos = [(-vw / 2, vy - hy - vh / 2, vz), (vw / 2, vy - hy - vh / 2, vz), (vw / 2, vy - hy + vh / 2, vz), (-vw / 2, vy - hy + vh / 2, vz)]
    visor_prim = {"attributes": {"POSITION": buf.accessor(vpos, "VEC3", FLOAT, "f", ARRAY, minmax=True),
                                 "NORMAL": buf.accessor([(0, 0, 1)] * 4, "VEC3", FLOAT, "f", ARRAY),
                                 "TEXCOORD_0": buf.accessor([(0, 1), (1, 1), (1, 0), (0, 0)], "VEC2", FLOAT, "f", ARRAY)},
                  "indices": buf.accessor([0, 1, 2, 0, 2, 3], "SCALAR", USHORT, "H", ELEMENT), "material": MAT_ORDER.index("visor")}

    # nodes: 0 root, 1 body (the skinned mesh), then the joints, then the visor (a child of the head joint)
    first_joint = 2
    nodes = [{"name": "MUBot", "children": [1, first_joint]}, {"name": "Body", "mesh": 0, "skin": 0}]
    for name, parent, pos in JOINTS:
        local = pos if parent is None else tuple(pos[k] - JPOS[parent][k] for k in range(3))
        nodes.append({"name": name, "translation": list(local)})
    for i, (name, parent, _) in enumerate(JOINTS):
        if parent is not None: nodes[first_joint + JI[parent]].setdefault("children", []).append(first_joint + i)
    visor_node = len(nodes)
    nodes.append({"name": "Visor", "mesh": 1})
    nodes[first_joint + JI["Head"]].setdefault("children", []).append(visor_node)
    # the chest display: a second flat panel, on the chest plate, that the plugin also paints
    cw, ch, cz, cyy = 0.225, 0.10, 0.1525, 0.845 - JPOS["Chest"][1]
    cpos = [(-cw / 2, cyy - ch / 2, cz), (cw / 2, cyy - ch / 2, cz), (cw / 2, cyy + ch / 2, cz), (-cw / 2, cyy + ch / 2, cz)]
    chest_prim = {"attributes": {"POSITION": buf.accessor(cpos, "VEC3", FLOAT, "f", ARRAY, minmax=True),
                                 "NORMAL": buf.accessor([(0, 0, 1)] * 4, "VEC3", FLOAT, "f", ARRAY),
                                 "TEXCOORD_0": buf.accessor([(0, 1), (1, 1), (1, 0), (0, 0)], "VEC2", FLOAT, "f", ARRAY)},
                  "indices": buf.accessor([0, 1, 2, 0, 2, 3], "SCALAR", USHORT, "H", ELEMENT), "material": MAT_ORDER.index("chest")}
    nodes.append({"name": "ChestDisplay", "mesh": 2})
    nodes[first_joint + JI["Chest"]].setdefault("children", []).append(len(nodes) - 1)

    ibm = []
    for name, _, pos in JOINTS:
        ibm.append((1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -pos[0], -pos[1], -pos[2], 1))
    skin = {"joints": [first_joint + i for i in range(len(JOINTS))], "skeleton": first_joint,
            "inverseBindMatrices": buf.accessor(ibm, "MAT4", FLOAT, "f")}

    animations = []
    for clip_name, fn, length in CLIPS:
        frames = int(round(length * FPS)) + 1
        times = [i / FPS for i in range(frames)]
        t_acc = buf.accessor(times, "SCALAR", FLOAT, "f", minmax=True)
        poses = [fn(t) for t in times]
        samplers, channels = [], []
        for name, parent, pos in JOINTS:
            rots = [q_euler(p.get(name, {}).get("rot", (0, 0, 0))) for p in poses]
            samplers.append({"input": t_acc, "output": buf.accessor(rots, "VEC4", FLOAT, "f"), "interpolation": "LINEAR"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": first_joint + JI[name], "path": "rotation"}})
        local = nodes[first_joint + JI["Hips"]]["translation"]
        moves = [tuple(local[k] + p.get("Hips", {}).get("pos", (0, 0, 0))[k] for k in range(3)) for p in poses]
        samplers.append({"input": t_acc, "output": buf.accessor(moves, "VEC3", FLOAT, "f"), "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": first_joint + JI["Hips"], "path": "translation"}})
        animations.append({"name": clip_name, "samplers": samplers, "channels": channels})

    materials = []
    for name in MAT_ORDER:
        colour, metal, rough, emissive = MATERIALS[name]
        m = {"name": name, "pbrMetallicRoughness": {"baseColorFactor": list(colour), "metallicFactor": metal, "roughnessFactor": rough}}
        if any(emissive): m["emissiveFactor"] = list(emissive)
        materials.append(m)

    while len(buf.data) % 4: buf.data.append(0)
    gltf = {"asset": {"version": "2.0", "generator": "Musically Unorthodox make_robot.py (placeholder character)"},
            "scene": 0, "scenes": [{"name": "Scene", "nodes": [0]}], "nodes": nodes,
            "meshes": [{"name": "Body", "primitives": prims}, {"name": "Visor", "primitives": [visor_prim]}, {"name": "ChestDisplay", "primitives": [chest_prim]}],
            "skins": [skin], "materials": materials, "animations": animations,
            "accessors": buf.accessors, "bufferViews": buf.views, "buffers": [{"byteLength": len(buf.data)}]}
    text = json.dumps(gltf, separators=(",", ":")).encode()
    while len(text) % 4: text += b" "
    glb = struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(text) + 8 + len(buf.data))
    glb += struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(buf.data), b"BIN\0") + bytes(buf.data)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "wb").write(glb)
    tris = sum(len(t) for _, _, (_, _, t) in PARTS) + 2
    print(f"wrote {os.path.normpath(OUT)}: {len(glb) / 1024:.0f} KB, {tris} triangles, {len(JOINTS)} joints, {len(CLIPS)} clips")

if __name__ == "__main__":
    build()
