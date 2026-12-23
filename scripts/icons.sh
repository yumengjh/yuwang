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

# Android: the fish alone, small enough for any mask; and whole icons for old versions.
sed -e 's/viewBox="0 0 1024 1024"/viewBox="-256 -256 1536 1536"/' -e '/id="ground"/d' $svg > "$tmp/fish.svg"
sed -e 's/id="ground"/rx="220"/' $svg > "$tmp/square.svg"
sed -e 's/id="ground"/rx="512"/' -e 's/<g id="fish">/<g transform="translate(92 82) scale(.82)">/' $svg > "$tmp/round.svg"
for size in mdpi:48:108 hdpi:72:162 xhdpi:96:216 xxhdpi:144:324 xxxhdpi:192:432; do
	IFS=: read -r name whole layer <<< "$size"
	to=android/app/src/main/res/mipmap-$name
	png "$tmp/fish.svg" $to/ic_launcher_foreground.png $layer
	png "$tmp/square.svg" $to/ic_launcher.png $whole
	png "$tmp/round.svg" $to/ic_launcher_round.png $whole
done
cp $svg public/icon.svg
