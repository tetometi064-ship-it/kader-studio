#!/usr/bin/env bash
# Build a signed, offline, installable APK of the live Patente IT web app.
#
#   ./build-apk.sh                 mirror the live site, wrap it, sign, verify
#   ./build-apk.sh --src DIR       wrap an already-downloaded build in DIR instead
#   ./build-apk.sh --skip-mirror   reuse ./webroot
#
# Output: dist/patente-<build>.apk  (signed with keystore.jks, the only key that may
# ever sign this app: keep it, or installed copies can never be updated)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TC="${TC:-/tmp/tc}"
JDK="$TC/jdk17"
SDK="$TC/sdk"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
SRC=""
MIRROR=1
SLIM=0
while [ $# -gt 0 ]; do
  case "$1" in
    --src) SRC="$2"; MIRROR=0; shift 2;;
    --skip-mirror) MIRROR=0; shift;;
    --slim) SLIM=1; shift;;
    *) echo "unknown arg $1"; exit 2;;
  esac
done

# ---------- toolchain ----------
if [ ! -x "$JDK/bin/java" ] || [ ! -x "$BT/aapt2" ]; then
  echo "== provisioning toolchain in $TC"
  mkdir -p "$TC/jdk17" "$TC/sdk/cmdline-tools"
  curl -sL -o "$TC/jdk.tgz" "$(curl -sL 'https://api.adoptium.net/v3/assets/latest/17/hotspot?architecture=x64&image_type=jdk&os=linux&vendor=eclipse' | python3 -c 'import json,sys;print(json.load(sys.stdin)[0]["binary"]["package"]["link"])')"
  tar xzf "$TC/jdk.tgz" -C "$TC/jdk17" --strip-components=1
  curl -sL -o "$TC/cmdline-tools.zip" https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
  unzip -q -o "$TC/cmdline-tools.zip" -d "$TC/sdk/cmdline-tools/"
  [ -d "$TC/sdk/cmdline-tools/latest" ] || mv "$TC/sdk/cmdline-tools/cmdline-tools" "$TC/sdk/cmdline-tools/latest"
  export JAVA_HOME="$JDK"; export PATH="$JDK/bin:$PATH"
  yes | "$TC/sdk/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" --licenses >/dev/null 2>&1 || true
  "$TC/sdk/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" "platform-tools" "platforms;android-34" "build-tools;34.0.0" >/dev/null
fi
export JAVA_HOME="$JDK"; export PATH="$JDK/bin:$PATH"

# ---------- signing key ----------
if [ ! -f "$HERE/keystore.jks" ] && [ "${ALLOW_NEW_KEY:-0}" != "1" ]; then
  echo "== REFUSING: no keystore.jks here."
  echo "   The real signing key must never be regenerated: a new key cannot update an"
  echo "   installed app. Restore keystore.jks and .kspass from the vault first."
  echo "   Only to bootstrap a brand new signing identity, re-run with ALLOW_NEW_KEY=1."
  exit 1
fi
if [ ! -f "$HERE/keystore.jks" ]; then
  echo "== creating release keystore (keep keystore.jks and .kspass forever)"
  python3 -c 'import secrets,string;print("".join(secrets.choice(string.ascii_letters+string.digits) for _ in range(32)))' > "$HERE/.kspass"
  chmod 600 "$HERE/.kspass"
  keytool -genkeypair -keystore "$HERE/keystore.jks" -storetype PKCS12 -alias patente \
    -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=Patente IT, O=Kader Studio, C=IT" \
    -storepass "$(cat "$HERE/.kspass")" -keypass "$(cat "$HERE/.kspass")" >/dev/null 2>&1
fi

# ---------- the build to wrap ----------
WORK="$TC/build"
rm -rf "$WORK"; mkdir -p "$WORK"
MIRROR_DIR="$TC/webroot"
if [ -n "$SRC" ]; then
  mkdir -p "$WORK/webroot"; cp -a "$SRC"/. "$WORK/webroot/"
else
  if [ "$MIRROR" = "1" ] || [ ! -f "$MIRROR_DIR/index.html" ]; then
    python3 "$HERE/mirror.py" "$MIRROR_DIR"
  fi
  mkdir -p "$WORK/webroot"; cp -a "$MIRROR_DIR"/. "$WORK/webroot/"
fi
WEB="$WORK/webroot"
[ -f "$WEB/index.html" ] || { echo "no index.html in build"; exit 1; }

# ---------- sanity: the build is complete before we wrap it ----------
python3 - "$WEB" <<'PY2'
import json, os, sys
web = sys.argv[1]
missing = [f for f in ["index.html", "free.json", "content-manifest.json", "font.woff2", "icon-512.png"]
           if not os.path.exists(os.path.join(web, f))]
