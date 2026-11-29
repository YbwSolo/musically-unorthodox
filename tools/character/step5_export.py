"""Step 5 of the MU-01 pipeline: bake the clip library onto the skeleton and export the GLB.

usage: python3 -I step5_export.py <step4.blend> <out.glb> <out.blend> [emissive-size]
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import mu01_motion as M
from mu01_apply import apply

src, glb, dst = sys.argv[1:4]
emis = int(sys.argv[4]) if len(sys.argv) > 4 else 1024
bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
scene = bpy.context.scene
scene.render.fps = M.FPS
rig = bpy.data.objects["MU01"]
rig.animation_data_create()

for im in bpy.data.images:
    if im.name.endswith("_emissive.png") and im.size[0] > emis:
        im.scale(emis, emis)

for name, fn, seconds, loops in M.CLIPS:
    act = bpy.data.actions.new(name)
    rig.animation_data.action = act
    frames = int(round(seconds * M.FPS))
    # a looping clip ends on the frame that equals its first, so the loop point is seamless
    for f in range(frames + 1):
        apply(rig, fn(f / M.FPS if f < frames or not loops else 0.0), frame=f)
    slot = rig.animation_data.action_slot
    rig.animation_data.action = None
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, act)
    strip.name = name
    if slot is not None:
        try: strip.action_slot = slot
        except Exception as e: print("slot:", e)
    track.mute = True

for pb in rig.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)

bpy.ops.wm.save_as_mainfile(filepath=dst, compress=True)
for o in scene.objects: o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=glb, export_format="GLB", use_selection=False,
    export_animations=True, export_animation_mode="NLA_TRACKS", export_force_sampling=True,
    export_frame_range=False, export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=True,
    export_anim_slide_to_zero=True, export_skins=True, export_all_influences=False, export_def_bones=False,
    export_tangents=True, export_normals=True, export_texcoords=True, export_yup=True,
    export_image_format="WEBP", export_image_quality=88, export_materials="EXPORT",
    export_morph=False, export_apply=False, export_cameras=False, export_lights=False, export_extras=False)
print("exported", glb, os.path.getsize(glb) // 1024, "KB")
