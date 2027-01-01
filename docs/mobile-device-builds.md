# Installing the mobile app on a phone

The app is built in the cloud by EAS, from `ux/mobileapp`, and installed from a link EAS gives for each build. A change to JavaScript alone reaches installed builds as an EAS Update, without a new build. Run every command below from `ux/mobileapp`. Releasing a version in the stores is in [mobile-releases.md](mobile-releases.md).

## Build profiles

`eas.json` has three profiles:

| Profile | What it is | Who can install it | Update channel |
|---|---|---|---|
| `preview` | The app with its code bundled in. It runs on its own. | The iPhones registered with EAS, and any Android phone | `preview` |
| `development` | A shell that loads the code from `npx expo start` on a computer on the same network, for debugging | The same | None |
| `production` | The store build | Through the App Store and Google Play | `production` |

The settings every build and update carries, such as the content API's URL, are EAS environment variables, one set for each of the `development`, `preview` and `production` environments. Each profile reads the environment of its own name. None of them are secrets. List them with:

```
npx eas-cli@latest env:list preview
```

Set or change one in one environment at a time:

```
npx eas-cli@latest env:set preview --name EXPO_PUBLIC_CONTENT_API_URL --value <url> --visibility plaintext
```

A variable created with several `--environment` flags is one variable shared by them, and `env:set` on any of them changes it in all.

To serve the app from a computer, write the `development` variables to `.env.local`:

```
npx eas-cli@latest env:pull development
```

`npm start` reads `.env.local`, so without them signing in fails. `.env.example` lists the variables, including the optional ones.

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

## Update or build

An update replaces the JavaScript bundle of the builds whose native code it matches. EAS works that out from a fingerprint of the native side, the app's runtime version.

**Publish an update** when the change is only JavaScript or what the bundle carries: the screens, `ux/core`, `ux/storage`, the editor's HTML, an image the code imports, or a setting the code reads from an `EXPO_PUBLIC_` variable, such as the content API's URL.

**Build** when the change touches native code or the app's config:

- adding, removing or upgrading a package with native code, including Expo's own
- the app's native modules in `modules/`
- `app.json` or `app.config.ts`: a permission, a plugin, the icon or the splash screen
- the `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` and `EXPO_PUBLIC_EMAIL_LINK_URL` variables, which `app.config.ts` reads
- the `scripts` in `package.json`, which are part of the fingerprint

An update published after any of these gets a runtime version no installed build has, so it reaches none of them. To check one build before publishing, compare its fingerprint with the code:

```
npx eas-cli@latest fingerprint:compare --build-id <build-id> --environment preview
```

### Publish an update

Publish from a clean checkout of the commit to ship. Build the editor's HTML first: `eas update` bundles the app itself and doesn't run it.

```
npm run editor:build
npx eas-cli@latest update --channel preview --environment preview --message "<what it changes>"
```

For the store builds, use `--channel production --environment production`.

A build downloads the update the next time it starts, and runs it from the start after that. Close the app fully, by swiping it away, and open it again. Builds made before `expo-updates` was added never check for updates.

**Never go back to an update from before a database migration.** The older code can't open the newer database, so the app shows "Memory Lab needs an update" in place of people's notes until a newer update arrives. An update from before that screen was added opens the database anyway, and can misread or damage it. Publish a newer update that fixes the fault instead. This lists the migrations added since an older commit:

```
git log --oneline <older commit>..<commit last published> -- ../storage/drizzle
```

## Email sign-in links

A sign-in link asked for in the app opens the app only in a build made with `EXPO_PUBLIC_EMAIL_LINK_URL` set. Its value is `https://auth.memorylab.co/sign-in` in both `preview` and `production`:

```
npx eas-cli@latest env:set preview --name EXPO_PUBLIC_EMAIL_LINK_URL --value https://auth.memorylab.co/sign-in --visibility plaintext
npx eas-cli@latest env:set production --name EXPO_PUBLIC_EMAIL_LINK_URL --value https://auth.memorylab.co/sign-in --visibility plaintext
```

1. **Deploy the content API first**, with [memorylab-api#38](https://github.com/memorylabco/memorylab-api/pull/38) in it. It recognises the phone by this value's host, and an older one sends a link that opens the web app.
2. **Give Firebase the app's Apple team ID and the SHA-256 of each Android signing key**, EAS's and Play App Signing's. Firebase lists the app in the domain's [iOS file](https://auth.memorylab.co/.well-known/apple-app-site-association) and [Android file](https://auth.memorylab.co/.well-known/assetlinks.json) from them, and a phone opens links in the app only if its file lists it. `auth.memorylab.co` also has to be one of Firebase Authentication's authorized domains.
3. **Set the value, then build and install.** The value is part of the fingerprint, so an update can't bring it to an installed build, and updates published after it is set reach only builds made with it.

On Android the app opens only that domain's `/__/auth/links` addresses, which are Firebase's links to apps. The domain's other pages, such as the web app's sign-in, stay in the browser.

## Point preview at staging

Staging is a content API with its own database, at `https://sync.staging.memorylab.co/api`, for rehearsing a release on a copy of production's data. To point the `preview` builds at it, change `preview`'s content API address and publish an update, from a clean checkout:

```
npx eas-cli@latest env:set preview --name EXPO_PUBLIC_CONTENT_API_URL --value https://sync.staging.memorylab.co/api --visibility plaintext
npm run editor:build
npx eas-cli@latest update --channel preview --environment preview --message "Point preview at staging"
```

Point them back the same way, with `https://sync.memorylab.co/api`. Never change the `production` environment's address.

- The phone keeps a database for each content API address. Pointed at staging, a build shows only what staging syncs down. Pointed back, it shows production's notes again and sends the edits it hadn't sent yet. Production's database keeps the name installed builds have always used, `memorylab.db`.
- Notes written while a build is pointed at staging stay in staging's copy, and are lost when that copy is deleted. Tell everyone with a preview build before pointing it at staging.
- Staging uses production's Firebase project, so a signed-in build stays signed in.

## A development build

Install a `development` build as above, fill in `.env.local`, then start the code on the computer:

```
npm start -- --dev-client
```

`npm start` builds the editor's HTML, `src/editor/editorHtml.js`, before starting Metro. The file is git-ignored, and the app can't bundle without it, so start it through npm rather than `npx expo start`.

Open the app on the phone and pick the computer from its list. The phone and the computer need to be on the same Wi-Fi.
