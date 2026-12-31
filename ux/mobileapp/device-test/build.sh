#!/usr/bin/env bash
# Builds the Release app for an Android emulator, pointed at the fake services in fakeServices.ts. ABI is the emulator's: x86_64 or arm64-v8a.
set -euo pipefail
cd "$(dirname "$0")/.."

eval "$(node --input-type=module -e '
  import { apiKey, emailLinkUrl, port } from "./device-test/settings.ts";
  const local = `http://127.0.0.1:${port}`;
  const settings = {
    EXPO_PUBLIC_CONTENT_API_URL: `${local}/api`,
    EXPO_PUBLIC_FIREBASE_AUTH_URL: `${local}/firebase/v1`,
    EXPO_PUBLIC_FIREBASE_API_KEY: apiKey,
    EXPO_PUBLIC_EMAIL_LINK_URL: emailLinkUrl,
  };
  for (const [name, value] of Object.entries(settings)) console.log(`export ${name}=${value}`);
')"

npm run editor:build
npx expo prebuild --platform android --no-install --clean
# Android refuses plain HTTP, which the fake services use.
manifest=android/app/src/main/AndroidManifest.xml
sed 's/<application /<application android:usesCleartextTraffic="true" /' "$manifest" > "$manifest.new"
mv "$manifest.new" "$manifest"
grep -q usesCleartextTraffic "$manifest"

cd android
./gradlew :app:assembleRelease "-PreactNativeArchitectures=${ABI:-x86_64}" --no-daemon --console=plain
