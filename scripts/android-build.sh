#!/bin/bash
# Build the Android app (debug) with Java 21: Gradle 8.14 does not run on 25.
# Extra arguments go to Gradle, such as --offline.
cd "$(dirname "$0")/../android" || exit 1
if [ -x /usr/libexec/java_home ]; then export JAVA_HOME="$(/usr/libexec/java_home -v 21)"; fi
# Android has these emoji itself (see src/platform): 9 MB less to install.
rm -f app/src/main/assets/public/assets/emoji-*.woff2
./gradlew assembleDebug "$@"
