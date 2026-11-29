"""Put a set of test poses on frames 1..n so the skin can be judged. usage: pose_test.py <rig.blend> <out.blend>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mu01_pose import mirror, apply
bpy.ops.wm.open_mainfile(filepath=sys.argv[1], use_scripts=False)
rig = bpy.data.objects["MU01"]
POSES = [
    ("rest", {}, None),
    ("arms_down", mirror({"UpperArm.L": (0, 68, 0), "ForeArm.L": (0, 0, -25), "Shoulder.L": (0, 8, 0)}), None),
    ("wave", {"UpperArm.R": (0, 55, 0), "ForeArm.R": (0, 70, 0), "Hand.R": (0, 0, 15), "UpperArm.L": (0, 70, 0), "ForeArm.L": (0, 0, -20),
              "Head": (0, 10, -18), "Chest": (0, 3, -6), "Fingers1.R": (0, 0, 0)}, None),
    ("crouch", {**mirror({"UpperLeg.L": (-48, 0, 0), "LowerLeg.L": (78, 0, 0), "Foot.L": (-30, 0, 0), "UpperArm.L": (0, 60, -35), "ForeArm.L": (0, 0, -70)}),
                "Head": (18, 0, 0), "Spine": (12, 0, 0)}, (0, 0, -0.085)),
    ("reach", {"UpperArm.L": (0, 30, -70), "ForeArm.L": (0, 0, -20), "Hand.L": (0, 25, 0), "Fingers1.L": (0, 35, 0), "Fingers2.L": (0, 40, 0),
               "Thumb1.L": (0, 0, 25), "UpperArm.R": (0, 70, 0), "Head": (12, 0, 28), "Chest": (4, 0, 14), "Spine": (4, 0, 8)}, None),
    ("step", {"UpperLeg.L": (-35, 0, 0), "LowerLeg.L": (40, 0, 0), "UpperLeg.R": (18, 0, 0), "LowerLeg.R": (12, 0, 0), "Toe.R": (-25, 0, 0),
              "UpperArm.L": (0, 70, 25), "UpperArm.R": (0, 70, 30), "ForeArm.R": (0, 0, 40), "Head": (0, 0, -20), "Hips": (0, 0, 8)}, None),
]
for i, (name, pose, off) in enumerate(POSES):
    apply(rig, pose, frame=i + 1, root_offset=off)
bpy.context.scene.frame_end = len(POSES)
bpy.ops.wm.save_as_mainfile(filepath=sys.argv[2])
print("poses:", [p[0] for p in POSES])
