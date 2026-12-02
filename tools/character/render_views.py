"""Render turnaround views of an object with Cycles on the CPU.

usage: python3 render_views.py <blend-or-glb> <object-name|*> <out-prefix> [views] [res] [samples]
views: comma list of name:azimuth:elevation:zoom:targetz (degrees; zoom 1 = whole object)
"""
import sys, math
import bpy
from mathutils import Vector

src, objname, prefix = sys.argv[1:4]
views = sys.argv[4] if len(sys.argv) > 4 else "front:0:5:1:0.5,back:180:5:1:0.5,left:90:5:1:0.5,q:35:15:1:0.5"
res = int(sys.argv[5]) if len(sys.argv) > 5 else 700
samples = int(sys.argv[6]) if len(sys.argv) > 6 else 12

if src.endswith(".blend"):
    bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)

scene = bpy.context.scene
import os
if os.environ.get("MU_FRAME"): scene.frame_set(int(os.environ["MU_FRAME"]))
if objname == "*":
    targets = [o for o in scene.objects if o.type == "MESH"]
else:
    names = objname.split("|")
    targets = [o for o in scene.objects if o.type == "MESH" and (o.name in names or any(c.name in names for c in o.users_collection))]
    for o in scene.objects:
        if o.type == "MESH" and o not in targets:
            o.hide_render = True

pts = []
for o in targets:
    pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
if os.environ.get("MU_BOX"):
    b = [float(t) for t in os.environ["MU_BOX"].split(",")]
    pts = [Vector(b[:3]), Vector(b[3:])]
lo = Vector([min(p[i] for p in pts) for i in range(3)])
hi = Vector([max(p[i] for p in pts) for i in range(3)])
size = hi - lo
centre = (lo + hi) / 2
radius = size.length / 2

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = samples
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 2
scene.render.resolution_x = res
scene.render.resolution_y = res
scene.render.film_transparent = False
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "Standard"

world = bpy.data.worlds.new("w")
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.16, 0.16, 0.17, 1)
bg.inputs[1].default_value = 1.6
scene.world = world

cam_data = bpy.data.cameras.new("cam")
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.lens = 85
sun_data = bpy.data.lights.new("sun", "SUN")
sun_data.energy = 2.5
sun = bpy.data.objects.new("sun", sun_data)
scene.collection.objects.link(sun)

fov = 2 * math.atan(18 / cam_data.lens)
for v in views.split(","):
    name, az, el, zoom, tz = v.split(":")
    az, el, zoom, tz = math.radians(float(az)), math.radians(float(el)), float(zoom), float(tz)
    target = Vector((centre.x, centre.y, lo.z + size.z * tz))
    dist = (radius / zoom) / math.sin(fov / 2) * 1.05
    # azimuth 0 looks at the model's front (front faces -Y in Blender)
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    cam.location = target + d * dist
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    sun.rotation_euler = cam.rotation_euler
    scene.render.filepath = f"{prefix}_{name}.png"
    bpy.ops.render.render(write_still=True)
    print("wrote", scene.render.filepath)
