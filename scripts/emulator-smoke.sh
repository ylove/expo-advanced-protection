#!/usr/bin/env bash
# Runs the example app's release APK on the connected emulator or device and checks what the module
# reports there. CI runs it on Android 7 (API 24), Android 15 (API 35) and Android 16 (API 36).
#
# - Below API 36 the app must start, stay up, and report "unsupported_os_version": proof that the
#   minified build never trips over Android 16 classes on a system that doesn't have them.
# - On API 36 and later it must report "ok", and follow Advanced Protection being switched on and
#   off live, with one onChange event per switch.
#
# The example app logs its status and every event with console.log, which React Native writes to
# logcat under the tag ReactNativeJS, in release builds too.
#
# Usage: scripts/emulator-smoke.sh <app-release.apk>
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <app-release.apk>" >&2
  exit 2
fi
apk=$1
package='dev.yitzjordan.advancedprotection.example'
min_api=36

api="$(adb shell getprop ro.build.version.sdk | tr -d '\r')"
case "$api" in
  '' | *[!0-9]*)
    echo "Couldn't read the device's API level (got: '$api')" >&2
    exit 2
    ;;
esac
echo "Device API level: $api"

js_log() {
  adb logcat -d -s ReactNativeJS:V | tr -d '\r'
}

# count TEXT: how many logged lines contain TEXT.
count() {
  js_log | grep -cF -- "$1" || true
}

# wait_for TEXT MORE_THAN SECONDS: waits until more than MORE_THAN logged lines contain TEXT.
wait_for() {
  local text=$1 more_than=$2 seconds=$3 waited=0
  while [ "$(count "$text")" -le "$more_than" ]; do
    if [ "$waited" -ge "$seconds" ]; then
      echo "FAIL: after ${seconds}s the app hasn't logged: $text" >&2
      echo "--- What it did log:" >&2
      js_log | tail -n 40 >&2
      return 1
    fi
    sleep 2
    waited=$((waited + 2))
  done
  echo "ok: logged: $text"
}

app_pid() {
  adb shell pidof "$package" 2> /dev/null | tr -d '\r' || true
}

# The app must still be running, and Android must not have recorded a crash for it.
check_alive() {
  local pid crashes
  pid="$(app_pid)"
  if [ -z "$pid" ]; then
    echo "FAIL: the app is no longer running" >&2
    adb logcat -d -b crash | tail -n 60 >&2
    return 1
  fi
  crashes="$(adb logcat -d -b crash | grep -F -- "$package" || true)"
  if [ -n "$crashes" ]; then
    echo "FAIL: Android recorded a crash for the app:" >&2
    adb logcat -d -b crash | tail -n 60 >&2
    return 1
  fi
  echo "ok: the app is running (pid $pid) and has not crashed"
}

adb install -r "$apk" > /dev/null
if [ "$api" -ge "$min_api" ]; then
  # A known starting point, whatever state the image comes in.
  adb shell cmd advanced_protection set-protection-enabled false
fi
adb logcat -c
adb shell am start -W -n "$package/.MainActivity" > /dev/null

if [ "$api" -lt "$min_api" ]; then
  wait_for "\"supported\":false,\"enabled\":false,\"permissionGranted\":false,\"apiLevel\":$api,\"reason\":\"unsupported_os_version\"" 0 180
  sleep 10 # a crash on a later frame still counts
  check_alive
  if [ "$(count '[AdvancedProtection] onChange')" -ne 0 ]; then
    echo "FAIL: an onChange event arrived on a system without Advanced Protection" >&2
    exit 1
  fi
  echo "ok: no onChange events, as expected below API $min_api"
else
  ok_off="\"supported\":true,\"enabled\":false,\"permissionGranted\":true,\"apiLevel\":$api,\"reason\":\"ok\""
  ok_on="\"supported\":true,\"enabled\":true,\"permissionGranted\":true,\"apiLevel\":$api,\"reason\":\"ok\""
  wait_for "$ok_off" 0 180
  # Android repeats the current state once when the callback registers.
  wait_for '[AdvancedProtection] onChange enabled=false' 0 60
  check_alive

  adb shell cmd advanced_protection set-protection-enabled true
  wait_for '[AdvancedProtection] onChange enabled=true' 0 60
  wait_for "$ok_on" 0 60

  off_events="$(count '[AdvancedProtection] onChange enabled=false')"
  off_statuses="$(count "$ok_off")"
  adb shell cmd advanced_protection set-protection-enabled false
  wait_for '[AdvancedProtection] onChange enabled=false' "$off_events" 60
  wait_for "$ok_off" "$off_statuses" 60

  sleep 5
  check_alive
  on_events="$(count '[AdvancedProtection] onChange enabled=true')"
  if [ "$on_events" -ne 1 ]; then
    echo "FAIL: expected exactly one onChange enabled=true event, got $on_events" >&2
    exit 1
  fi
  echo "ok: exactly one event per switch"
fi

# For the job log: anything the runtime said about this module's classes (verification, linking).
echo "--- Runtime messages that mention the module's classes (informational):"
adb logcat -d | grep -iE 'advancedprotection' | grep -vF 'ReactNativeJS' | tail -n 20 || true
problems="$(adb logcat -d | grep -E 'VerifyError|NoClassDefFoundError|IncompatibleClassChangeError|NoSuchMethodError|NoSuchFieldError' | grep -iE 'advancedprotection' || true)"
if [ -n "$problems" ]; then
  echo "FAIL: the runtime reported a class problem in the module:" >&2
  printf '%s\n' "$problems" >&2
  exit 1
fi
echo "PASS: API $api"
