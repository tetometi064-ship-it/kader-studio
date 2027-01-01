# Patente IT -> Android APK

Wraps the deployed web app (https://tetometi064-ship-it.github.io/kader-studio/patente/) into a
signed APK that runs fully offline.

    ./build-apk.sh                  # mirror the live build, wrap, sign, verify
    ./build-apk.sh --src DIR        # wrap an already downloaded build
    ./build-apk.sh --skip-mirror    # rebuild from the last mirror in /tmp/tc/webroot
    ./build-apk.sh --slim           # test build: no audio clips, version string +APP_VER-test

Output: dist/patente-<build id>.apk, signed with keystore.jks.
Slim test build: dist/patente-<build id>-test-noaudio.apk (audio dropped, About screen prints
"<build id>-test" because APP_VER is patched in the packaged index.html).

versionCode: full builds are build number x 1000 (pb-v122 -> 122000); slim test builds are
x 1000 + 500 (pb-v121 -> 121500), so a later real build always installs over a test APK as an
ordinary update. The first full APK (pb-v121) went out before this scheme and is versionCode 121.

## How it works

The app is one Activity with a WebView. Every GET under
`https://tetometi064-ship-it.github.io/kader-studio/patente/` is answered from `assets/web/`
by `shouldInterceptRequest`, so nothing but the licence Worker ever touches the network.

That exact origin is deliberate. The licence Worker only sends
`access-control-allow-origin` for `https://tetometi064-ship-it.github.io`; a `file://`,
`appassets.androidplatform.net` or `null` origin gets no allow-origin header, and activation
would fail with a CORS error. Keeping the public origin means the Worker needs no change.

`sw.js` is not packaged (its request 404s) so a stale service-worker cache can never shadow
the bundled build. The file picker is wired to the Android picker (progress restore) and the
backup download is saved to Downloads through a small JS bridge.

## Things that must be kept

- `keystore.jks` and `.kspass`: the only key that can ever update installed copies.
  Losing them means a new package name or asking everyone to uninstall first.
- `mirror.py` lists file names from the public GitHub tree and takes the bytes from the live
  site, because the deployed build can be newer than the last commit (pb-v121 vs v120 on
  2026-12-31). If the deployed site ever gains a file that is not in the repo tree, add it to
  the mirror explicitly.
- versionCode comes from the build id (pb-v121 -> 121), so each new APK installs as an update.

## Build inputs

JDK 17 and Android SDK (build-tools 34.0.0, platform android-34) are provisioned into
`/tmp/tc` on demand, since /workspace has a 1 GB budget.

## Signing key

The release keystore is NOT in this repository and must never be. It lives in the
owner's vault as two items: "Patente APK signing keystore (JKS as base64)" and
"Patente APK keystore password". Restore them into this folder as `keystore.jks`
and `.kspass` before building.

Certificate SHA-256: 79:7B:4D:0E:23:50:1F:0D:43:AA:6D:0F:3B:06:BA:57:CB:9D:E7:CF:76:D0:99:D9:87:93:77:2B:4B:6F:E3:2B
(alias `patente`, valid to 2056)

A new key cannot update an app already installed from the old one, so the script
refuses to generate a keystore unless you pass ALLOW_NEW_KEY=1, which is only for
bootstrapping a brand new signing identity.
