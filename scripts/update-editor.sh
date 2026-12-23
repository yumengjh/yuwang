#!/bin/bash
# Take the editor from a checkout of its repository, until the version this app
# needs is on npm: scripts/update-editor.sh /path/to/editor-start
# Afterwards run `npm install` (this unpacks it as well, so that is optional).
set -e
cd "$(dirname "$0")/.."
source="${1:?path of the editor-start repository}/packages/folio"
[ -f "$source/dist/react.js" ] || { echo "build it first: $source/dist is missing"; exit 1; }
rm -f vendor/*.tgz
name=$(npm pack "$source" --pack-destination vendor --ignore-scripts --silent | tail -1)
mv "vendor/$name" vendor/yumg-yueditor.tgz
rm -rf node_modules/@yumg/yueditor && mkdir -p node_modules/@yumg/yueditor
tar xzf vendor/yumg-yueditor.tgz -C node_modules/@yumg/yueditor --strip-components 1
echo "$name, $(du -h vendor/yumg-yueditor.tgz | cut -f1)"
