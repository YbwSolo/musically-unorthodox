"""The MU console: MU-01's own miniature mixing desk.

An original design. The studio's console was the reference for size and layout (fader banks nearest the
operator, a channel strip of knobs, a screen, lit buttons); none of that model's geometry, textures, names
or markings are used. Built entirely here from boxes and cylinders, in MU black and yellow.

It is drawn in the same space as the character (1.9 units tall, facing -Y), so it can simply be placed in
the same parent. The top slopes down towards the viewer so the controls can be seen; the faders are nearest
MU-01, within his reach.

usage: python3 -I build_desk.py <out.glb> [out.blend]

Names the page relies on:
  DeskTop          an empty lying in the sloped top; its children move in its own axes
  Fader_00..11     fader caps, children of DeskTop. Each slides along its own +Y (Blender) by `travel`
                   (a custom property, exported): 0 at the end nearest the viewer, 1 nearest MU-01
  DeskScreen       the screen, texture coordinates 0 to 1, upright as the viewer sees it
  materials        desk_body, desk_panel, desk_yellow, desk_metal, glow (lit buttons), desk_red
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Matrix, Vector

out_glb = sys.argv[1]
out_blend = sys.argv[2] if len(sys.argv) > 2 else None

from mu_desk_layout import TILT, W, D, T, HIGH_EDGE, Yax, CENTRE, TOP, FADER_X, FADER_Y0, TRAVEL

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, colour, metal, rough, emit=None, strength=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m

YEL = (0.965, 0.89, 0.004)                  # #FBF20D in linear light
MATS = [material("desk_body", (0.012, 0.012, 0.013), 0.55, 0.5),
        material("desk_panel", (0.03, 0.03, 0.032), 0.3, 0.72),
        material("desk_yellow", YEL, 0.1, 0.45),
        material("desk_metal", (0.55, 0.55, 0.57), 1.0, 0.28),
        material("glow", (0.02, 0.02, 0.0), 0.0, 0.4, emit=YEL, strength=1.0),
        material("desk_red", (0.05, 0.0, 0.0), 0.0, 0.4, emit=(1.0, 0.04, 0.02), strength=0.6)]
MI = {m.name: i for i, m in enumerate(MATS)}

bm = bmesh.new()


def box(size, at, mat, frame=TOP, bevel=0.0):
    """A box of the given size centred at `at`, in the top's own axes unless another frame is given."""
    r = bmesh.ops.create_cube(bm, size=1.0, matrix=frame @ Matrix.Translation(at) @ Matrix.Diagonal((*size, 1)))
    faces = set(f for v in r["verts"] for f in v.link_faces)
    for f in faces: f.material_index = MI[mat]
    if bevel:
        edges = set(e for v in r["verts"] for e in v.link_edges)
        b = bmesh.ops.bevel(bm, geom=list(edges), offset=bevel, segments=1, affect="EDGES")
        for f in b["faces"]: f.material_index = MI[mat]


def cyl(radius, height, at, mat, frame=TOP, seg=12, top_radius=None):
    r = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=radius, radius2=top_radius if top_radius is not None else radius,
                              depth=height, matrix=frame @ Matrix.Translation(Vector(at) + Vector((0, 0, height / 2))))
    for f in set(f for v in r["verts"] for f in v.link_faces): f.material_index = MI[mat]


# ---- the slab, its cheeks and trim
box((W, D, T), (0, 0, -T / 2), "desk_body", bevel=0.008)
box((W - 0.03, D - 0.03, 0.004), (0, 0, 0.001), "desk_panel")
for sx in (-1, 1):
    box((0.014, D + 0.012, T + 0.022), (sx * (W / 2 + 0.004), 0, -T / 2 + 0.006), "desk_yellow", bevel=0.004)
box((W - 0.06, 0.012, 0.004), (0, -D / 2 + 0.022, 0.002), "desk_yellow")            # a yellow line along the viewer's edge
box((0.30, 0.004, 0.03), (-0.2, -D / 2 - 0.001, -T / 2), "glow")                     # light bar on the face towards the viewer
box((0.30, 0.004, 0.03), (0.2, -D / 2 - 0.001, -T / 2), "glow")

# ---- fader slots, scale marks and the buttons under each fader
for i, x in enumerate(FADER_X):
    box((0.007, TRAVEL + 0.02, 0.003), (x, FADER_Y0 + TRAVEL / 2, 0.002), "desk_body")
    for k in range(5):
        box((0.018, 0.0018, 0.002), (x, FADER_Y0 + TRAVEL * k / 4, 0.0035), "desk_metal" if k != 3 else "desk_yellow")
    box((0.03, 0.019, 0.008), (x, 0.045, 0.004), "glow" if i < 8 else "desk_yellow", bevel=0.002)
    box((0.03, 0.015, 0.007), (x, 0.016, 0.0035), "desk_red" if i < 8 else "desk_metal", bevel=0.002)

