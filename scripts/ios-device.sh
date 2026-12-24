#!/bin/bash
# Build, sign and install on a connected iPhone, then open the app.
# scripts/local.env (not shared) says who signs and where to:
#   TEAM=<Apple team id>
#   DEVICE=<id from `xcrun devicectl list devices`>
# Run it in a window on the Mac itself: over ssh the signing key is locked.
# A higher build number every time, and no debug dylib: installed without these
# two, the widget did not show up among the phone's widgets (iOS 26.0.1).
cd "$(dirname "$0")/.." && . scripts/local.env || exit 1
app=build/ios/Build/Products/Debug-iphoneos/App.app
{
	xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
		-destination "generic/platform=iOS" -derivedDataPath build/ios -clonedSourcePackagesDirPath build/packages \
		-allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic \
		CURRENT_PROJECT_VERSION="$(date +%s)" ENABLE_DEBUG_DYLIB=NO build &&
		xcrun devicectl device install app --device "$DEVICE" $app &&
		xcrun devicectl device process launch --terminate-existing --device "$DEVICE" cn.yumg.yuwanglu
	echo "FINISHED $?"
} > build/ios-device.log 2>&1
tail -3 build/ios-device.log
