"""Where the MU console stands and how its top is laid out. Shared by the model (build_desk.py) and by
MU-01's movements (mu01_motion.py), so his hands land where the faders really are."""
import math
from mathutils import Matrix, Vector

TILT = math.radians(20)
W, D, T = 0.92, 0.50, 0.075                 # top: width, depth, slab thickness
HIGH_EDGE = Vector((0, -0.215, 0.99))       # middle of the edge nearest MU-01
Yax = Vector((0, math.cos(TILT), math.sin(TILT)))      # along the top, from the viewer's edge up to MU-01's
Nrm = Vector((0, -math.sin(TILT), math.cos(TILT)))     # straight out of the top
CENTRE = HIGH_EDGE - Yax * (D / 2)
TOP = Matrix.Translation(CENTRE) @ Matrix.Rotation(TILT, 4, "X")

FADER_X = [-0.405 + i * 0.054 for i in range(8)] + [0.115 + j * 0.068 for j in range(4)]
FADER_Y0, TRAVEL = 0.085, 0.125


def fader_point(x, value, lift=0.02):
    """The top of a fader cap at position x across the desk, value 0..1 along its slot."""
    return TOP @ Vector((x, FADER_Y0 + TRAVEL * value, lift))
