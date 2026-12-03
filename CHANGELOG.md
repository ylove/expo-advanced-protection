# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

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

[0.1.0-rc.1]: https://github.com/ylove/expo-advanced-protection/releases/tag/v0.1.0-rc.1
