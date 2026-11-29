"""Step 3 of the MU-01 pipeline: finish the texture set for one reduced mesh.

usage: python3 step3_textures.py <bake-dir> <lod-name> <out-dir>

 - the eyes painted on the visor are removed, so the live face can be drawn there instead
 - the visor glass becomes glossy black glass
 - occlusion / roughness / metal are packed into one picture (the layout glTF expects)
 - a glow picture marks the parts that light up: the headphone badges, the chest letters, the piano-key soles
Everything is located by where it sits on the body (a position is known for every texel), so the same
script works for every level of detail.
"""
import sys, os, json
import numpy as np
from PIL import Image
from scipy import ndimage

bakedir, lod, outdir = sys.argv[1:4]
os.makedirs(outdir, exist_ok=True)
L = lambda n, m: np.asarray(Image.open(os.path.join(bakedir, f"{lod}_{n}.png")).convert(m))
base = L("base", "RGB").astype(np.float32) / 255
rough = L("rough", "L").astype(np.float32) / 255
metal = L("metal", "L").astype(np.float32) / 255
normal = L("normal", "RGB").copy()
pos = np.load(os.path.join(bakedir, f"{lod}_pos.npy"))
P = pos[..., :3]; cov = pos[..., 3] > 0.5
# the bake extends colours past the chart edges; do the same for positions so masks reach into the margin
idx = ndimage.distance_transform_edt(~cov, return_distances=False, return_indices=True)
P = P[idx[0], idx[1]]
x, y, z = P[..., 0], P[..., 1], P[..., 2]
ax = np.abs(x)
mx, mn = base.max(-1), base.min(-1)
lum = base.mean(-1); sat = (mx - mn) / np.maximum(mx, 1e-3)
led = (lum > 0.26) & (sat > 0.15) & (sat < 0.66) & (base[..., 0] > base[..., 2])     # the pale gold of the light-up dots

# ---- visor: fit the glass sphere, then work in angles around it ----
glass0 = cov & (y < -0.10) & (z > 1.36) & (z < 1.70) & (ax < 0.26) & (lum < 0.05) & (rough < 0.25)
pts = P[glass0]
A = np.c_[2 * pts, np.ones(len(pts))]
sol = np.linalg.lstsq(A, (pts ** 2).sum(1), rcond=None)[0]
c = sol[:3]; r = float(np.sqrt(sol[3] + c @ c))
d = np.linalg.norm(P - c, axis=-1)
v = (P - c) / np.maximum(d[..., None], 1e-6)
az = np.degrees(np.arctan2(v[..., 0], -v[..., 1]))
el = np.degrees(np.arcsin(np.clip(v[..., 2], -1, 1)))
on = (np.abs(d - r) < 0.008) & (y < c[1])
eyes = on & (np.abs(az) > 2) & (np.abs(az) < 44) & (el > -31) & (el < 3)
eyes = ndimage.binary_dilation(eyes & (lum > 0.035), iterations=3) & on
glass = on & (np.abs(az) < 62) & (el > -40) & (el < 34) & ((lum < 0.06) | eyes)
base[eyes] = 0.004
normal[eyes] = (128, 128, 255)
base[glass] = np.minimum(base[glass], 0.012)
rough[glass] = 0.07
metal[glass] = 0.0

# ---- chest screen: measure the recessed panel under the MU badge ----
panel = cov & (ax < 0.075) & (z > 0.99) & (z < 1.105) & (y < -0.165) & (y > -0.1765)
px, pz = x[panel], z[panel]
chest = {"x0": float(np.percentile(px, 1)), "x1": float(np.percentile(px, 99)),
         "z0": float(np.percentile(pz, 1)), "z1": float(np.percentile(pz, 99)),
         "y": float(np.median(y[panel]))}

# ---- glow ----
ears = (ax > 0.33) & (z > 1.33) & (z < 1.68) & led
badge = (ax < 0.07) & (z > 1.125) & (z < 1.20) & (y < -0.16) & led
keys = (z < 0.065) & (lum > 0.42) & (sat < 0.4)
glow = ndimage.binary_dilation(ears | badge | keys, iterations=1)
soft = ndimage.gaussian_filter(glow.astype(np.float32), 0.8)
emissive = np.clip(base * soft[..., None] * 1.15, 0, 1)

orm = np.dstack([np.ones_like(rough), rough, metal])
S = lambda a, n: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(outdir, f"{lod}_{n}.png"))
S(base, "base"); S(orm, "orm"); S(emissive, "emissive")
Image.fromarray(normal).save(os.path.join(outdir, f"{lod}_normal.png"))
info = {"visor": {"centre": [float(t) for t in c], "radius": r}, "chest": chest,
        "glow_texels": {"ears": int(ears.sum()), "badge": int(badge.sum()), "keys": int(keys.sum())},
        "eye_texels": int(eyes.sum()), "glass_texels": int(glass.sum())}
json.dump(info, open(os.path.join(outdir, f"{lod}_info.json"), "w"), indent=1)
print(json.dumps(info))
