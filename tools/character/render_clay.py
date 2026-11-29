"""Clay render with the triangle edges drawn, to judge shape and triangle distribution.
usage: python3 -I render_clay.py <blend> <object> <out-prefix> [views] [res] [wire 0/1]
"""
import sys, math
import bpy
from mathutils import Vector

src, objname, prefix = sys.argv[1:4]
views = sys.argv[4] if len(sys.argv) > 4 else "front:0:5:1:0.5,q:35:15:1:0.5"
res = int(sys.argv[5]) if len(sys.argv) > 5 else 700
wire = (sys.argv[6] if len(sys.argv) > 6 else "1") == "1"
frame = int(sys.argv[7]) if len(sys.argv) > 7 else None

bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
scene = bpy.context.scene
if frame is not None:
    scene.frame_set(frame)
names = objname.split("|")
targets = []
for o in scene.objects:
    if o.type == "MESH" and o.name in names:
        targets.append(o); o.hide_render = False
    elif o.type == "MESH":
        o.hide_render = True

mat = bpy.data.materials.new("clay"); mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
bsdf.inputs["Roughness"].default_value = 0.6
if wire:
    w = nt.nodes.new("ShaderNodeWireframe"); w.use_pixel_size = True; w.inputs[0].default_value = 0.6
    mix = nt.nodes.new("ShaderNodeMixRGB")
    mix.inputs[1].default_value = (0.72, 0.72, 0.74, 1); mix.inputs[2].default_value = (0.05, 0.05, 0.05, 1)
    nt.links.new(w.outputs[0], mix.inputs[0]); nt.links.new(mix.outputs[0], bsdf.inputs["Base Color"])
else:
    bsdf.inputs["Base Color"].default_value = (0.72, 0.72, 0.74, 1)
deps = bpy.context.evaluated_depsgraph_get()
pts = []
for o in targets:
    o.data.materials.clear(); o.data.materials.append(mat)
    ev = o.evaluated_get(deps)
    pts += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
size = hi - lo; centre = (lo + hi) / 2; radius = size.length / 2

scene.render.engine = "CYCLES"; scene.cycles.device = "CPU"; scene.cycles.samples = 12
scene.cycles.use_denoising = False; scene.cycles.max_bounces = 2
scene.render.resolution_x = res; scene.render.resolution_y = res
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.new("w"); world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.3, 0.3, 0.32, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.2
scene.world = world
cd = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam
cd.lens = 85
sd = bpy.data.lights.new("sun", "SUN"); sd.energy = 3; sun = bpy.data.objects.new("sun", sd); scene.collection.objects.link(sun)
fov = 2 * math.atan(18 / cd.lens)
for v in views.split(","):
    name, az, el, zoom, tz = v.split(":")[:5]
    tx = float(v.split(":")[5]) if len(v.split(":")) > 5 else 0.5
    az, el, zoom, tz = math.radians(float(az)), math.radians(float(el)), float(zoom), float(tz)
    target = Vector((lo.x + size.x * tx, centre.y, lo.z + size.z * tz))
    dist = (radius / zoom) / math.sin(fov / 2) * 1.05
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    cam.location = target + d * dist
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    sun.rotation_euler = (Vector((0, 0, 0)) - (d + Vector((0.3, 0, 0.5)))).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = f"{prefix}_{name}.png"
    bpy.ops.render.render(write_still=True)