# ---- the channel strip: two rows of knobs with yellow pointers
for row, y in enumerate((-0.055, -0.125)):
    for i in range(8):
        x = FADER_X[i]
        cyl(0.019, 0.006, (x, y, 0.002), "desk_metal", seg=14)
        cyl(0.0155, 0.02, (x, y, 0.008), "desk_body", seg=14, top_radius=0.013)
        a = math.radians(-130 + 37 * ((i * 3 + row * 5) % 8))
        box((0.0035, 0.012, 0.0025), (x + math.sin(a) * 0.007, y + math.cos(a) * 0.007, 0.0285), "desk_yellow",
            frame=TOP @ Matrix.Translation((x, y, 0)) @ Matrix.Rotation(-a, 4, "Z") @ Matrix.Translation((-x, -y, 0)))
# a row of small buttons below the knobs, nearest the viewer
for i in range(8):
    box((0.026, 0.014, 0.006), (FADER_X[i], -0.19, 0.003), "glow" if i in (0, 3, 4) else "desk_metal", bevel=0.0015)

# ---- the screen housing, tipped up towards the viewer, and four knobs beside the bus faders
SCREEN = TOP @ Matrix.Translation((0.215, -0.105, 0.012)) @ Matrix.Rotation(math.radians(-18), 4, "X")
box((0.30, 0.185, 0.03), (0, 0, 0.0), "desk_body", frame=SCREEN, bevel=0.006)
box((0.285, 0.006, 0.004), (0, -0.088, 0.016), "desk_yellow", frame=SCREEN)
for j in range(4):
    cyl(0.017, 0.006, (0.115 + j * 0.068, 0.045, 0.002), "desk_metal", seg=12)
    cyl(0.014, 0.018, (0.115 + j * 0.068, 0.045, 0.008), "desk_yellow" if j == 3 else "desk_body", seg=12, top_radius=0.012)

# ---- the stand: a column in front of MU-01's toes and a round foot
col_top = CENTRE + Vector((0, -0.03, -T * 0.6))
cyl(0.034, col_top.z - 0.03, (0, col_top.y, 0.03), "desk_body", frame=Matrix.Identity(4), seg=14)
cyl(0.17, 0.03, (0, col_top.y, 0.0), "desk_body", frame=Matrix.Identity(4), seg=24, top_radius=0.15)
cyl(0.175, 0.006, (0, col_top.y, 0.0), "desk_yellow", frame=Matrix.Identity(4), seg=24)
cyl(0.05, 0.03, (0, col_top.y, col_top.z - 0.03), "desk_metal", frame=Matrix.Identity(4), seg=14)

me = bpy.data.meshes.new("Desk")
bm.normal_update()
bm.to_mesh(me); bm.free()
for m in MATS: me.materials.append(m)
desk = bpy.data.objects.new("Desk", me)
scene.collection.objects.link(desk)
# hard edges: a console is machined, not soft
for p in me.polygons: p.use_smooth = False

# ---- the screen
sm = bpy.data.meshes.new("DeskScreen")
w, h = 0.268, 0.152
sm.from_pydata([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [], [(0, 1, 2, 3)])
uv = sm.uv_layers.new(name="UVMap")
for li, c in zip(sm.polygons[0].loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]): uv.data[li].uv = c
sm.materials.append(material("deskscreen", (0, 0, 0), 0.0, 0.15))
screen = bpy.data.objects.new("DeskScreen", sm)
screen.matrix_world = SCREEN @ Matrix.Translation((0, 0.004, 0.0158))
scene.collection.objects.link(screen)

# ---- the moving parts
top = bpy.data.objects.new("DeskTop", None)
top.matrix_world = TOP
scene.collection.objects.link(top)
cap = bmesh.new()
bmesh.ops.create_cube(cap, size=1.0, matrix=Matrix.Translation((0, 0, 0.011)) @ Matrix.Diagonal((0.024, 0.036, 0.016, 1)))
bmesh.ops.bevel(cap, geom=list(cap.edges), offset=0.004, segments=1, affect="EDGES")
# a finger groove across the cap, same material: one draw call per fader
bmesh.ops.create_cube(cap, size=1.0, matrix=Matrix.Translation((0, 0, 0.0195)) @ Matrix.Diagonal((0.025, 0.004, 0.002, 1)))
capmesh = {}
for kind, mats in (("ch", ("desk_metal",)), ("bus", ("desk_yellow",))):
    m = bpy.data.meshes.new("FaderCap_" + kind)
    cap.to_mesh(m)
    for name in mats: m.materials.append(bpy.data.materials[name])
    for p in m.polygons: p.use_smooth = False
    capmesh[kind] = m
cap.free()
for i, x in enumerate(FADER_X):
    f = bpy.data.objects.new(f"Fader_{i:02d}", capmesh["ch" if i < 8 else "bus"])
    scene.collection.objects.link(f)
    f.parent = top
    f.location = (x, FADER_Y0 + TRAVEL * 0.6, 0.003)
    f["travel"] = TRAVEL
    f["y0"] = FADER_Y0

tris = sum(len(p.vertices) - 2 for p in me.polygons) + 2 + 12 * sum(len(p.vertices) - 2 for p in capmesh["ch"].polygons)
print("desk triangles:", tris)
if out_blend:
    bpy.ops.wm.save_as_mainfile(filepath=out_blend, compress=True)
bpy.ops.export_scene.gltf(filepath=out_glb, export_format="GLB", export_animations=False, export_extras=True,
                          export_yup=True, export_apply=True, export_tangents=False, export_cameras=False, export_lights=False)
print("exported", out_glb, os.path.getsize(out_glb) // 1024, "KB")
