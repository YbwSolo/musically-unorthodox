"""MU-01's movement vocabulary: a small pose model with foot planting and arm reach, and the clip library.

Everything is written in the character's own axes (X to its left, Y to its back, Z up; metres as modelled,
1.9 tall). A pose is {bone: Quaternion}: the turn of that bone from the T-pose, carried along by its parents.
The same code drives Blender (for export) and can be read as the specification of each clip.
"""
import math
from mathutils import Quaternion, Vector, Euler
import mu01_rig
import mu_desk_layout as DESK

TAU = math.tau
BONES = mu01_rig.bones()
REST = {n: (Vector(h), Vector(t), p) for n, h, t, p in BONES}
ORDER = [b[0] for b in BONES]
I = Quaternion()


def E(rx=0.0, ry=0.0, rz=0.0):
    return Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ").to_quaternion()


def side(q, s):
    """Mirror a left-side turn for the right side."""
    if s == ".L": return q
    return Quaternion((q.w, q.x, -q.y, -q.z))


def msign(s):
    return 1.0 if s == ".L" else -1.0


class Pose:
    def __init__(self):
        self.r = {}
        self.offset = Vector((0, 0, 0))          # where the hips have moved to

    def turn(self, bone, q):
        self.r[bone] = self.r.get(bone, I) @ q
        return self

    def both(self, bone, q):
        self.turn(bone + ".L", q); self.turn(bone + ".R", side(q, ".R"))
        return self

    def world_turn(self, bone):
        """The total turn of a bone from the T-pose, parents included."""
        q = I; chain = []
        b = bone
        while b:
            chain.append(b); b = REST[b][2]
        for b in reversed(chain):
            q = q @ self.r.get(b, I)
        return q

    def head_of(self, bone):
        """Where the start of a bone is now."""
        h, _, p = REST[bone]
        if p is None:
            return h.copy()
        ph = REST[p][0]
        pos = self.head_of(p) + self.world_turn(p) @ (h - ph)
        if bone == "Hips":
            pos += self.offset
        return pos

    def tail_of(self, bone):
        h, t, _ = REST[bone]
        return self.head_of(bone) + self.world_turn(bone) @ (t - h)


def two_bone(root, target, l1, l2, pole):
    """Middle joint position for a two-bone limb from root to target, bending towards pole."""
    v = target - root
    d = max(1e-5, min(v.length, (l1 + l2) * 0.999))
    v = v.normalized() * d
    a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    h = math.sqrt(max(0.0, l1 * l1 - a * a))
    side_dir = pole - pole.project(v)
    side_dir = side_dir.normalized() if side_dir.length > 1e-6 else Vector((0, -1, 0))
    return root + v.normalized() * a + side_dir * h, root + v


def aim(pose, bone, child_point):
    """Turn a bone so that it points from its start to child_point, given its parents as they are."""
    h, t, p = REST[bone]
    parent_q = pose.world_turn(p) if p else I
    rest_dir = (t - h).normalized()
    want = parent_q.inverted() @ (child_point - pose.head_of(bone)).normalized()
    pose.r[bone] = rest_dir.rotation_difference(want)


def plant_feet(pose, lift=None):
    """Keep both feet where they stand in the T-pose, whatever the hips are doing. lift: {".L": (dx, dy, dz)}
    moves that foot's ankle from its standing place (a step, a tap, a jump)."""
    for s in (".L", ".R"):
        up, lo, ft = "UpperLeg" + s, "LowerLeg" + s, "Foot" + s
        for b in (up, lo, ft, "Toe" + s):
            pose.r.pop(b, None)
        hip = pose.head_of(up)
        ankle = REST[ft][0].copy()
        if lift and s in lift:
            ankle += Vector(lift[s])
        l1 = (REST[lo][0] - REST[up][0]).length
        l2 = (REST[ft][0] - REST[lo][0]).length
        knee, ankle = two_bone(hip, ankle, l1, l2, Vector((0.25 * msign(s), -1, 0)))
        aim(pose, up, knee)
        aim(pose, lo, ankle)
        # the shoe stays level with the floor
        pose.r[ft] = pose.world_turn(lo).inverted()
    return pose


