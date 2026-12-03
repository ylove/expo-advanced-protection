#!/usr/bin/env bash
# Runs the example app's release APK on the connected EMULATOR and checks what the module reports
# there. CI runs it on Android 7 (API 24), 15 (API 35), 16 (API 36) and 17 (API 37) images.
#
# - Below API 36 the app must start, survive going to the background and back, and report
#   "unsupported_os_version", with no events and no error logged by the module.
# - On API 36 and later it must report "ok", and follow Advanced Protection being switched on and
#   off with `adb shell cmd advanced_protection`: exactly one onChange event per switch, plus the
#   one repeat of the current state when the callback registers, and a status that ends up right.
#
# It refuses to run on a real device: on Android 16+ it switches Advanced Protection off and on.
#
# The example app logs its status and every event with console.log, which React Native writes to
# logcat under the tag ReactNativeJS, in release builds too. This proves what the app does on these
# images; it can't prove that no code path would ever touch an Android 16 class on older Android
# (scripts/check-api36-isolation.sh covers that side by reading the APK).
#
# Usage: scripts/emulator-smoke.sh <app-release.apk>
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <app-release.apk>" >&2
  exit 2
fi
apk=$1
case "$apk" in
  -*) apk="./$apk" ;;
esac
package='dev.yitzjordan.advancedprotection.example'
module_tag='YloveAdvancedProtection'
min_api=36

# Device output is untrusted text: strip control characters (and carriage returns) before using
# or printing it.
clean() {
  tr -d '\000-\010\013-\037\177'
}

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

kernel_qemu="$(adb shell getprop ro.kernel.qemu | clean)"
boot_qemu="$(adb shell getprop ro.boot.qemu | clean)"
if [ "$kernel_qemu" != 1 ] && [ "$boot_qemu" != 1 ]; then
  echo "This script only runs on an emulator: it switches Advanced Protection off and on." >&2
  exit 2
fi

api="$(adb shell getprop ro.build.version.sdk | clean)"
case "$api" in
  '' | *[!0-9]*)
    echo "Couldn't read the emulator's API level (got: '$api')" >&2
    exit 2
    ;;
esac
echo "Emulator API level: $api"

# The app's console.log lines since the log was cleared. Read with a plain assignment, so that a
# failing adb stops the script (set -e) instead of looking like "nothing logged".
js=''
snapshot() {
  js="$(adb logcat -d -s ReactNativeJS:V | clean)"
}

# count TEXT: how many lines of the last snapshot contain TEXT.
count() {
  printf '%s\n' "$js" | grep -cF -- "$1" || true
}

# wait_for TEXT AT_LEAST SECONDS: waits until at least AT_LEAST logged lines contain TEXT.
wait_for() {
  local text=$1 at_least=$2 seconds=$3 waited=0 n
  while :; do
    snapshot
    n="$(count "$text")"
    if [ "$n" -ge "$at_least" ]; then
      echo "ok: logged: $text"
      return 0
    fi
    if [ "$waited" -ge "$seconds" ]; then
      echo "--- What the app logged:" >&2
      printf '%s\n' "$js" | tail -n 40 >&2
      fail "after ${seconds}s the app has logged this $n time(s), expected $at_least: $text"
    fi
    sleep 2
    waited=$((waited + 2))
  done
}

# expect_count TEXT EXACTLY: the log has exactly this many lines containing TEXT, now.
expect_count() {
  local text=$1 exactly=$2 n
  snapshot
  n="$(count "$text")"
  if [ "$n" != "$exactly" ]; then
    echo "--- What the app logged:" >&2
    printf '%s\n' "$js" | tail -n 40 >&2
    fail "expected exactly $exactly line(s) with '$text', found $n"
  fi
  echo "ok: exactly $exactly line(s) with: $text"
}

# expect_last_status TEXT: the most recent status the app logged contains TEXT.
expect_last_status() {
  local last
  snapshot
  last="$(printf '%s\n' "$js" | grep -F '[AdvancedProtection] status ' | tail -n 1 || true)"
  case "$last" in
    *"$1"*) echo "ok: the latest status is: $1" ;;
    *) fail "the latest status is not $1 but: $last" ;;
  esac
}

current_pid() {
  adb shell pidof "$package" | clean || true
}

