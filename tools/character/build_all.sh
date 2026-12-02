#!/bin/sh
# The whole MU-01 pipeline, from the untouched original to the three GLB files the plugin loads.
# usage: build_all.sh <original.blend> <work-dir> <out-dir>
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$1"; WORK="$2"; OUT="$3"
mkdir -p "$WORK" "$OUT"
python3 -I "$HERE/build_low.py" "$SRC" "$WORK/step1.blend" 30000,15000,7000
for spec in "MU01_lod0 2048 1024 high" "MU01_lod1 1024 512 low" "MU01_lod2 512 256 min"; do
  set -- $spec
  python3 -I "$HERE/step2_bake.py" "$WORK/step1.blend" "$1" "$2" "$WORK/bake" "$WORK/step2_$1.blend"
  python3 "$HERE/step3_textures.py" "$WORK/bake" "$1" "$WORK/tex"
  python3 -I "$HERE/step4_rig.py" "$WORK/step2_$1.blend" "$1" "$WORK/tex" "$WORK/step4_$1.blend"
  python3 -I "$HERE/step5_export.py" "$WORK/step4_$1.blend" "$OUT/mu01_$4.glb" "$WORK/step5_$1.blend" "$3"
done
python3 -I "$HERE/build_desk.py" "$OUT/mu_desk.glb" "$WORK/desk.blend"
ls -la "$OUT"
