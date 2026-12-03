# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-03

First stable release. The code is the same as `0.1.0-rc.2`; only the version number and the install instructions changed. Not on npm yet: install the tarball from the GitHub release.

From here on, the public API in the README (`useAdvancedProtection`, `getStatus`, `getStatusAsync`, `isSupported`, `isEnabled`, `addListener`, the status fields and reasons, and the config plugin's `injectPermission` option) follows semantic versioning.

The known limitations listed under `0.1.0-rc.2` still apply.

## [0.1.0-rc.2] - 2026-12-03

Second release candidate, with the fixes from a security test of `0.1.0-rc.1`. Not published to npm.

### Fixed

- `useAdvancedProtection()` now believes an `onChange` event when its status reads have failed. Before, a hook that had never had a good read dropped the event and stayed "off" while Android said "on" (#13). An event is not believed when a read says the device is too old or the permission is missing.
- `lastChangedAt` takes the clock time, not an older event's time, when a newer read is what changed the value.

### Changed

- The Android module logs an exception or linkage error thrown while it starts or stops listening. Expo ran those steps inside a promise nothing reads, so such an error used to vanish.
- README: two more rules for apps (decide what "off" should undo; treat the value as sensitive), with a recipe for a protection that stays on once Advanced Protection has been seen.
- THREAT_MODEL: the signal is not a lock on an app's protections; the value marks an at-risk user; how the package and its releases are protected.

### Added

- CI runs the example's minified release APK on Android 7 (API 24), 15 (API 35), 16 (API 36) and 17 (API 37) emulators. Below API 36 it must start, stay up and report `unsupported_os_version`. On API 36 and 37 it must follow Advanced Protection being switched on and off, with exactly one event per switch.
- A model-check test of the hook: every short sequence of changes, events, foreground re-checks and read failures against a simulated Android.
- A test that the npm and Gradle versions agree.
- Release tags (`v*`) can't be moved or deleted, and GitHub releases are immutable from this release on.

### Known limitations

- What Android 17 reports during its 3-hour pause still hasn't been verified (expected: `enabled: false` and an `onChange` event). The emulator's shell command only switches Advanced Protection on and off.
- If registering the system callback fails when the first listener subscribes, it isn't retried while that listener stays subscribed (#14). The module logs a warning, and the hook's foreground re-check still reads the state.
- A second `useAdvancedProtection()` that mounts while status reads are failing has no event of its own to go on (#23).
- Android 7.1 to 14 (API 25 to 34) and real devices aren't run in CI.
- Android's individual "expert features" (USB, Wi-Fi, intrusion logging) aren't exposed: Android's public API only reports whether Advanced Protection as a whole is on.

## [0.1.0-rc.1] - 2026-12-02

First release candidate, for security testing before the first npm release. Not published to npm.

### Added

- `getStatus()`, `getStatusAsync()`, `isSupported()`, `isEnabled()` and `addListener()` for Android Advanced Protection Mode, with a `reason` for every "off" (`unsupported_platform`, `unsupported_os_version`, `missing_permission`, `service_unavailable`, `native_module_unavailable`).
- `useAdvancedProtection()` React hook: synchronous first read, live updates, re-check when the app returns to the foreground, `lastChangedAt` and `refresh()`.
- Android module: every Android 16 (API 36) class isolated in one adapter that older Android never loads; the system callback is held only while JavaScript listens.
- R8 rules shipped with the module (`android/consumer-rules.pro`) that keep that isolation in apps' minified release builds, and a CI check of the minified example APK.
- iOS module that reports `unsupported_platform` (Lockdown Mode has no public API).
- Config plugin that adds `android.permission.QUERY_ADVANCED_PROTECTION_MODE` during `expo prebuild` (`injectPermission: false` to opt out).
- Example app and CI that builds it for Android (API 37, release APK with the JavaScript bundled) and the iOS simulator.
- The JavaScript build is CommonJS, so apps' Jest setups load it without extra configuration; CI checks this from the `npm pack` tarball, along with the config plugin through Expo's own resolver.

### Known limitations

- What Android 17 reports during its 3-hour pause hasn't been verified on a device yet (expected: `enabled: false` and an `onChange` event).
- A release build from before the R8 rules ran on an Android 15 (API 35) emulator; this release's build hasn't been run on Android 15 or older yet.
- Android's individual "expert features" (USB, Wi-Fi, intrusion logging) aren't exposed: Android's public API only reports whether Advanced Protection as a whole is on.

[1.0.0]: https://github.com/ylove/expo-advanced-protection/releases/tag/v1.0.0
[0.1.0-rc.2]: https://github.com/ylove/expo-advanced-protection/releases/tag/v0.1.0-rc.2
[0.1.0-rc.1]: https://github.com/ylove/expo-advanced-protection/releases/tag/v0.1.0-rc.1
