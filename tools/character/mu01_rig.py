"""MU-01's skeleton and skin weights, shared by every level of detail.

The character is one fused shell in a T-pose, 1.9 units tall, feet on z = 0, facing -Y, its left side at +X.
Joint positions were measured from the original mesh. Weights are written directly from where each vertex
sits on the body (smooth bands across each joint), then relaxed over the surface, so the result does not
depend on the triangle layout and is the same on every level of detail.
"""
import numpy as np

# name: (head, tail, parent)   left side only for limbs; the right side is mirrored
CENTRE = {
    "Root":  ((0, 0, 0), (0, 0, 0.12), None),
    "Hips":  ((0, 0.01, 0.80), (0, 0.01, 0.92), "Root"),
    "Spine": ((0, 0.01, 0.92), (0, 0.01, 1.05), "Hips"),
    "Chest": ((0, 0.01, 1.05), (0, 0.01, 1.26), "Spine"),
    "Neck":  ((0, 0.0, 1.26), (0, 0.0, 1.33), "Chest"),
    "Head":  ((0, 0.0, 1.33), (0, 0.0, 1.85), "Neck"),
}
LEFT = {
    "Shoulder": ((0.07, 0.01, 1.20), (0.21, 0.02, 1.185), "Chest"),
    "UpperArm": ((0.21, 0.02, 1.185), (0.355, 0.02, 1.18), "Shoulder"),
    "ForeArm":  ((0.355, 0.02, 1.18), (0.475, 0.02, 1.18), "UpperArm"),
    "Hand":     ((0.475, 0.02, 1.18), (0.655, 0.03, 1.18), "ForeArm"),
    "Fingers1": ((0.655, 0.03, 1.18), (0.71, 0.03, 1.175), "Hand"),
    "Fingers2": ((0.71, 0.03, 1.175), (0.77, 0.03, 1.165), "Fingers1"),
    "Thumb1":   ((0.555, -0.035, 1.17), (0.61, -0.058, 1.15), "Hand"),
    "Thumb2":   ((0.61, -0.058, 1.15), (0.665, -0.07, 1.13), "Thumb1"),
    "UpperLeg": ((0.165, 0.0, 0.76), (0.17, -0.005, 0.50), "Hips"),
    "LowerLeg": ((0.17, -0.005, 0.50), (0.17, 0.01, 0.215), "UpperLeg"),
    "Foot":     ((0.17, 0.01, 0.215), (0.17, -0.14, 0.05), "LowerLeg"),
    "Toe":      ((0.17, -0.14, 0.05), (0.17, -0.30, 0.05), "Foot"),
}


def bones():
    """[(name, head, tail, parent)] in parent-first order."""
    out = [(n, h, t, p) for n, (h, t, p) in CENTRE.items()]
    for side, sx in ((".L", 1), (".R", -1)):
        for n, (h, t, p) in LEFT.items():
            par = p + side if p in LEFT else p
            out.append((n + side, (h[0] * sx, h[1], h[2]), (t[0] * sx, t[1], t[2]), par))
    return out


