# Installing the mobile app on a phone

The app is built in the cloud by EAS, from `ux/mobileapp`, and installed from a link EAS gives for each build. Run every command below from `ux/mobileapp`.

## Build profiles

`eas.json` has three profiles:

| Profile | What it is | Who can install it |
|---|---|---|
| `preview` | The app with its code bundled in. It runs on its own. | The iPhones registered with EAS, and any Android phone |
| `development` | A shell that loads the code from `npx expo start` on a computer on the same network, for debugging | The same |
| `production` | The store build | Through the App Store and Google Play |

The settings every build carries, such as the content API's URL, are in the `base` profile's `env`. None of them are secrets.

To serve the app from a computer, copy `.env.example` to `.env.local` and fill in its empty values from the `base` profile's `env`. `npm start` reads `.env.local`, not `eas.json`, so without them signing in fails.

## Once per iPhone

An iPhone can install a `preview` or `development` build only if it was registered before the build.

```
npx eas-cli@latest device:create
```

Open the link it prints on the iPhone, and install the profile it offers. A build made before the iPhone was registered won't install on it, so build again.

On iOS 16 or later, turn on **Developer Mode** in Settings, under Privacy & Security, the first time an EAS build is opened. The phone restarts.

## Build and install

```
npx eas-cli@latest build --profile preview --platform all
```

Use `--platform ios` or `--platform android` to build one. When a build finishes, EAS prints a link and a QR code, which also appear on the build's page at expo.dev.

- **iPhone:** open the build's page at expo.dev on the phone, or scan its QR code, and tap Install. Safari can't install from the `.ipa` download link.
- **Android:** open the link on the phone, download the APK and open it. Android asks once to allow installs from the browser.

## A development build

Install a `development` build as above, fill in `.env.local`, then start the code on the computer:

```
npm start -- --dev-client
```

`npm start` builds the editor's HTML, `src/editor/editorHtml.js`, before starting Metro. The file is git-ignored, and the app can't bundle without it, so start it through npm rather than `npx expo start`.

Open the app on the phone and pick the computer from its list. The phone and the computer need to be on the same Wi-Fi.
