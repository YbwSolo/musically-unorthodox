#!/bin/bash
# MU 2.0 preview: packages the preview plugin (AU, VST3, standalone app) into a double-click .pkg.
# It installs beside the released plugin under its own name, so nothing a student uses is replaced.
# Usage: bash scripts/make_preview_installer.sh <artefacts dir> <build number>
set -e
cd "$(dirname "$0")/.."
ART="${1:-build/MusicallyUnorthodox_artefacts/Release}"
BUILD="${2:-0}"
NAME="MU 2 Preview"
VERSION="2.0.$BUILD"

AU="$ART/AU/$NAME.component"
VST3="$ART/VST3/$NAME.vst3"
APP="$ART/Standalone/$NAME.app"
[ -d "$AU" ] || { echo "AU not found at $AU"; exit 1; }
[ -d "$VST3" ] || { echo "VST3 not found at $VST3"; exit 1; }

rm -rf dist-preview pkgroot
mkdir -p dist-preview pkgroot/Library/Audio/Plug-Ins/Components pkgroot/Library/Audio/Plug-Ins/VST3
cp -R "$AU" pkgroot/Library/Audio/Plug-Ins/Components/
cp -R "$VST3" pkgroot/Library/Audio/Plug-Ins/VST3/
if [ -d "$APP" ]; then mkdir -p pkgroot/Applications; cp -R "$APP" pkgroot/Applications/; fi

# Ad-hoc signed, like the released plugin: macOS will still ask before the first install.
codesign --force --deep --sign - "pkgroot/Library/Audio/Plug-Ins/Components/$NAME.component" || true
codesign --force --deep --sign - "pkgroot/Library/Audio/Plug-Ins/VST3/$NAME.vst3" || true
[ -d "pkgroot/Applications/$NAME.app" ] && codesign --force --deep --sign - "pkgroot/Applications/$NAME.app" || true

# After installing, hand the two plugin bundles to the person at the keyboard, so the preview can update itself
# later without asking for an administrator password (the released plugin's installer does the same).
rm -rf pkgscripts && mkdir pkgscripts
cat > pkgscripts/postinstall <<'POST'
#!/bin/bash
OWNER="$(stat -f%Su /dev/console 2>/dev/null)"
if [ -n "$OWNER" ] && [ "$OWNER" != "root" ]; then
  chown -R "$OWNER" "/Library/Audio/Plug-Ins/Components/MU 2 Preview.component" 2>/dev/null || true
  chown -R "$OWNER" "/Library/Audio/Plug-Ins/VST3/MU 2 Preview.vst3" 2>/dev/null || true
fi
exit 0
POST
chmod +x pkgscripts/postinstall

pkgbuild --root pkgroot --scripts pkgscripts --identifier com.musicallyunorthodox.mu2preview.pkg --version "$VERSION" \
         --install-location / "dist-preview/MU2-Preview-Mac.pkg"

# The preview's own update feed: the bundles as one zip, and latest.json saying which build it is. These are
# published under names that never change, in one pre-release that every preview build replaces, which is where
# an installed preview looks. The released plugin's feed is a different address and is never touched.
ZIP="MU2-Preview-bundles.zip"
( cd pkgroot/Library/Audio/Plug-Ins && zip -qry "../../../../dist-preview/$ZIP" Components VST3 )
rm -rf pkgroot pkgscripts
SHA="$(shasum -a 256 "dist-preview/$ZIP" | cut -d' ' -f1)"
BUILDNUM="$BUILD" VERSION="$VERSION" ZIPFILE="$ZIP" ZIPSHA="$SHA" python3 - <<'PY'
import json, os, subprocess
e = os.environ
try:
    body = subprocess.run(["git", "log", "-1", "--pretty=%B"], capture_output=True, text=True).stdout
except Exception:
    body = ""
lines = [l for l in body.splitlines() if not l.startswith(("Co-Authored-By", "Claude-Session"))][:22]
feed = {"build": int(e["BUILDNUM"]), "version": e["VERSION"], "file": e["ZIPFILE"], "sha256": e["ZIPSHA"], "notes": "\n".join(lines).strip()}
open("dist-preview/latest.json", "w").write(json.dumps(feed, indent=1) + "\n")
PY
ls -la dist-preview
cat dist-preview/latest.json
