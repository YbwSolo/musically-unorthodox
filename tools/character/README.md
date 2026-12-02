# MU-01 character pipeline

Turns the studio's original MU-01 model into the files the plugin draws. Every step is a script, so the
result can be rebuilt from the original at any time and nothing is edited by hand along the way.

The original (a Blender scene with the 196,860-triangle character and its 8K texture) is **not** in this
repository. It is never written to: the first step opens it, copies what it needs and saves elsewhere.

```
tools/character/build_all.sh <original.blend> <work-dir> <out-dir>
cp <out-dir>/mu01_*.glb ui2/public/models/
```

Needs Python 3.13 with `bpy` (Blender as a Python module, 5.x), `xatlas`, `numpy`, `scipy` and `Pillow`.
About two and a half minutes on two processor cores.

| Step | Script | What it does |
| --- | --- | --- |
| 1 | `build_low.py` | Cleans the original (stray fragments, feet on the floor) and makes three reduced meshes: 30,000, 15,000 and 7,000 triangles. Joints, hands, the face opening and the headphones keep more triangles than flat cloth |
| 2 | `step2_bake.py` | Gives each reduced mesh a new texture layout and transfers the original's colour, roughness, metal and surface detail (as a normal map) onto it |
| 3 | `step3_textures.py` | Removes the painted eyes so the live face can be drawn there, turns the visor into black glass, packs roughness and metal, and makes the glow picture (headphone badges, chest badge, piano-key soles) |
| 4 | `step4_rig.py` | Three material zones, the visor and chest screens, the 30-bone skeleton and the skin weights (`mu01_rig.py`) |
| 5 | `step5_export.py` | Bakes the clip library (`mu01_motion.py`) onto the skeleton and writes the GLB |
| desk | `build_desk.py` | Builds the MU console from boxes and cylinders (about 5,700 triangles, no textures). `mu_desk_layout.py` holds its position and fader layout, shared with the movements so MU-01's hands land on the faders |

## What to know before changing it

- **This is an automated reduction, not hand retopology.** The triangles follow the shape, not the way the
  body bends. It deforms well for the movements in the clip library (see the test poses below). A modeller
  redrawing the mesh by hand would still do better at extreme poses.
- **The four fingers are one piece** on the original, so each hand has two finger bones (curl) and two thumb
  bones, not a chain per finger.
- **The arms are short** (wrist reach about 0.27 units from the shoulder on a 1.9-unit character) and the
  headphones are wide, so raised arms go up and out, not straight up.
- **Weights are written from position** (`mu01_rig.weights`): smooth bands across each joint, then relaxed
  over the surface. They do not depend on the triangle layout, so all three versions move alike.
- **Clips are code** (`mu01_motion.py`). A pose is a turn per bone in the character's own axes; feet are kept
  planted and hands are placed by reach targets. `anim_preview.py` renders any moment of any clip.

## Looking at the result

```
python3 -I pose_test.py <work>/step4_MU01_lod0.blend poses.blend     # six test poses on frames 1 to 6
MU_FRAME=4 python3 -I render_views.py poses.blend "MU01_body|Visor|ChestDisplay" out "front:0:5:1:0.5"
python3 -I anim_preview.py <work>/step4_MU01_lod0.blend out "Think:0.5,Cheer:0.6"
python3 -I render_clay.py <work>/step1.blend MU01_lod0 out           # grey render with triangle edges
```
