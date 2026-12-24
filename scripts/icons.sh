#!/bin/bash
# Draw every size of the app's icon from assets/icon.svg. Needs macOS (sips).
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
svg=assets/icon.svg
png() { sips -s format png -z "$3" "$3" "$1" --out "$2" >/dev/null; }

# iOS: one square without transparency; the system rounds it.
png $svg "$tmp/ios.png" 1024
sips -s format jpeg -s formatOptions 100 "$tmp/ios.png" --out "$tmp/ios.jpg" >/dev/null
png "$tmp/ios.jpg" "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png" 1024

# Android: the fish alone, over the paper in drawable/ic_launcher_background.xml
# (drawn there once more: change both); and whole icons for old versions.
python3 - "$svg" "$tmp" <<'PY'
import re, sys
svg, tmp = open(sys.argv[1]).read(), sys.argv[2]
edge = '<rect id="edge" width="1024" height="1024"'
paper = re.compile(r'<g id="paper">.*?</g>\s*<path[^>]*/>\s*</g>', re.S)
assert edge in svg and paper.search(svg)
fish = paper.sub("", svg).replace('viewBox="0 0 1024 1024"', 'viewBox="-256 -256 1536 1536"')
open(tmp + "/fish.svg", "w").write(fish)
for name, corner in ("square", 220), ("round", 512):
    open(f"{tmp}/{name}.svg", "w").write(svg.replace(edge, f'{edge} rx="{corner}"'))
# A Mac's own icons keep this much free around them.
mac = svg.replace(edge, f'{edge} rx="230"').replace('viewBox="0 0 1024 1024"', 'viewBox="-124 -124 1272 1272"')
open(tmp + "/mac.svg", "w").write(mac)
PY
for size in mdpi:48:108 hdpi:72:162 xhdpi:96:216 xxhdpi:144:324 xxxhdpi:192:432; do
	IFS=: read -r name whole layer <<< "$size"
	to=android/app/src/main/res/mipmap-$name
	png "$tmp/fish.svg" $to/ic_launcher_foreground.png $layer
	png "$tmp/square.svg" $to/ic_launcher.png $whole
	png "$tmp/round.svg" $to/ic_launcher_round.png $whole
done

# The web: whole squares, which phones round themselves.
cp $svg public/icon.svg
for size in 180 192 512; do png $svg public/icon-$size.png $size; done

# Computers: a set for the Mac, and for Windows several in one file.
to=desktop/icons
mkdir -p $to "$tmp/icon.iconset"
for size in 16 32 128 256 512; do
	png "$tmp/mac.svg" "$tmp/icon.iconset/icon_${size}x$size.png" $size
	png "$tmp/mac.svg" "$tmp/icon.iconset/icon_${size}x$size@2x.png" $((size * 2))
done
iconutil -c icns "$tmp/icon.iconset" -o $to/icon.icns
png "$tmp/mac.svg" $to/icon.png 512
for size in 16 24 32 48 64 256; do png "$tmp/square.svg" "$tmp/win-$size.png" $size; done
python3 - "$tmp" $to/icon.ico <<'PY'
import struct, sys
sizes = 32, 16, 24, 48, 64, 256
images = [open(f"{sys.argv[1]}/win-{size}.png", "rb").read() for size in sizes]
at, head = 6 + 16 * len(sizes), struct.pack("<3H", 0, 1, len(sizes))
for size, image in zip(sizes, images):
    head += struct.pack("<4B2H2I", size % 256, size % 256, 0, 0, 1, 32, len(image), at)
    at += len(image)
open(sys.argv[2], "wb").write(head + b"".join(images))
PY
