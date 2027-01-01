# Rebuilding the Patente IT Android APK

## Why this file exists

The signed APK is not built from the repo. At commit 9d95dd6 the tree has no `.github`, no
`gradle`, no `AndroidManifest.xml`, no `.apk`, no keystore — I checked. The whole pipeline lives in
one sandbox: `/workspace/patente-android` in the "patente android apk" agent, holding `app/`,
`build-apk.sh`, `mirror.py`, `keystore.jks`, `.kspass` and `dist/`.

If that sandbox is lost, the signing key is lost with it. An app signed with a new key cannot update
an installed copy: every buyer would have to uninstall first, and the store listing would be a new
app. That is the real risk, not the missing build script.

## Rescue these first, in this order

1. `keystore.jks` — the signing key. Binary. Text cannot carry it.
2. `.kspass` — its password, 32 random alphanumerics. Secret. Text cannot carry it.
3. `build-apk.sh` (6,947 bytes) and `README.md` (2,601 bytes) — the final versions.

The copies in this archive are a reconstruction from the build agent's own transcript: `mirror.py`
(2,013 bytes) and `MainActivity.java` (318 lines) are byte-faithful, `build-apk.sh` is 5,944 bytes
against the master's 6,947, and `README.md` is 2,054 against 2,601. What is missing from the script
is later work, chiefly the slim / no-audio variant that produced the 6.7 MB test APK
(versionCode 135500). Nothing else is missing: the toolchain, the signing steps, the wrapper and the
sanity guard are all here.

Keep the keystore out of the public repo. A public keystore lets anyone sign an update as him. It
belongs in his vault, or an encrypted backup, with the password somewhere separate.

## Toolchain (provisioned automatically, exact versions)

- JDK 17, Eclipse Temurin, "latest 17 hotspot x64" from `api.adoptium.net` -> `/tmp/tc/jdk17`
- Android command-line tools `commandlinetools-linux-11076708_latest.zip` -> `/tmp/tc/sdk`
- `build-tools;34.0.0`, `platforms;android-34`, `platform-tools` -> `/tmp/tc/sdk`
- No Gradle anywhere. The build is `javac` + `aapt2` + `d8` + `zipalign` + `apksigner`, driven by
  `build-apk.sh`.
- All of it under `/tmp` on purpose: `/workspace` is a 1 GB volume. A fresh box re-downloads the
  toolchain on the first run (a few minutes, ~500 MB).

## The build

```
./build-apk.sh                 # mirror the deployed site, wrap it, sign it, verify it
./build-apk.sh --src DIR       # wrap an already-downloaded build in DIR
./build-apk.sh --skip-mirror   # reuse the last mirror in /tmp/tc/webroot
```

Output: `dist/patente-<build id>.apk`.

The mirror takes file names from the public GitHub tree and the bytes from the live site, because
the deployed build can be ahead of the last commit. It refuses to wrap a partial mirror: the sanity
guard checks `index.html`, `free.json`, `content-manifest.json`, `font.woff2`, `icon-512.png`, every
bundle in the manifest with its exact byte size, and a non-empty `audio/`.

## The version bump is automatic

`BUILD` is read from `APP_VER` in the mirrored `index.html`; `versionCode` is the digits of that id
and `versionName` is `1.0-pb-vNNN`. Deploying the web app is the only bump. pb-v147 gives
versionCode 147, which installs over 137 as an update. There is no number to edit by hand.

## The wrapper, and the two invariants that must not be broken

- Package `it.kaderstudio.patente`, minSdk 24, targetSdk 34, INTERNET permission only, one Activity
  with a WebView.
- The WebView keeps the real origin `https://tetometi064-ship-it.github.io/kader-studio/patente/`
  and answers every GET from `assets/web/` through `shouldInterceptRequest`. This is deliberate: the
  licence Worker only sends `access-control-allow-origin` for that origin, so a `file://`,
  `appassets.androidplatform.net` or `null` origin makes `/activate` fail with a CORS error. Keep the
  public origin and the Worker needs no change.
- `sw.js` is not packaged and its request 404s, so a service-worker cache can never shadow the
  bundled build.

## Signing (the part that cannot be recreated)

- `keystore.jks`: PKCS12, alias `patente`, RSA 4096, validity 10,950 days,
  dname `CN=Patente IT, O=Kader Studio, C=IT`.
- Password in `.kspass`, `chmod 600`, generated once and never printed.
- `apksigner sign --ks keystore.jks --ks-key-alias patente --ks-pass "pass:$(cat .kspass)" --key-pass "pass:$(cat .kspass)"`
  — the `file:` form does not work here; it needs the `pass:` prefix.
- Certificate SHA-256: `797b4d0e23501f0d43aa6d0f3b06ba57cb9de7cf76d099d98793772b4b6fe32b`

Check every rebuild with `apksigner verify --print-certs dist/*.apk | head -6`. If that fingerprint
is not printed, the APK is not an update to the installed app — it is a different app.

## How to check a rebuilt APK in ten seconds

- `aapt2 dump badging dist/*.apk` -> package, versionCode, versionName, minSdk, targetSdk
- `apksigner verify --print-certs` -> the fingerprint above, schemes v2 and v3
- `unzip -l dist/*.apk | grep -c bundle-` -> 27
- the paid bundles must start with the `PIT2` magic and no file except `free.json` and `index.html`
  may contain a run of Arabic text

## Still true about the build, and worth saying out loud

The APK has never been installed on a real phone. There is no device and no emulator on that box
(no `/dev/kvm`, 1 CPU, 1 GB RAM). What was proven is the signature, the manifest, the contents, and
the packaged build rendering offline in Chromium at 412x915 with all non-localhost traffic blocked.
The install itself and WebView behaviour on a real handset are unproven — and that has not changed
with seven new versions.
