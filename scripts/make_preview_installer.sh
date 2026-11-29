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

pkgbuild --root pkgroot --identifier com.musicallyunorthodox.mu2preview.pkg --version "$VERSION" \
         --install-location / "dist-preview/MU2-Preview-$VERSION-Mac.pkg"
rm -rf pkgroot
ls -la dist-preview
