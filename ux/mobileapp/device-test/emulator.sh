#!/usr/bin/env bash
# Starts an Android 16 emulator on Linux and waits until it can be used.
set -euo pipefail
sdk="$ANDROID_HOME/cmdline-tools/latest/bin"
image='system-images;android-36;google_apis;x86_64'
log="${RUNNER_TEMP:-/tmp}/emulator.log"
# The SDK's own tools disagree on where this is.
export ANDROID_AVD_HOME="${RUNNER_TEMP:-/tmp}/avd"
mkdir -p "$ANDROID_AVD_HOME"

yes | "$sdk/sdkmanager" --licenses > /dev/null || true
"$sdk/sdkmanager" --install platform-tools emulator "$image" > /dev/null
echo no | "$sdk/avdmanager" create avd --force --name device-test --package "$image" --device pixel_7
nohup "$ANDROID_HOME/emulator/emulator" -avd device-test -no-window -no-audio -no-boot-anim -no-snapshot \
  -gpu swiftshader_indirect -memory 4096 -cores 4 > "$log" 2>&1 &
emulator=$!

adb="$ANDROID_HOME/platform-tools/adb"
for _ in $(seq 1 150); do
  kill -0 "$emulator" 2> /dev/null || break
  if [ "$("$adb" shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ]; then
    # The emulator counts this computer's keyboard as a real one, which hides Android's.
    "$adb" shell settings put secure show_ime_with_hard_keyboard 1
    # A slow start of Android's own apps would cover the screen.
    "$adb" shell settings put global hide_error_dialogs 1
    # Android says it has started before its bars are in place.
    bars=
    for _ in $(seq 1 30); do
      sleep 5
      now=$("$adb" shell dumpsys window displays | grep -oE 'type=(statusBars|navigationBars) frame=\[[0-9,]+\]\[[0-9,]+\]' | sort -u || true)
      if [ "$now" = "$bars" ] && grep -q navigationBars <<< "$now"; then break; fi
      bars=$now
    done
    sleep 20
    exit 0
  fi
  sleep 2
done
echo 'The emulator did not start:' >&2
tail -20 "$log" >&2
exit 1