if not missing:
    man = json.load(open(os.path.join(web, "content-manifest.json")))
    for b in man.get("bundles", []):
        f = "bundle-%s.bin" % b["id"]
        path = os.path.join(web, f)
        if not os.path.exists(path):
            missing.append(f)
        elif os.path.getsize(path) != b.get("bytes", os.path.getsize(path)):
            missing.append(f + " (size " + str(os.path.getsize(path)) + " != manifest " + str(b.get("bytes")) + ")")
    if not os.path.isdir(os.path.join(web, "audio")) or not os.listdir(os.path.join(web, "audio")):
        missing.append("audio/ (empty)")
if missing:
    print("build incomplete, refusing to wrap:")
    for m in missing:
        print("  missing/mismatched:", m)
    sys.exit(1)
print("sanity ok: index, free.json, manifest and all %d bundles present with manifest sizes" % len(man.get("bundles", [])))
PY2

BUILD=$(grep -o "APP_VER='[^']*'" "$WEB/index.html" | head -1 | sed "s/APP_VER='//;s/'//")
BUILD=${BUILD:-unknown}
NUM=$(printf '%s' "$BUILD" | tr -cd '0-9' | tail -c 6)
NUM=${NUM:-1}
# full builds: build number * 1000. test builds sit in between (e.g. 121500), so the next
# real build (122000) still installs over a test APK as a normal update.
if [ "$SLIM" = "1" ]; then
  VCODE=$((NUM * 1000 + 500))
  VNAME="1.0-${BUILD}-test"
  echo "== wrapping $BUILD as a TEST build without audio (versionCode $VCODE)"
else
  VCODE=$((NUM * 1000))
  VNAME="1.0-${BUILD}"
  echo "== wrapping $BUILD (versionCode $VCODE)"
fi

# ---------- compile resources ----------
mkdir -p "$WORK/assets/web"
cp -a "$WEB"/. "$WORK/assets/web/"
rm -f "$WORK/assets/web/sw.js"        # the app has no service worker; see MainActivity
rm -f "$WORK/assets/web/og.png"
if [ "$SLIM" = "1" ]; then
  # test build: drop the 1,468 chapter-1 audio clips, and say so where the About screen reads it
  rm -rf "$WORK/assets/web/audio"
  python3 - "$WORK/assets/web/index.html" "$BUILD" <<'PY2'
import sys
path, build = sys.argv[1], sys.argv[2]
s = open(path, encoding="utf-8").read()
old = "APP_VER='%s'" % build
assert old in s, "APP_VER not found"
s = s.replace(old, "APP_VER='%s-test'" % build, 1)
open(path, "w", encoding="utf-8").write(s)
print("version string set to %s-test" % build)
PY2
fi
"$BT/aapt2" compile --dir "$HERE/app/res" -o "$WORK/res.zip"
"$BT/aapt2" link -o "$WORK/base.apk" \
  -I "$PLATFORM" \
  --manifest "$HERE/app/AndroidManifest.xml" \
  -A "$WORK/assets" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code "$VCODE" --version-name "$VNAME" \
  --auto-add-overlay \
  "$WORK/res.zip"

# ---------- java -> dex ----------
mkdir -p "$WORK/classes" "$WORK/dex"
javac -nowarn -encoding UTF-8 --release 8 -classpath "$PLATFORM" -d "$WORK/classes" \
  $(find "$HERE/app/src" -name '*.java')
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$WORK/dex" \
  $(find "$WORK/classes" -name '*.class')
( cd "$WORK/dex" && zip -q -X "$WORK/base.apk" classes.dex )

# ---------- align + sign ----------
"$BT/zipalign" -p -f 4 "$WORK/base.apk" "$WORK/aligned.apk"
mkdir -p "$HERE/dist"
if [ "$SLIM" = "1" ]; then
  OUT="$HERE/dist/patente-${BUILD}-test-noaudio.apk"
else
  OUT="$HERE/dist/patente-${BUILD}.apk"
fi
"$BT/apksigner" sign --ks "$HERE/keystore.jks" --ks-key-alias patente \
  --ks-pass "pass:$(cat "$HERE/.kspass")" --key-pass "pass:$(cat "$HERE/.kspass")" \
  --min-sdk-version 24 --out "$OUT" "$WORK/aligned.apk"

echo "== built $OUT"
ls -l "$OUT"
sha256sum "$OUT"
"$BT/apksigner" verify --print-certs "$OUT" | sed -n '1,6p'
"$BT/aapt2" dump badging "$OUT" | sed -n '1,4p'