# The app must be the same process that started, with no crash, no "not responding" report, no
# warning or error from the module, and no class-loading problem in the module's classes.
pid=''
check_healthy() {
  local now crashes system
  now="$(current_pid)"
  if [ -z "$now" ] || [ "$now" != "$pid" ]; then
    adb logcat -d -b crash | clean | tail -n 60 >&2
    fail "the app's process changed or is gone (started as pid $pid, now '${now:-none}')"
  fi
  crashes="$(adb logcat -d -b crash | clean)"
  if printf '%s\n' "$crashes" | grep -qF -- "$package"; then
    printf '%s\n' "$crashes" | tail -n 60 >&2
    fail "Android recorded a crash for the app"
  fi
  system="$(adb logcat -d -b main -b system | clean)"
  if printf '%s\n' "$system" | grep -F -- "ANR in $package" >&2; then
    fail "Android reported the app as not responding"
  fi
  if printf '%s\n' "$system" | grep -E -- " [WE] $module_tag *:" >&2; then
    fail "the module logged a warning or an error"
  fi
  if printf '%s\n' "$system" |
    grep -E 'VerifyError|NoClassDefFoundError|IncompatibleClassChangeError|NoSuchMethodError|NoSuchFieldError' |
    grep -iE 'advancedprotection' >&2; then
    fail "the runtime reported a class problem in the module"
  fi
  echo "ok: same process (pid $pid), no crash, no ANR, nothing logged by the module"
}

# Sends the app to the background and brings it back, which makes the hook re-read the status.
background_and_return() {
  adb shell input keyevent KEYCODE_HOME
  sleep 3
  adb shell am start -W -n "$package/.MainActivity" > /dev/null
  sleep 5
}

adb logcat -G 16M
adb logcat -c
adb install -r "$apk" > /dev/null
if [ "$api" -ge "$min_api" ]; then
  # A known starting point, whatever state the image comes in.
  adb shell cmd advanced_protection set-protection-enabled false
fi
adb shell am start -W -n "$package/.MainActivity" > /dev/null

if [ "$api" -lt "$min_api" ]; then
  unsupported="\"supported\":false,\"enabled\":false,\"permissionGranted\":false,\"apiLevel\":$api,\"reason\":\"unsupported_os_version\""
  wait_for "$unsupported" 1 180
  pid="$(current_pid)"
  sleep 10 # a crash on a later frame still counts
  background_and_return
  expect_count '[AdvancedProtection] onChange' 0
  expect_last_status "$unsupported"
  check_healthy
else
  ok_off="\"supported\":true,\"enabled\":false,\"permissionGranted\":true,\"apiLevel\":$api,\"reason\":\"ok\""
  ok_on="\"supported\":true,\"enabled\":true,\"permissionGranted\":true,\"apiLevel\":$api,\"reason\":\"ok\""
  on_event='[AdvancedProtection] onChange enabled=true'
  off_event='[AdvancedProtection] onChange enabled=false'

  wait_for "$ok_off" 1 180
  pid="$(current_pid)"
  # Android repeats the current state once when the callback registers.
  wait_for "$off_event" 1 60
  sleep 3
  expect_count '[AdvancedProtection] onChange' 1
  expect_last_status "$ok_off"

  adb shell cmd advanced_protection set-protection-enabled true
  wait_for "$on_event" 1 60
  wait_for "$ok_on" 1 60
  sleep 3
  expect_count "$on_event" 1
  expect_count "$off_event" 1
  expect_last_status "$ok_on"

  # A re-read while it is on must not drop to "off" or produce an event.
  background_and_return
  expect_count '[AdvancedProtection] onChange' 2
  expect_last_status "$ok_on"

  adb shell cmd advanced_protection set-protection-enabled false
  wait_for "$off_event" 2 60
  wait_for "$ok_off" 2 60
  sleep 3
  expect_count "$on_event" 1
  expect_count "$off_event" 2
  expect_count '[AdvancedProtection] onChange' 3
  expect_last_status "$ok_off"
  check_healthy

  # For the job log: what this Android version's shell command offers (a pause command, if any).
  echo "--- adb shell cmd advanced_protection help (informational):"
  adb shell cmd advanced_protection help 2>&1 | clean || true
fi

echo "PASS: API $api"
