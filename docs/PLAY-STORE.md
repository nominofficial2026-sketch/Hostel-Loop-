# Phones: Play Store app and iPhone home screen

Hostel Loop is a web app that installs like an app. There are two ways to put it on staff phones.

## iPhone and iPad (no store needed)

1. Open the Hostel Loop address in **Safari**.
2. Tap **Share** → **Add to Home Screen** → **Add**.

It opens full-screen from the home screen, keeps working through short network drops, and saves work offline until the connection is back.

## Android: the Play Store app

The Play Store version is a thin wrapper (a "Trusted Web Activity") around the same web address, so every update to the web app reaches phones immediately — no new store release needed.

You need: the app online at its final `https://` address (see `DEPLOY-CLOUD-RUN.md`), a Google Play developer account for Gurukul (one-time fee), and a computer with Node.js 20+ and Java 17.

### 1. Build the Android package

```bash
npx @bubblewrap/cli init --manifest https://YOUR-ADDRESS/manifest.webmanifest
```

Answer the questions:
- **Application ID** (package name): for example `org.gurukul.hostelloop` — choose once, it can never change.
- **Display mode**: `standalone` · **Orientation**: `default`
- Signing key: let Bubblewrap create one and **keep the key file and its passwords safe** — every future update must be signed with it.

```bash
npx @bubblewrap/cli build
```

This produces `app-release-bundle.aab`.

### 2. Upload to Google Play

In Play Console: create the app → **Release → Testing → Internal testing** (start here) → upload the `.aab`. Fill in the store listing (name, short description, screenshots, privacy policy page) and content rating.

### 3. Prove the app and the website belong together

Without this step the app shows a browser address bar.

1. In Play Console: **Setup → App signing** → copy the **SHA-256 certificate fingerprint** (the "App signing key" one).
2. Give the web app the package name and fingerprint:

```bash
gcloud run services update hostel-loop --update-env-vars "HL_ANDROID_PACKAGE=org.gurukul.hostelloop,HL_ANDROID_SHA256=AB:CD:…"
```

3. Check <https://YOUR-ADDRESS/.well-known/assetlinks.json> shows that package and fingerprint. (If you also test with your own upload key, list both fingerprints separated by a comma.)

### 4. Roll out

When internal testers are happy: **Production → Create release** → the same `.aab` → roll out. Staff install "Hostel Loop" from the Play Store and sign in with their Staff ID and PIN. The app already knows where the records are — nothing to connect on the phone.

## Camera permission

The app asks for the **camera only** (to photograph parcels), and only when someone first taps the photo button, after showing its own explanation card. It never asks for the microphone or location. Photos stay in the hostel's private Drive folder and are deleted 90 days after collection unless held for a dispute.
