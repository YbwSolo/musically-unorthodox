"""Step 2 of the MU-01 pipeline: give a reduced mesh a clean UV layout and transfer the
original's surface (colour, roughness, metal, normals) onto it.

usage: python3 -I step2_bake.py <step1.blend> <lod-object> <resolution> <outdir> [out.blend]
Writes <outdir>/<lod>_{base,rough,metal,normal}.png, <lod>_pos.npy (position of every texel), and the blend.
"""
import sys, os, time
import bpy, bmesh
import numpy as np
import xatlas

src, lodname, res, outdir = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
dst = sys.argv[5] if len(sys.argv) > 5 else None
os.makedirs(outdir, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
scene = bpy.context.scene
high = bpy.data.objects["MU01_high"]
low = bpy.data.objects[lodname]

# ---------- UV layout ----------
me = low.data
me.calc_loop_triangles()
nv = len(me.vertices)
co = np.empty(nv * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
tris = np.empty(len(me.polygons) * 3, np.uint32); me.polygons.foreach_get("vertices", tris) if all(len(p.vertices) == 3 for p in me.polygons) else None
tris = tris.reshape(-1, 3)
t0 = time.time()
atlas = xatlas.Atlas()
atlas.add_mesh(co, tris)
co_opt = xatlas.ChartOptions(); co_opt.max_iterations = 2
pk = xatlas.PackOptions(); pk.resolution = res; pk.padding = max(4, res // 256); pk.bilinear = True; pk.blockAlign = True; pk.bruteForce = res <= 2048
atlas.generate(chart_options=co_opt, pack_options=pk)
vmap, idx, uvs = atlas[0]
print(f"uv: {atlas.chart_count} charts, {len(vmap)} uv verts for {nv} verts, {time.time()-t0:.1f}s, util {atlas.utilization}")
uvl = me.uv_layers.new(name="UVMap")
loop_uv = uvs[idx.reshape(-1)]            # polygons are triangles in the same order as tris
assert (vmap[idx] == tris).all()
uvl.data.foreach_set("uv", loop_uv.reshape(-1).astype(np.float32))
me.update()

# ---------- bake setup ----------
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 1
scene.render.bake.margin = max(6, res // 128)
scene.render.bake.margin_type = "EXTEND"
scene.render.bake.use_selected_to_active = True
scene.render.bake.cage_extrusion = 0.012
scene.render.bake.max_ray_distance = 0.035
scene.render.bake.use_clear = True

hmat = high.data.materials[0]
hnt = hmat.node_tree
bsdf = next(n for n in hnt.nodes if n.type == "BSDF_PRINCIPLED")
outn = next(n for n in hnt.nodes if n.type == "OUTPUT_MATERIAL")
tex = {}
for n in hnt.nodes:
    if n.type == "TEX_IMAGE":
        nm = n.image.name
        tex["base" if nm == "texture_0.png" else "rough" if "rough" in nm else "metal" if "metal" in nm else "normal"] = n
emit = hnt.nodes.new("ShaderNodeEmission")

lmat = bpy.data.materials.new(lodname + "_mat"); lmat.use_nodes = True
me.materials.clear(); me.materials.append(lmat)
lnt = lmat.node_tree
target = lnt.nodes.new("ShaderNodeTexImage")
lnt.nodes.active = target


def select_pair():
    for o in scene.objects: o.select_set(False)
    high.select_set(True); low.select_set(True)
    bpy.context.view_layer.objects.active = low


def bake(kind, name, colorspace, is_float=False):
    img = bpy.data.images.new(f"{lodname}_{name}", res, res, alpha=False, float_buffer=is_float)
    img.colorspace_settings.name = colorspace
    target.image = img
    lnt.nodes.active = target
    select_pair()
    t = time.time()
    bpy.ops.object.bake(type=kind)
    print(f"baked {name} in {time.time()-t:.1f}s")
    return img


def save(img, name):
    img.filepath_raw = os.path.join(outdir, f"{lodname}_{name}.png")
    img.file_format = "PNG"
    img.save()


# colour, roughness and metal go through an emission shader so the bake copies the texture values exactly
for name, cs in (("base", "sRGB"), ("rough", "Non-Color"), ("metal", "Non-Color")):
    for l in list(emit.inputs[0].links): hnt.links.remove(l)
    hnt.links.new(tex[name].outputs["Color"], emit.inputs[0])
    hnt.links.new(emit.outputs[0], outn.inputs["Surface"])
    save(bake("EMIT", name, cs), name)

# normals: the original's normal map and shape, expressed in the reduced mesh's tangent space
hnt.links.new(bsdf.outputs[0], outn.inputs["Surface"])
scene.render.bake.normal_space = "TANGENT"
save(bake("NORMAL", "normal", "Non-Color"), "normal")

# position of every texel (from the reduced mesh itself), used to build region masks
scene.render.bake.use_selected_to_active = False
geo = lnt.nodes.new("ShaderNodeNewGeometry")
lem = lnt.nodes.new("ShaderNodeEmission")
lout = next(n for n in lnt.nodes if n.type == "OUTPUT_MATERIAL")
lnt.links.new(geo.outputs["Position"], lem.inputs[0])
lnt.links.new(lem.outputs[0], lout.inputs["Surface"])
scene.render.bake.margin = 0
pimg = bpy.data.images.new("pos", res, res, alpha=True, float_buffer=True)
pimg.colorspace_settings.name = "Non-Color"
target.image = pimg; lnt.nodes.active = target
for o in scene.objects: o.select_set(False)
low.select_set(True); bpy.context.view_layer.objects.active = low
bpy.ops.object.bake(type="EMIT")
px = np.empty(res * res * 4, np.float32); pimg.pixels.foreach_get(px)
np.save(os.path.join(outdir, f"{lodname}_pos.npy"), px.reshape(res, res, 4)[::-1].astype(np.float32))

if dst:
    # leave the reduced mesh with a normal textured material for previewing
    for n in list(lnt.nodes):
        if n not in (lout,): lnt.nodes.remove(n)
    b = lnt.nodes.new("ShaderNodeBsdfPrincipled")
    lnt.links.new(b.outputs[0], lout.inputs["Surface"])
    def tn(name, cs):
        t = lnt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.join(outdir, f"{lodname}_{name}.png")); t.image.colorspace_settings.name = cs
        return t
    lnt.links.new(tn("base", "sRGB").outputs[0], b.inputs["Base Color"])
    lnt.links.new(tn("rough", "Non-Color").outputs[0], b.inputs["Roughness"])
    lnt.links.new(tn("metal", "Non-Color").outputs[0], b.inputs["Metallic"])
    nm = lnt.nodes.new("ShaderNodeNormalMap")
    lnt.links.new(tn("normal", "Non-Color").outputs[0], nm.inputs["Color"])
    lnt.links.new(nm.outputs[0], b.inputs["Normal"])
    bpy.ops.wm.save_as_mainfile(filepath=dst)
    print("saved", dst)
