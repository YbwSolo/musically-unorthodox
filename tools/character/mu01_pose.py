"""Posing MU-01 with plain, readable angles.

A pose is {bone: (rx, ry, rz)} in degrees about the character's own axes (X to its left, Y to its back,
Z up), measured from the T-pose and carried along by the parent bones. Left-side entries can be mirrored.

    arm down      UpperArm.L ry +     (right side: ry -)
    arm forward   UpperArm.L rz -
    elbow bend    ForeArm.L  rz -     (hand comes forward)
    thigh forward UpperLeg   rx -      knee bend  LowerLeg rx +
    head: nod down rx +, turn to its left rz +, tilt to its left shoulder ry -
"""
import math
from mathutils import Euler, Quaternion


def mirror(pose):
    """Add the right side for every .L entry that has no .R entry."""
    out = dict(pose)
    for k, v in pose.items():
        if k.endswith(".L") and k[:-2] + ".R" not in pose:
            out[k[:-2] + ".R"] = (v[0], -v[1], -v[2]) + tuple(v[3:])
    return out


def local_quat(bone, angles):
    """bone: bpy Bone (rest data). angles: (rx, ry, rz) degrees in character axes."""
    R = Euler([math.radians(a) for a in angles[:3]], "XYZ").to_quaternion()
    B = bone.matrix_local.to_quaternion()
    return B.conjugated() @ R @ B


def apply(rig, pose, frame=None, root_offset=None):
    """Set (and optionally key) a pose. Bones not named return to rest."""
    for pb in rig.pose.bones:
        a = pose.get(pb.name, (0, 0, 0))
        pb.rotation_quaternion = local_quat(pb.bone, a)
        if frame is not None:
            pb.keyframe_insert("rotation_quaternion", frame=frame)
    hips = rig.pose.bones["Hips"]
    off = root_offset or (0, 0, 0)
    # bone-local translation: convert the character-space offset into the bone's rest frame
    B = hips.bone.matrix_local.to_quaternion()
    from mathutils import Vector
    hips.location = B.conjugated() @ Vector(off)
    if frame is not None:
        hips.keyframe_insert("location", frame=frame)
