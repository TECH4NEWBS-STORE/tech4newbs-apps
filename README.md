# TECH4NEWBS Apps

A short, ranked list of the apps I use on GrapheneOS, with a one-tap **Open in Obtainium** button on each.

It is a list, not a store. It does not host, download or install anything. Obtainium does the installing and updating, straight from each app's developer or from F-Droid. The one exception is IPVanish, which isn't published there: Obtainium tracks its APKMirror page, and you download each update from APKMirror yourself.

![Screenshots](docs/preview.png)

## For users

1. Download the APK: `https://github.com/TECH4NEWBS-STORE/tech4newbs-apps/releases/latest/download/tech4newbs-apps.apk`
2. Check it (below), then install it.
3. Open it and read the **How to** tab. In short: install [Obtainium](https://github.com/ImranR98/Obtainium/releases/latest/download/app-arm64-v8a-release.apk) (that link is always the newest stable 64-bit build), tap the arrow next to an app, tap **Add**, then **Install**.
4. To get new versions of this list, add the app to Obtainium too: `obtainium://add/https://github.com/TECH4NEWBS-STORE/tech4newbs-apps`

### Check what you downloaded

Every release is signed with one key. Its SHA-256 fingerprint is printed in the release notes and in the app's **About** tab, and TECH4NEWBS publishes it in places this repository can't change (the video description and the website). Compare all of them.

- **AppVerifier** (on your phone): open the APK in [AppVerifier](https://github.com/soupslurpr/AppVerifier) and compare the certificate SHA-256.
- **Checksum:** `sha256sum -c SHA256SUMS` next to the downloaded files.
- **Build provenance:** `gh attestation verify tech4newbs-apps.apk --repo TECH4NEWBS-STORE/tech4newbs-apps` proves the file was built by this repository's workflow from a tagged commit.

## What you're trusting, and how to check each claim

| Claim | How to check it |
|---|---|
| The app has no internet permission, so it can't send anything anywhere. | `aapt2 dump permissions tech4newbs-apps.apk` prints only the package name. Android's app settings show no permissions. CI fails a release if any permission appears. |
| There is no hidden code. | The Android side is one file, [`MainActivity.java`](app/src/main/java/com/tech4newbs/apps/MainActivity.java). The UI is three files in [`app/src/main/assets/www`](app/src/main/assets/www). The list is one file, [`apps.json`](app/src/main/assets/apps.json). There are no libraries: [`app/build.gradle.kts`](app/build.gradle.kts) has no dependencies. |
| The page can't make the app open arbitrary links. | The page only passes an app id from `apps.json` or a fixed key. The Java side looks up the link itself, from its own code or from `apps.json` (`meta.links`). Read the `Bridge` class. |
| Affiliate links are labelled. | The Discounts tab, the Proton VPN, Proton Mail and IPVanish deals and the Contabo box use affiliate links, and the app says so wherever they appear. They're listed in `meta.links` in `apps.json`. |
| Nothing is obfuscated. | Minification is off, so the APK's code matches the source. |
| The page loads only its own files. | A strict Content-Security-Policy is set both in [`index.html`](app/src/main/assets/www/index.html) and on every response in `MainActivity`. |

## The list

Everything lives in [`app/src/main/assets/apps.json`](app/src/main/assets/apps.json). **The order inside a category is the ranking**: move an entry up to rank it higher. After editing, check it:

```bash
python3 -I scripts/validate_data.py
```

A normal app needs only this:

```json
{
  "id": "olauncher",
  "name": "Olauncher",
  "kind": "app",
  "package": "app.olauncher",
  "summary": "A minimal, text-based launcher that reduces distractions.",
  "source": { "type": "github", "url": "https://github.com/tanujnotes/Olauncher" },
  "fdroid": "https://f-droid.org/packages/app.olauncher/"
}
```

- **`package`** is the Android package name inside the APK the source delivers (it can differ between the developer's build and F-Droid's). Obtainium needs it for **Add all to Obtainium**, which imports every app, or one section, in a single `obtainium://apps/` link.
- **`source`** is where Obtainium gets the app. Prefer the developer's own GitHub releases; use the F-Droid page only when the developer doesn't publish APKs. The Obtainium link is `obtainium://add/<source url>`, which opens Obtainium's Add App page with the address filled in. `source.type` is `fdroid`, `github`, `fdroid-repo`, `apkmirror` or `website`. Use `apkmirror` only for an app that has no other source: Obtainium can only track APKMirror (APKMirror forbids downloading by apps), so the entry needs an `obtainium` config with `"trackOnly": true` (see IPVanish).
- **`fdroid`** (optional) is the app's page on f-droid.org. It adds an **Install from F-Droid** button that opens the app in the F-Droid app, or on f-droid.org if F-Droid isn't installed.
- **`download`** (optional) is an always-latest direct APK link, such as `https://github.com/<owner>/<repo>/releases/latest/download/<fixed-file-name>.apk`. The arrow then downloads the APK instead of opening Obtainium. Use it only when the file name never changes between releases.
- **`offer`** (optional) adds a deal box to the app's card: `{ "link": "<key in meta.links>", "title": "…", "text": "…", "button": "…", "affiliate": true }`. A category can have `promos`, a list of the same boxes, shown above its apps.
- **The icon** is `app/src/main/assets/www/icons/<id>.png`, 144×144. Without one, the app's first letter shows.

Special cases:

- **Apps that need settings in Obtainium** add an `obtainium` object holding the app configuration, and the app turns it into an `obtainium://app/<encoded JSON>` link. Use it when a release has several APKs (`"additionalSettings": { "apkFilterRegEx": "-libre-release\\.apk$" }`, see Jellyfin), when one repository releases several apps (`filterReleaseTitlesByRegEx`, see Ente Auth), or for a developer's own F-Droid repository (see Bitwarden). `id` must be the package name inside the APK.
- **Settings that aren't apps** use `"kind": "setting"` and source type `website`. They get no Obtainium button.

You can preview the interface in a desktop browser, no phone needed:

```bash
cd app/src/main/assets && python3 -m http.server 8000
# open http://localhost:8000/www/index.html and use the browser's phone-size mode
```

Buttons that talk to Android show a "Preview" message there.

## Build it yourself on Fedora

You need a JDK (17 or newer), git, and the Android command-line tools. Android Studio is not required.

```bash
sudo dnf install -y git unzip java-21-openjdk-devel android-tools
# If java-21-openjdk-devel isn't available: dnf search openjdk-devel, and pick 17 or newer.

# Android command-line tools: download "Command line tools only" for Linux from
# https://developer.android.com/studio#command-line-tools-only, then:
mkdir -p ~/Android/cmdline-tools
unzip ~/Downloads/commandlinetools-linux-*_latest.zip -d ~/Android/cmdline-tools
mv ~/Android/cmdline-tools/cmdline-tools ~/Android/cmdline-tools/latest

export ANDROID_HOME=$HOME/Android
export PATH=$PATH:$ANDROID_HOME/cmdline-tools/latest/bin
yes | sdkmanager --licenses
sdkmanager "platforms;android-35" "build-tools;35.0.0"

git clone https://github.com/TECH4NEWBS-STORE/tech4newbs-apps.git
cd tech4newbs-apps
./gradlew assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
adb install app/build/outputs/apk/debug/app-debug.apk
```

Put the `export` lines in `~/.bashrc` so they stick.

`./gradlew assembleRelease` produces an **unsigned** APK unless the signing variables below are set. That is what you want if you are rebuilding a release to compare with it.

## Publishing a release (maintainer)

You do this once, and then a tag is all it takes.

**1. Create the signing key.** Keep it offline and back it up. If you lose it, nobody can update the app and everyone has to uninstall and reinstall. Never commit it.

```bash
keytool -genkeypair -v -keystore t4n-release.jks -alias t4n \
  -keyalg RSA -keysize 4096 -validity 10000
keytool -list -v -keystore t4n-release.jks -alias t4n | grep 'SHA256:'
```

**2. Write the fingerprint into `meta.certSha256`** in `apps.json`, and set `meta.repo` to this repository's URL. A release build refuses to run while either is missing.

**3. Add four repository secrets** (GitHub → Settings → Secrets and variables → Actions, or with the `gh` CLI):

```bash
base64 -w0 t4n-release.jks | gh secret set T4N_KEYSTORE_BASE64
gh secret set T4N_KEYSTORE_PASSWORD
gh secret set T4N_KEY_ALIAS        # t4n
gh secret set T4N_KEY_PASSWORD
```

**4. Tag it.**

```bash
git tag v1.0.0
git push origin v1.0.0
```

The [release workflow](.github/workflows/release.yml) builds from that commit, checks that the key matches `meta.certSha256`, checks the APK requests no permissions, writes `SHA256SUMS`, attests the build, and publishes a release containing one APK with a fixed name, `tech4newbs-apps.apk`. That fixed name is what makes the "latest download" link above work, and it keeps Obtainium from asking which of several files to pick.

Version numbers come from the tag: `v1.2.3` becomes version name `1.2.3` and version code `10203` (major × 10000 + minor × 100 + patch). To build locally with the same numbers: `./gradlew assembleRelease -PversionName=1.2.3 -PversionCode=10203`.

### Hardening worth doing

- Pin the actions in `.github/workflows` to full commit SHAs instead of version tags.
- Turn on branch protection for `main` and tag protection for `v*`, so a release can't be cut by accident.
- Turn on two-factor authentication for the GitHub account that owns the repository.

## Licenses

- This app: GPL-3.0-or-later, see [`LICENSE`](LICENSE).
- App icon: the TECH4NEWBS logo, © TECH4NEWBS, all rights reserved. It is not covered by the GPL; if you publish your own build, use your own icon.
- The icons in [`www/icons`](app/src/main/assets/www/icons) belong to their apps' authors and are used only to identify those apps. Most come from F-Droid's repository metadata, the rest from each project's own repository.
- Chunk Five heading font by Meredith Mandel: SIL Open Font License 1.1, see [`ChunkFive-license.md`](app/src/main/assets/www/fonts/ChunkFive-license.md). It is bundled unmodified.
- Obtainium and every app on the list belong to their authors and are not part of this repository.
