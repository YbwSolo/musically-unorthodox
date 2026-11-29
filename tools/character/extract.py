"""Pull the original MU-01 and desk out of the scene: textures as PNG, mesh data as npz, desk as GLB."""
import sys, os
import bpy, numpy as np

src, outdir = sys.argv[1:3]
bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
os.makedirs(outdir, exist_ok=True)

for name, short in (("texture_0.png", "base"), ("texture_0_metallic.png", "metal"),
                    ("texture_0_normal.png", "normal"), ("texture_0_roughness.png", "rough")):
    im = bpy.data.images[name]
    w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[::-1]                    # top row first
    np.save(os.path.join(outdir, f"{short}_{w}.npy"), (np.clip(px, 0, 1) * 255 + 0.5).astype(np.uint8))
    print(short, w, h, im.colorspace_settings.name, im.channels)

o = bpy.data.objects["output"]
me = o.data
mw = np.array(o.matrix_world)
v = np.empty(len(me.vertices) * 3, dtype=np.float32); me.vertices.foreach_get("co", v)
v = v.reshape(-1, 3)
v = (np.c_[v, np.ones(len(v))] @ mw.T)[:, :3]
me.calc_loop_triangles()
tri = np.empty(len(me.loop_triangles) * 3, dtype=np.int32); me.loop_triangles.foreach_get("vertices", tri)
tl = np.empty(len(me.loop_triangles) * 3, dtype=np.int32); me.loop_triangles.foreach_get("loops", tl)
uv = np.empty(len(me.loops) * 2, dtype=np.float32); me.uv_layers[0].data.foreach_get("uv", uv)
np.savez(os.path.join(outdir, "mesh.npz"), v=v.astype(np.float32), tri=tri.reshape(-1, 3), tri_loops=tl.reshape(-1, 3), uv=uv.reshape(-1, 2))
print("mesh", v.shape, tri.shape[0] // 3, v.min(0), v.max(0))
