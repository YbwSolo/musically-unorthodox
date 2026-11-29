"""Step 4 of the MU-01 pipeline: final materials, the live screens, the skeleton and the skin.

usage: python3 -I step4_rig.py <step2_lod.blend> <lod-object> <tex-dir> <out.blend>

Produces one armature "MU01" with three skinned meshes:
  MU01_body      the character, in three material zones (mu_head, mu_body, mu_legs) so the glow of the
                 headphones, the chest badge and the shoes can be driven separately
  Visor          a curved screen just over the visor glass, where the face is drawn live
  ChestDisplay   a flat screen in the lower chest panel
"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import numpy as np
from mathutils import Vector
import mu01_rig

src, lodname, texdir, dst = sys.argv[1:5]
bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
scene = bpy.context.scene
info = json.load(open(os.path.join(texdir, f"{lodname}_info.json")))

body = bpy.data.objects[lodname]
for o in list(bpy.data.objects):
    if o is not body:
        bpy.data.objects.remove(o, do_unlink=True)
body.name = "MU01_body"; body.data.name = "MU01_body"

# ---------- materials ----------
def image(name, cs):
    im = bpy.data.images.load(os.path.join(texdir, f"{lodname}_{name}.png"))
    im.colorspace_settings.name = cs
    im.pack()
    return im

IM = {"base": image("base", "sRGB"), "orm": image("orm", "Non-Color"),
      "normal": image("normal", "Non-Color"), "emissive": image("emissive", "sRGB")}


def body_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    def tex(key):
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = IM[key]; return t
    nt.links.new(tex("base").outputs["Color"], b.inputs["Base Color"])
    orm = tex("orm")
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(orm.outputs["Color"], sep.inputs[0])
    nt.links.new(sep.outputs[1], b.inputs["Roughness"])
    nt.links.new(sep.outputs[2], b.inputs["Metallic"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tex("normal").outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs[0], b.inputs["Normal"])
    nt.links.new(tex("emissive").outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.0
    return m


def screen_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0, 0, 0, 1)
    b.inputs["Roughness"].default_value = 0.15
    return m


me = body.data
me.materials.clear()
for n in ("mu_head", "mu_body", "mu_legs"):
    me.materials.append(body_material(n))
nv = len(me.vertices)
co = np.empty(nv * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
tri = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get("vertices", tri); tri = tri.reshape(-1, 3)
cen = co[tri].mean(1)
is_arm = (np.abs(cen[:, 0]) > 0.22) & (cen[:, 2] > 1.03) & (cen[:, 2] < 1.30)
zone = np.where((cen[:, 2] > 1.315) & ~is_arm, 0, np.where(cen[:, 2] < 0.80, 2, 1)).astype(np.int32)
me.polygons.foreach_set("material_index", zone)
me.update()

# ---------- the live screens ----------
def new_object(name, verts, faces, uvs, mat):
    m = bpy.data.meshes.new(name)
    m.from_pydata(verts, [], faces)
    uvl = m.uv_layers.new(name="UVMap")
    for poly in m.polygons:
        for li, vi in zip(poly.loop_indices, poly.vertices):
            uvl.data[li].uv = uvs[vi]
    for p in m.polygons: p.use_smooth = True
    m.materials.append(mat)
    m.update()
    o = bpy.data.objects.new(name, m)
    scene.collection.objects.link(o)
    return o

c = Vector(info["visor"]["centre"]); r = info["visor"]["radius"] + 0.003
AZ, EL0, EL1 = 55.0, -36.0, 6.0
nu, nvv = 20, 8
verts, uvs, faces = [], [], []
for j in range(nvv + 1):
    el = math.radians(EL0 + (EL1 - EL0) * j / nvv)
    for i in range(nu + 1):
        az = math.radians(-AZ + 2 * AZ * i / nu)
        verts.append((c.x + r * math.sin(az) * math.cos(el), c.y - r * math.cos(az) * math.cos(el), c.z + r * math.sin(el)))
        uvs.append((i / nu, j / nvv))
for j in range(nvv):
    for i in range(nu):
        a = j * (nu + 1) + i
        faces.append((a, a + 1, a + nu + 2, a + nu + 1))
visor = new_object("Visor", verts, faces, uvs, screen_material("visor"))

ch = info["chest"]
x0, x1, z0, z1, yy = -0.052, 0.052, 1.008, 1.092, ch["y"] - 0.0035
chest = new_object("ChestDisplay", [(x0, yy, z0), (x1, yy, z0), (x1, yy, z1), (x0, yy, z1)], [(0, 1, 2, 3)],
                   [(0, 0), (1, 0), (1, 1), (0, 1)], screen_material("chest"))

# ---------- skeleton ----------
arm_data = bpy.data.armatures.new("MU01")
rig = bpy.data.objects.new("MU01", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, head, tail, parent in mu01_rig.bones():
    b = arm_data.edit_bones.new(name)
    b.head = head; b.tail = tail
    if parent:
        b.parent = arm_data.edit_bones[parent]
    # one roll convention for all: limbs bend about predictable axes
    b.roll = 0
bpy.ops.armature.select_all(action="SELECT")
bpy.ops.armature.calculate_roll(type="GLOBAL_POS_Z")
bpy.ops.object.mode_set(mode="OBJECT")
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"

# ---------- skin ----------
edges = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get("vertices", edges); edges = edges.reshape(-1, 2)
names, W = mu01_rig.weights(co, edges)
groups = [body.vertex_groups.new(name=n) for n in names]
nz = np.argwhere(W > 0)
for vi, bi in nz:
    groups[bi].add([int(vi)], float(W[vi, bi]), "REPLACE")
per = (W > 0).sum(1)
print("skin: bones", len(names), "max influences", int(per.max()), "mean", float(per.mean()))
used = W.sum(0)
print("unused bones:", [n for n, u in zip(names, used) if u < 1e-3])

def bind(obj, single=None):
    if single:
        g = obj.vertex_groups.new(name=single)
        g.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    obj.parent = rig

bind(body); bind(visor, "Head"); bind(chest, "Chest")
# drop the bake leftovers so the file holds only what the character uses
for im in list(bpy.data.images):
    if im.users == 0:
        bpy.data.images.remove(im)
bpy.data.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=dst, compress=True)
print("saved", dst, "tris", len(me.polygons), "zones", np.bincount(zone).tolist())
