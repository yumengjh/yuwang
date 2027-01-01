#!/bin/bash
# Take the editor, its plugins, the look and the fonts from a checkout of their repository,
# until the versions this app needs are on npm: scripts/update-editor.sh /path/to/editor-start
# The sync core of the server and the MCP server come along as source.
# Afterwards run `npm install` (this unpacks them as well, so that is optional).
set -e
cd "$(dirname "$0")/.."
source="${1:?path of the editor-start repository}/packages"
for part in folio:react.js board:block.js todo:tasks.js timetable:lessons.js math:index.js mermaid:index.js outline:index.js paper:index.js place:index.js images:index.js clipboard:index.js agent:index.js float-glass:react.js; do
	IFS=: read -r folder entry <<< "$part"
	[ -f "$source/$folder/dist/$entry" ] || { echo "build it first: $source/$folder/dist is missing"; exit 1; }
done
for part in folio:yueditor board:yueboard todo:yuetodo timetable:yuetimetable math:yuemath mermaid:yuemermaid outline:yueoutline paper:yuepaper place:yueplace images:yueimages clipboard:yueclipboard loading:yueloading agent:yueagent \
	float-glass:float-glass emoji:yueditor-emoji fonts:yuedoc-fonts; do
	IFS=: read -r folder name <<< "$part"
	packed=$(npm pack "$source/$folder" --pack-destination vendor --ignore-scripts --silent | tail -1)
	mv "vendor/$packed" "vendor/yumg-$name.tgz"
	rm -rf "node_modules/@yumg/$name" && mkdir -p "node_modules/@yumg/$name"
	tar xzf "vendor/yumg-$name.tgz" -C "node_modules/@yumg/$name" --strip-components 1
	# The builds for script tags are more than all the rest, and would stay in the history of this repository.
	unused=$(find "node_modules/@yumg/$name/dist" -name "folio.standalone.js" -o -name "folio.full.*.js" -o -name "yueboard.iife.js" 2>/dev/null || true)
	if [ -n "$unused" ]; then
		rm -f $unused
		packed=$(npm pack "./node_modules/@yumg/$name" --pack-destination vendor --ignore-scripts --silent | tail -1)
		mv "vendor/$packed" "vendor/yumg-$name.tgz"
	fi
	echo "$packed, $(du -h "vendor/yumg-$name.tgz" | cut -f1)"
done
# Crates come as source, without what only builds or tests them there.
for crate in server mcp script render; do
	to="vendor/yueditor-$crate"
	rsync -a --delete --exclude target --exclude Cargo.lock --exclude .gitignore --exclude tests --exclude '*.test.ts' \
		--exclude 'js/*.mjs' --exclude 'js/*entry.*' --exclude js/edit.js --exclude js/blocks.js --exclude js/globals.js --exclude js/library.js --exclude js/fixture.json \
		"$source/$crate-rs/" "$to/"
	# Its neighbours have other names here.
	sed -E 's|"\.\./([a-z]+)-rs"|"../yueditor-\1"|' "$source/$crate-rs/Cargo.toml" > "$to/Cargo.toml"
	echo "yueditor-$crate $(sed -n 's/^version = "\(.*\)"/\1/p' "$to/Cargo.toml" | head -1), source"
done
