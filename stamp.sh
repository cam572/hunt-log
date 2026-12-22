#!/bin/sh
# Run before every publish: stamps one build number into index.html (file links + APP_VERSION) and version.json,
# so phones notice the new build and fetch fresh files.
cd "$(dirname "$0")" || exit 1
V=$(date +%m%d%H%M%S)
sed -i '' -E "s#(href=\"css/[a-z]+\.css)(\?v=[0-9]+)?\"#\1?v=$V\"#; s#(src=\"js/[a-z]+\.js)(\?v=[0-9]+)?\"#\1?v=$V\"#; s#const APP_VERSION = '[0-9]*';#const APP_VERSION = '$V';#" index.html
printf '{"v":"%s"}\n' "$V" > version.json
echo "$V"