def S(t, a, b):
    u = np.clip((t - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


def weights(co, edges, relax=4):
    """co: (n,3) rest positions. edges: (m,2) vertex pairs. Returns (names, W) with W (n, bones), rows sum to 1,
    at most four non-zero entries per row."""
    names = [b[0] for b in bones()]
    ix = {n: i for i, n in enumerate(names)}
    n = len(co)
    W = np.zeros((n, len(names)), np.float32)
    x, y, z = co[:, 0], co[:, 1], co[:, 2]
    ax = np.abs(x)

    # how much of each vertex belongs to an arm, a leg, the head, the trunk
    arm_z = S(z, 1.03, 1.075) * (1 - S(z, 1.285, 1.315))
    arm = S(ax, 0.20, 0.275) * arm_z
    head = S(z, 1.275, 1.345) * (1 - arm)
    leg = (1 - S(z, 0.70, 0.84)) * (1 - arm)
    trunk = np.clip(1 - arm - head - leg, 0, 1)

    # trunk, bottom to top
    hips = 1 - S(z, 0.87, 0.97)
    chest = S(z, 1.0, 1.10)
    spine = np.clip(1 - hips - chest, 0, 1)
    W[:, ix["Hips"]] += trunk * hips
    W[:, ix["Spine"]] += trunk * spine
    W[:, ix["Chest"]] += trunk * chest
    # the neck takes a share of the band where the trunk hands over to the head
    neck_band = np.exp(-((z - 1.30) / 0.035) ** 2) * 0.45 * (1 - arm)
    W[:, ix["Neck"]] += neck_band
    W[:, ix["Head"]] += head * (1 - 0.45 * np.exp(-((z - 1.30) / 0.035) ** 2))

    for side, sgn in ((".L", 1.0), (".R", -1.0)):
        on = (x * sgn > 0).astype(np.float32)
        on_soft = S(x * sgn, -0.012, 0.012)                    # the crotch and spine line share both sides

        # ---- arm chain, by distance out from the body ----
        a = arm * on
        upper = 1 - S(ax, 0.335, 0.385)
        fore = S(ax, 0.335, 0.385) * (1 - S(ax, 0.455, 0.495))
        hand = S(ax, 0.455, 0.495)
        clav = (1 - S(ax, 0.22, 0.30)) * 0.5
        f1 = S(ax, 0.64, 0.672) * (1 - S(ax, 0.698, 0.724))
        f2 = S(ax, 0.698, 0.724)
        # the thumb sits on the front edge of the palm
        along = (ax - 0.555) * 0.86 + (-y - 0.035) * 0.36 + (1.17 - z) * 0.36      # distance along the thumb
        thumb = S(-y, 0.030, 0.044) * S(ax, 0.535, 0.56) * (1 - S(ax, 0.675, 0.70)) * hand
        t2 = S(along, 0.045, 0.07)
        palm = np.clip(hand - f1 - f2, 0, 1) * (1 - thumb)
        fingers_share = 1 - thumb
        W[:, ix["Shoulder" + side]] += a * upper * clav
        W[:, ix["UpperArm" + side]] += a * upper * (1 - clav)
        W[:, ix["ForeArm" + side]] += a * fore
        W[:, ix["Hand" + side]] += a * palm
        W[:, ix["Fingers1" + side]] += a * f1 * fingers_share
        W[:, ix["Fingers2" + side]] += a * f2 * fingers_share
        W[:, ix["Thumb1" + side]] += a * thumb * (1 - t2)
        W[:, ix["Thumb2" + side]] += a * thumb * t2
        # the part of the shoulder that is still trunk leans on the collar bone a little
        W[:, ix["Shoulder" + side]] += trunk * on * S(ax, 0.10, 0.20) * S(z, 1.08, 1.16) * 0.35

        # ---- leg chain, by height ----
        l = leg * on_soft
        thigh = S(z, 0.44, 0.56)
        shin = (1 - S(z, 0.44, 0.56)) * S(z, 0.185, 0.245)
        foot = 1 - S(z, 0.185, 0.245)
        toe = foot * S(-y, 0.115, 0.165)
        W[:, ix["UpperLeg" + side]] += l * thigh
        W[:, ix["LowerLeg" + side]] += l * shin
        W[:, ix["Foot" + side]] += l * (foot - toe)
        W[:, ix["Toe" + side]] += l * toe
        # where the leg band meets the trunk, the rest goes to the hips
    W[:, ix["Hips"]] += np.clip(1 - W.sum(1), 0, 1) * (z < 0.9)

    s = W.sum(1, keepdims=True)
    W /= np.maximum(s, 1e-6)

    # relax over the surface so no band edge shows as a crease
    if relax and len(edges):
        e0, e1 = edges[:, 0], edges[:, 1]
        deg = np.zeros(n, np.float32)
        np.add.at(deg, e0, 1); np.add.at(deg, e1, 1)
        for _ in range(relax):
            acc = np.zeros_like(W)
            np.add.at(acc, e0, W[e1]); np.add.at(acc, e1, W[e0])
            W = 0.5 * W + 0.5 * acc / np.maximum(deg[:, None], 1)

    # at most four bones per vertex, as real-time skinning expects
    order = np.argsort(-W, axis=1)
    keep = np.zeros_like(W, dtype=bool)
    np.put_along_axis(keep, order[:, :4], True, axis=1)
    W = np.where(keep & (W > 0.004), W, 0)
    W /= np.maximum(W.sum(1, keepdims=True), 1e-6)
    return names, W