def reach(pose, s, wrist, pole=None, hand=None):
    """Put a wrist at a point. pole: where the elbow leans (default down and a little back).
    hand: the hand's total turn from the T-pose, in character axes (default: follows the forearm)."""
    up, lo, hd = "UpperArm" + s, "ForeArm" + s, "Hand" + s
    for b in (up, lo, hd):
        pose.r.pop(b, None)
    sh = pose.head_of(up)
    l1 = (REST[lo][0] - REST[up][0]).length
    l2 = (REST[hd][0] - REST[lo][0]).length
    pole = Vector(pole) if pole is not None else Vector((0.3 * msign(s), 0.5, -1))
    elbow, w = two_bone(sh, Vector(wrist), l1, l2, pole)
    aim(pose, up, elbow)
    aim(pose, lo, w)
    if hand is not None:
        pose.r[hd] = pose.world_turn(lo).inverted() @ hand
    return pose


def hand_turn(s, fingers, palm):
    """The turn that points a hand's fingers along one direction with its palm facing another."""
    from mathutils import Matrix
    f0 = Vector((msign(s), 0, 0)); n0 = Vector((0, 0, -1))
    f1 = Vector(fingers).normalized()
    n1 = Vector(palm); n1 = (n1 - n1.project(f1)).normalized()
    A = Matrix((f0, n0, f0.cross(n0))).transposed()
    B = Matrix((f1, n1, f1.cross(n1))).transposed()
    return (B @ A.transposed()).to_quaternion()


# ---------------------------------------------------------------- the clips
def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def window(t, length, rise, fall=None):
    """0 at both ends of a one-off movement, 1 in the middle."""
    fall = fall or rise
    return ease(t / rise) * ease((length - t) / fall)


def stand(breath=0.0, sway=0.0):
    """The everyday stance: arms hanging with a soft bend, hands relaxed. breath and sway are -1..1."""
    p = Pose()
    p.both("UpperArm", E(0, 71 + 1.2 * breath, -7))
    p.both("ForeArm", E(0, 0, -17 - 2 * breath))
    p.both("Hand", E(0, 6, 0))
    p.both("Fingers1", E(0, 16, 0)); p.both("Fingers2", E(0, 18, 0))
    p.both("Thumb1", E(0, 0, 8))
    p.both("Shoulder", E(0, -2.0 * breath, 0))
    p.turn("Spine", E(0.5 * breath, 1.0 * sway, 0)); p.turn("Chest", E(1.0 * breath, 0.8 * sway, 0))
    p.turn("Head", E(-1.2 * breath, -1.5 * sway, 0))
    p.offset = Vector((0.007 * sway, 0, -0.004 + 0.003 * breath))
    return p


def idle(t):
    p = stand(math.sin(TAU * t / 4), math.sin(TAU * t / 4 + 0.9) * 0.6)
    p.turn("Head", E(0, 0, 2.0 * math.sin(TAU * t / 2)))
    p.turn("Fingers1.R", E(0, -6 * max(0, math.sin(TAU * t / 2)), 0))
    return plant_feet(p)


def idle_look(t):
    turn = math.sin(TAU * t / 6)
    p = stand(math.sin(TAU * t / 3), 0.5 * turn)
    p.turn("Spine", E(0, 0, 4 * turn)); p.turn("Chest", E(0, 0, 7 * turn))
    p.turn("Head", E(3 * math.sin(TAU * t / 3), 0, 25 * turn))
    p.offset += Vector((0.008 * turn, 0, 0))
    return plant_feet(p)


def groove(t):
    """Two beats long. The bounce is lowest and the head is down exactly on each beat (t = 0 and t = 1)."""
    beat = 0.5 + 0.5 * math.cos(TAU * t)
    sway = math.sin(math.pi * t)
    left = 0.5 + 0.5 * math.cos(TAU * t / 2)               # 1 on the first beat, 0 on the second
    p = Pose()
    p.offset = Vector((0.022 * sway, 0, -0.012 - 0.036 * beat))
    p.turn("Hips", E(0, -2.5 * sway, 4 * sway))
    p.turn("Spine", E(3.5 * beat, 2 * sway, -3 * sway)); p.turn("Chest", E(3 * beat, 2 * sway, -5 * sway))
    p.turn("Head", E(-3 + 11 * beat, -4 * sway, 5 * sway))
    for s, pump in ((".L", left), (".R", 1 - left)):
        k = 0.35 + 0.65 * pump * beat
        p.turn("Shoulder" + s, side(E(0, -5 * k, 0), s))
        p.turn("UpperArm" + s, side(E(0, 60 - 6 * k, -16 - 10 * k), s))
        p.turn("ForeArm" + s, side(E(0, 0, -62 - 26 * k), s))
        p.turn("Hand" + s, side(E(0, 10 + 14 * k, 0), s))
        p.turn("Fingers1" + s, side(E(0, 42, 0), s)); p.turn("Fingers2" + s, side(E(0, 46, 0), s))
        p.turn("Thumb1" + s, side(E(0, 0, 18), s))
    return plant_feet(p)


