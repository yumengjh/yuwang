#!/bin/bash
# Take the editor, the board, the look and the emoji font from a checkout of their repository,
# until the versions this app needs are on npm: scripts/update-editor.sh /path/to/editor-start
# Afterwards run `npm install` (this unpacks them as well, so that is optional).
set -e
cd "$(dirname "$0")/.."
source="${1:?path of the editor-start repository}/packages"
for part in folio:yueditor:react.js board:yueboard:block.js float-glass:float-glass:react.js; do
	IFS=: read -r folder name entry <<< "$part"
	[ -f "$source/$folder/dist/$entry" ] || { echo "build it first: $source/$folder/dist is missing"; exit 1; }
done
# The emoji after the editor: clearing the editor's old package takes theirs too.
for part in folio:yueditor board:yueboard float-glass:float-glass emoji:yueditor-emoji; do
	IFS=: read -r folder name <<< "$part"
	rm -f vendor/yumg-$name*.tgz
	packed=$(npm pack "$source/$folder" --pack-destination vendor --ignore-scripts --silent | tail -1)
	mv "vendor/$packed" "vendor/yumg-$name.tgz"
	rm -rf "node_modules/@yumg/$name" && mkdir -p "node_modules/@yumg/$name"
	tar xzf "vendor/yumg-$name.tgz" -C "node_modules/@yumg/$name" --strip-components 1
	echo "$packed, $(du -h "vendor/yumg-$name.tgz" | cut -f1)"
done
