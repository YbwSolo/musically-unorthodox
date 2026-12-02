"""Render chosen moments of the clips. usage: anim_preview.py <rig.blend> <out-prefix> Clip:t,Clip:t,... [views] [res]"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import mu01_motion as M
from mu01_apply import apply
bpy.ops.wm.open_mainfile(filepath=sys.argv[1], use_scripts=False)
prefix = sys.argv[2]
views = sys.argv[4] if len(sys.argv) > 4 else "front:0:6,q:38:12"
res = int(sys.argv[5]) if len(sys.argv) > 5 else 440
scene = bpy.context.scene
rig = bpy.data.objects["MU01"]
fn = {c[0]: c[1] for c in M.CLIPS}
scene.render.engine = "CYCLES"; scene.cycles.device = "CPU"; scene.cycles.samples = 6
scene.cycles.use_denoising = False; scene.cycles.max_bounces = 2
scene.render.resolution_x = res; scene.render.resolution_y = res
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.new("w"); world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.16, 0.16, 0.17, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.6
scene.world = world
cd = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cd); scene.collection.objects.link(cam); scene.camera = cam; cd.lens = 85
sd = bpy.data.lights.new("sun", "SUN"); sd.energy = 2.5; sun = bpy.data.objects.new("sun", sd); scene.collection.objects.link(sun)
zoom = float(os.environ.get("MU_ZOOM", "1")); tz = float(os.environ.get("MU_TZ", "0.95"))
fov = 2 * math.atan(18 / cd.lens)
for item in sys.argv[3].split(","):
    clip, t = item.split(":"); t = float(t)
    apply(rig, fn[clip](t))
    bpy.context.view_layer.update()
    for v in views.split(","):
        name, az, el = v.split(":"); az, el = math.radians(float(az)), math.radians(float(el))
        target = Vector((0, 0, tz)); dist = (1.25 / zoom) / math.sin(fov / 2)
        d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
        cam.location = target + d * dist
        cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
        sun.rotation_euler = cam.rotation_euler
        scene.render.filepath = f"{prefix}_{clip}_{t:.2f}_{name}.png"
        bpy.ops.render.render(write_still=True)