def wave(t):
    w = window(t, 2.4, 0.45, 0.5)
    p = stand(math.sin(TAU * t / 4) * 0.5)
    flap = math.sin(TAU * 2.1 * t)
    p.r["Shoulder.R"] = side(E(0, -2 - 12 * w, 0), ".R")
    p.r["UpperArm.R"] = side(E(0, 71 - 78 * w, -7 - 30 * w), ".R")
    p.r["ForeArm.R"] = side(E(0, -(62 + 18 * flap) * w, -17 * (1 - w)), ".R")
    p.r["Hand.R"] = side(E(0, 6 * (1 - w) - 10 * flap * w, 0), ".R")
    p.r["Fingers1.R"] = side(E(0, 16 * (1 - w), 0), ".R"); p.r["Fingers2.R"] = side(E(0, 18 * (1 - w), 0), ".R")
    p.turn("Chest", E(0, 3 * w, -4 * w)); p.turn("Head", E(-3 * w, 7 * w, -9 * w))
    p.offset += Vector((-0.008 * w, 0, 0))
    return plant_feet(p)


def flinch(t):
    e = math.sin(math.pi * math.sqrt(max(0.0, min(1.0, t / 0.7))))
    p = stand()
    p.offset += Vector((0, 0.035 * e, -0.03 * e))
    p.turn("Spine", E(-9 * e, 0, 0)); p.turn("Chest", E(-7 * e, 0, 0)); p.turn("Head", E(-10 * e, 0, 0))
    for s in (".L", ".R"):
        p.r["Shoulder" + s] = side(E(0, -14 * e, 0), s)
        p.r["UpperArm" + s] = side(E(0, 71 - 38 * e, -7 - 46 * e), s)
        p.r["ForeArm" + s] = side(E(0, 0, -17 - 92 * e), s)
        p.r["Fingers1" + s] = side(E(0, 16 - 16 * e, 0), s); p.r["Fingers2" + s] = side(E(0, 18 - 18 * e, 0), s)
    return plant_feet(p)


def think(t):
    w = math.sin(TAU * t / 3)
    p = stand(w * 0.6)
    p.turn("Spine", E(1, 0, -3)); p.turn("Chest", E(2, 0, -5))
    p.turn("Head", E(5 + 1.5 * w, 9 + 1.5 * w, -12))
    p.offset += Vector((-0.01, 0, 0))
    # right hand up under the visor, left hand on the hip
    reach(p, ".R", Vector((-0.165, -0.232, 1.135 + 0.004 * w)), pole=(-0.7, 0.3, -1),
          hand=hand_turn(".R", (0.42, -0.12, 0.9), (0.1, 1, 0)))
    p.r["Fingers1.R"] = side(E(0, 34, 0), ".R"); p.r["Fingers2.R"] = side(E(0, 50, 0), ".R")
    p.r["Thumb1.R"] = side(E(0, 0, -10), ".R")
    reach(p, ".L", Vector((0.285, -0.02, 0.955)), pole=(1, 0.5, 0.2),
          hand=hand_turn(".L", (-0.25, -0.45, -0.85), (-1, 0.1, 0.2)))
    p.r["Fingers1.L"] = E(0, 22, 0); p.r["Fingers2.L"] = E(0, 28, 0)
    return plant_feet(p)


def sleep(t):
    w = math.sin(TAU * t / 4)
    p = Pose()
    p.offset = Vector((0, 0.012, -0.024 + 0.004 * w))
    p.turn("Spine", E(8 + w, 0, 0)); p.turn("Chest", E(9 + 1.5 * w, 0, 0)); p.turn("Head", E(24 + 2 * w, 5, 0))
    p.both("Shoulder", E(0, 4 - w, 0))
    p.both("UpperArm", E(0, 78, -14)); p.both("ForeArm", E(0, 0, -8)); p.both("Hand", E(0, 10, 0))
    p.both("Fingers1", E(0, 24, 0)); p.both("Fingers2", E(0, 26, 0))
    return plant_feet(p)


