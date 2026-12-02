"""Step 1 of the MU-01 pipeline: clean the original and build the reduced meshes.

Reads the untouched original scene, never writes to it.
usage: python3 -I build_low.py <original.blend> <out.blend> [tris0,tris1,tris2]

Output .blend contains:
  MU01_high   the original mesh, transforms applied, feet on the floor (z = 0), junk islands removed
  MU01_lod0/1/2  reduced copies (no UVs yet; step 2 unwraps and bakes)
"""
import sys
import bpy, bmesh
import numpy as np

src, dst = sys.argv[1:3]
targets = [int(x) for x in (sys.argv[3] if len(sys.argv) > 3 else "30000,15000,7000").split(",")]

bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
scene = bpy.context.scene
high = bpy.data.objects["output"]

# keep only the character
for o in list(bpy.data.objects):
    if o is not high:
        bpy.data.objects.remove(o, do_unlink=True)
for c in list(bpy.data.collections):
    if not c.all_objects:
        bpy.data.collections.remove(c)

high.name = "MU01_high"
high.data.name = "MU01_high"
bpy.context.view_layer.objects.active = high
high.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

me = high.data
bm = bmesh.new(); bm.from_mesh(me)
# remove junk islands (the original has three stray fragments of 8, 5 and 3 vertices)
seen = set(); junk = []
for v in bm.verts:
    if v in seen: continue
    isl = [v]; seen.add(v); stack = [v]
    while stack:
        x = stack.pop()
        for e in x.link_edges:
            w = e.other_vert(x)
            if w not in seen:
                seen.add(w); stack.append(w); isl.append(w)
    if len(isl) < 200:
        junk += isl
print("junk verts removed:", len(junk))
bmesh.ops.delete(bm, geom=junk, context="VERTS")
zmin = min(v.co.z for v in bm.verts)
xs = [v.co.x for v in bm.verts]
xmid = (min(xs) + max(xs)) / 2
for v in bm.verts:
    v.co.z -= zmin
    v.co.x -= xmid
bm.to_mesh(me); bm.free()
me.update()


def protect_weight(co):
    """0 = reduce freely, 1 = keep the most detail. Joints, hands, the face opening and
    the chest panel keep more triangles so they bend and read well."""
    x, y, z = co
    ax = abs(x)
    w = 0.0
    def band(d, width):
        return max(0.0, 1.0 - abs(d) / width)
    if z > 1.02 and z < 1.32 and ax > 0.2:                    # arms
        w = max(w, 0.8 * band(ax - 0.25, 0.07))              # shoulder
        w = max(w, 0.9 * band(ax - 0.36, 0.06))              # elbow
        w = max(w, 0.7 * band(ax - 0.47, 0.04))              # wrist
        if ax > 0.49: w = max(w, 0.6)                         # hands and fingers
    if ax < 0.36:
        w = max(w, 0.8 * band(z - 0.50, 0.09))               # knees
        w = max(w, 0.6 * band(z - 0.78, 0.09))               # hips
        w = max(w, 0.7 * band(z - 0.22, 0.06))               # ankles
        w = max(w, 0.6 * band(z - 1.31, 0.06))               # neck
    if z > 1.33 and y < -0.05:                                # face opening, visor rim
        w = max(w, 0.2)
    if 0.85 < z < 1.3 and ax < 0.13 and y < -0.05:            # chest panels
        w = max(w, 0.3)
    if z > 1.74 or (ax > 0.31 and z > 1.3):                   # headphone band and ear cups
        w = max(w, 0.5)
    return w


def make_lod(name, tris):
    lo = high.copy(); lo.data = high.data.copy()
    lo.name = name; lo.data.name = name
    scene.collection.objects.link(lo)
    # drop the UVs: the reduction is free to follow the shape, textures are rebaked afterwards
    while lo.data.uv_layers:
        lo.data.uv_layers.remove(lo.data.uv_layers[0])
    lo.data.materials.clear()
    vg = lo.vertex_groups.new(name="reduce")
    for v in lo.data.vertices:
        vg.add([v.index], 1.0 - protect_weight(v.co), "REPLACE")
    n0 = sum(len(p.vertices) - 2 for p in lo.data.polygons)
    mod = lo.modifiers.new("dec", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = tris / n0
    mod.use_collapse_triangulate = True
    mod.vertex_group = "reduce"
    mod.vertex_group_factor = 0.35
    mod.use_symmetry = False
    for o in scene.objects: o.select_set(False)
    lo.select_set(True); bpy.context.view_layer.objects.active = lo
    bpy.ops.object.modifier_apply(modifier="dec")
    lo.vertex_groups.clear()

    bm = bmesh.new(); bm.from_mesh(lo.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    nm = sum(1 for e in bm.edges if not e.is_manifold)
    bm.to_mesh(lo.data); bm.free()
    for p in lo.data.polygons: p.use_smooth = True
    lo.data.update()
    print(name, "tris", len(lo.data.polygons), "verts", len(lo.data.vertices), "non-manifold edges", nm)
    return lo


for i, t in enumerate(targets):
    make_lod(f"MU01_lod{i}", t)

bpy.ops.wm.save_as_mainfile(filepath=dst)
print("saved", dst)
