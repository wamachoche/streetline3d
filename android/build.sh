#!/usr/bin/env bash
# Builds the STREETLINE 3D WebView APK without Gradle.
# Needs: JDK 17+, Android SDK build-tools 34.0.0 and platform android-34.
# Set ANDROID_SDK_ROOT (default: ~/Android/Sdk).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}"
BT="$SDK/build-tools/34.0.0"
PLAT="$SDK/platforms/android-34/android.jar"
OUT="$ROOT/android/build"
KEYSTORE="$ROOT/android/streetline-debug.keystore"
APK="$ROOT/android/Streetline3D-0.1.0-debug.apk"

rm -rf "$OUT"
mkdir -p "$OUT/assets/www" "$OUT/gen" "$OUT/classes" "$OUT/dex"

# 1. Web app bundle (run "npm run build" in prototype/ first).
cp -r "$ROOT/prototype/dist/." "$OUT/assets/www/"

# 2. Launcher icons (generated once; git-ignored).
if [ ! -f "$ROOT/android/res/mipmap-mdpi/ic_launcher.png" ]; then
  java -Djava.awt.headless=true "$ROOT/android/tools/MakeIcons.java" "$ROOT/android/res"
fi

# 3. Compile resources.
"$BT/aapt2" compile --dir "$ROOT/android/res" -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/app-unsigned.apk" \
  -I "$PLAT" \
  --manifest "$ROOT/android/AndroidManifest.xml" \
  -R "$OUT/res.zip" \
  --java "$OUT/gen" \
  -A "$OUT/assets" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 1 --version-name 0.1.0 \
  --auto-add-overlay

# 4. Compile Java and make the dex.
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$PLAT" \
  -d "$OUT/classes" \
  "$OUT/gen/com/streetline3d/app/R.java" \
  "$ROOT/android/java/com/streetline3d/app/MainActivity.java"
"$BT/d8" --lib "$PLAT" --min-api 24 --output "$OUT/dex" \
  "$OUT/classes/com/streetline3d/app/"*.class

# 5. Pack, align and sign.
(cd "$OUT/dex" && zip -q -j "$OUT/app-unsigned.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/app-unsigned.apk" "$OUT/app-aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -alias debug -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass android -keypass android \
    -dname "CN=STREETLINE 3D Debug,O=STREETLINE,C=US"
fi
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-key-alias debug \
  --ks-pass pass:android --key-pass pass:android \
  --out "$APK" "$OUT/app-aligned.apk"
"$BT/apksigner" verify --verbose "$APK"
echo "Built $APK"