def cheer(t):
    e = window(t, 1.6, 0.3, 0.35)
    hop = e * abs(math.sin(TAU * t / 0.8))
    crouch = e * max(0.0, 0.25 - abs(math.sin(TAU * t / 0.8))) * 4
    p = stand()
    p.offset += Vector((0, 0, 0.075 * hop - 0.03 * crouch))
    p.turn("Spine", E(-4 * e, 0, 0)); p.turn("Chest", E(-5 * e, 0, 0)); p.turn("Head", E(-9 * e, 0, 0))
    shake = math.sin(TAU * t / 0.4)
    for s in (".L", ".R"):
        p.r["Shoulder" + s] = side(E(0, -14 * e, 0), s)
        p.r["UpperArm" + s] = side(E(0, 71 - 109 * e, -7 - 8 * e), s)
        p.r["ForeArm" + s] = side(E(0, -(4 + 9 * shake) * e, -17 * (1 - e)), s)
        p.r["Hand" + s] = side(E(0, 6 * (1 - e), 0), s)
        p.r["Fingers1" + s] = side(E(0, 16 * (1 - e), 0), s); p.r["Fingers2" + s] = side(E(0, 18 * (1 - e), 0), s)
    lift = {s: (0, 0, 0.075 * hop) for s in (".L", ".R")}
    return plant_feet(p, lift)


def idle_stretch(t):
    b = window(t, 4.0, 1.3, 1.1)
    hold = math.sin(TAU * t / 1.3)
    p = stand(math.sin(TAU * t / 4) * 0.4)
    p.turn("Spine", E(-6 * b, 0, 2 * hold * b)); p.turn("Chest", E(-7 * b, 0, 3 * hold * b)); p.turn("Head", E(-12 * b, 0, 0))
    p.offset += Vector((0, 0, 0.006 * b))
    for s in (".L", ".R"):
        p.r["Shoulder" + s] = side(E(0, -16 * b, 0), s)
        p.r["UpperArm" + s] = side(E(0, 71 - 108 * b, -7 - 6 * b), s)
        p.r["ForeArm" + s] = side(E(0, 6 * b, -17 * (1 - b)), s)
        p.r["Hand" + s] = side(E(0, 6 - 26 * b, 0), s)
        p.r["Fingers1" + s] = side(E(0, 16 - 22 * b, 0), s); p.r["Fingers2" + s] = side(E(0, 18 - 18 * b, 0), s)
    return plant_feet(p)


def work(t):
    """At the console: the right hand rides one channel fader, then another; the left rests on a bus fader.
    Shown only while something is really being changed."""
    p = Pose()
    nod = math.sin(TAU * t / 4)
    p.offset = Vector((0, -0.012, -0.012))
    p.turn("Spine", E(6, 0, 0)); p.turn("Chest", E(6 + 0.6 * nod, 0, 0))
    p.turn("Head", E(3 + 2 * nod, 0, 7 * math.sin(TAU * t / 4 + 0.6)))
    p.both("Shoulder", E(0, -3, 0))
    fingers = Vector((0, -0.6, -0.8)); palm = Vector((0, 0.8, -0.6))
    # right hand: fader 3 for the first half, fader 5 for the second, lifting as it crosses
    hop = ease((t - 1.6) / 0.4) - ease((t - 3.6) / 0.4)
    lift = 0.03 * math.sin(math.pi * hop) if 0 < hop < 1 else 0.0
    x = DESK.FADER_X[3] + (DESK.FADER_X[5] - DESK.FADER_X[3]) * hop
    v = 0.55 + 0.22 * math.sin(TAU * t / 2)
    tip = DESK.fader_point(x, v) + DESK.Nrm * lift
    reach(p, ".R", tip - fingers.normalized() * 0.235, pole=(-0.7, 0.4, -1), hand=hand_turn(".R", fingers, palm))
    tip = DESK.fader_point(DESK.FADER_X[9], 0.6 + 0.05 * math.sin(TAU * t / 4 + 2.0))
    reach(p, ".L", tip - fingers.normalized() * 0.235, pole=(0.7, 0.4, -1), hand=hand_turn(".L", fingers, palm))
    p.both("Fingers1", E(0, 10, 0)); p.both("Fingers2", E(0, 22, 0)); p.both("Thumb1", E(0, 0, 6))
    return plant_feet(p)


#         name           function      seconds  loops
CLIPS = [("Idle",        idle,         4.0, True),
         ("IdleLook",    idle_look,    6.0, True),
         ("Groove",      groove,       2.0, True),
         ("Think",       think,        3.0, True),
         ("Sleep",       sleep,        4.0, True),
         ("Work",        work,         4.0, True),
         ("Wave",        wave,         2.4, False),
         ("Flinch",      flinch,       0.7, False),
         ("Cheer",       cheer,        1.6, False),
         ("IdleStretch", idle_stretch, 4.0, False)]
FPS = 30
