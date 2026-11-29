"""Put a mu01_motion.Pose onto the Blender armature."""
from mathutils import Quaternion


def apply(rig, pose, frame=None):
    for pb in rig.pose.bones:
        B = pb.bone.matrix_local.to_quaternion()
        R = pose.r.get(pb.name, Quaternion())
        pb.rotation_quaternion = B.conjugated() @ R @ B
        if frame is not None:
            pb.keyframe_insert("rotation_quaternion", frame=frame)
    hips = rig.pose.bones["Hips"]
    hips.location = hips.bone.matrix_local.to_quaternion().conjugated() @ pose.offset
    if frame is not None:
        hips.keyframe_insert("location", frame=frame)
